import {createHash, randomUUID} from "node:crypto";
import {FieldValue} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {
  PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
} from "@feasta/shared-types/provider-subscription";

import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {requireObject, requireString} from "../shared/validation.js";
import {
  isSandboxMockPaymentMode,
  SANDBOX_CHECKOUT_ID_PREFIX,
} from "../payments/payment-gateway-mode.js";
import {
  activatePremiumEntitlementWrite,
  mapCatalog,
  mapEntitlement,
  providerSubscriptionRef,
  resolveCheckoutQuote,
  subscriptionCatalogRef,
} from "./provider-subscription-domain.js";

const PROVIDER_SANDBOX_CHECKOUT_ORIGIN = "https://feasta-web.vercel.app";
const PROVIDER_SANDBOX_CHECKOUT_PATH = "/provider/subscription/sandbox-checkout";

function rejectUnknownFields(
  input: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
): void {
  const unknown = Object.keys(input).filter((field) => !allowed.includes(field));
  if (unknown.length === 0) return;
  throw new HttpsError(
    "invalid-argument",
    `Unsupported fields: ${unknown.sort().join(", ")}.`,
  );
}

async function requireProviderContext(uid: string): Promise<{providerId: string}> {
  const userSnap = await db.collection("users").doc(uid).get();
  const user = userSnap.data() ?? {};
  if (
    user.role !== USER_ROLES.provider ||
    typeof user.providerId !== "string" ||
    user.providerId.trim() === ""
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Provider business setup is incomplete.",
    );
  }
  return {providerId: user.providerId.trim()};
}

function buildProviderSandboxCheckoutUrl(paymentId: string): string {
  const url = new URL(PROVIDER_SANDBOX_CHECKOUT_PATH, PROVIDER_SANDBOX_CHECKOUT_ORIGIN);
  url.searchParams.set("paymentId", paymentId);
  return url.toString();
}

export const createProviderSubscriptionCheckout = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    if (!isSandboxMockPaymentMode()) {
      throw new HttpsError(
        "failed-precondition",
        "Provider subscription checkout is only available in sandbox payment mode.",
        {reason: "SUBSCRIPTION_SANDBOX_ONLY"},
      );
    }

    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "providerSubscription.createCheckout",
      limit: 20,
      windowSeconds: 60 * 60,
    });

    const input = requireObject(request.data ?? {});
    rejectUnknownFields(input, []);

    const {providerId} = await requireProviderContext(actor.uid);
    const [catalogSnap, entitlementSnap] = await Promise.all([
      subscriptionCatalogRef(db).get(),
      providerSubscriptionRef(db, providerId).get(),
    ]);
    const catalog = mapCatalog(catalogSnap.data());
    const entitlement = mapEntitlement(providerId, entitlementSnap.data());
    const quote = resolveCheckoutQuote({catalog, entitlement});

    if (quote.amountInCentavos <= 0) {
      throw new HttpsError(
        "failed-precondition",
        "Premium subscription price is not configured.",
      );
    }

    const paymentId = `psub_${randomUUID().replace(/-/gu, "").slice(0, 24)}`;
    const digest = createHash("sha256")
      .update(`provider_sub_checkout:${providerId}:${paymentId}`)
      .digest("hex");
    const checkoutId = `${SANDBOX_CHECKOUT_ID_PREFIX}${digest.slice(0, 24)}`;
    const checkoutUrl = buildProviderSandboxCheckoutUrl(paymentId);

    await db.collection("providerSubscriptionPayments").doc(paymentId).set({
      schemaVersion: 1,
      paymentId,
      providerId,
      ownerUid: actor.uid,
      tier: "premium",
      amountInCentavos: quote.amountInCentavos,
      usingIntro: quote.usingIntro,
      catalogVersion: catalog.catalogVersion,
      status: "pending",
      gatewayMode: "sandbox_mock",
      checkoutId,
      checkoutUrl,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      paymentId,
      checkoutId,
      checkoutUrl,
      amountInCentavos: quote.amountInCentavos,
      usingIntro: quote.usingIntro,
      alreadyPremium: quote.alreadyPremium,
      billingPeriodDays: catalog.billingPeriodDays || PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
    };
  },
);

export const completeProviderSubscriptionSandboxCheckout = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    if (!isSandboxMockPaymentMode()) {
      throw new HttpsError(
        "failed-precondition",
        "Provider subscription sandbox completion is only available in sandbox payment mode.",
      );
    }

    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "providerSubscription.completeSandbox",
      limit: 30,
      windowSeconds: 60 * 60,
    });

    const input = requireObject(request.data);
    rejectUnknownFields(input, ["paymentId", "outcome"]);
    const paymentId = requireString(input.paymentId, "paymentId", {
      minLength: 8,
      maxLength: 160,
    });
    const outcome = requireString(input.outcome, "outcome", {
      minLength: 4,
      maxLength: 16,
    });
    if (outcome !== "paid" && outcome !== "failed") {
      throw new HttpsError("invalid-argument", "outcome must be paid or failed.");
    }

    const {providerId} = await requireProviderContext(actor.uid);
    const paymentRef = db
      .collection("providerSubscriptionPayments")
      .doc(paymentId);

    return db.runTransaction(async (transaction) => {
      const paymentSnap = await transaction.get(paymentRef);
      if (!paymentSnap.exists) {
        throw new HttpsError("not-found", "Subscription checkout was not found.");
      }
      const payment = paymentSnap.data() ?? {};
      if (payment.providerId !== providerId || payment.ownerUid !== actor.uid) {
        throw new HttpsError("permission-denied", "This subscription checkout is not yours.");
      }
      if (payment.status === "paid") {
        return {
          paymentId,
          outcome: "paid" as const,
          applied: false,
          duplicate: true,
          tier: "premium" as const,
        };
      }
      if (payment.status !== "pending") {
        throw new HttpsError(
          "failed-precondition",
          "This subscription checkout can no longer be completed.",
        );
      }

      if (outcome === "failed") {
        transaction.update(paymentRef, {
          status: "failed",
          updatedAt: FieldValue.serverTimestamp(),
          completedAt: FieldValue.serverTimestamp(),
        });
        return {
          paymentId,
          outcome: "failed" as const,
          applied: true,
          duplicate: false,
          tier: "basic" as const,
        };
      }

      const amountInCentavos = payment.amountInCentavos;
      const catalogVersion = payment.catalogVersion;
      if (
        typeof amountInCentavos !== "number" ||
        !Number.isSafeInteger(amountInCentavos) ||
        amountInCentavos <= 0
      ) {
        throw new HttpsError("failed-precondition", "Subscription payment amount is invalid.");
      }

      const catalogSnap = await transaction.get(subscriptionCatalogRef(db));
      const catalog = mapCatalog(catalogSnap.data());

      activatePremiumEntitlementWrite({
        transaction,
        db,
        providerId,
        priceInCentavos: amountInCentavos,
        catalogVersion: typeof catalogVersion === "number" ? catalogVersion : 1,
        introUsed: true,
        discoveryBoostWeight: catalog.premium.discoveryBoostWeight,
      });

      transaction.update(paymentRef, {
        status: "paid",
        updatedAt: FieldValue.serverTimestamp(),
        completedAt: FieldValue.serverTimestamp(),
      });

      return {
        paymentId,
        outcome: "paid" as const,
        applied: true,
        duplicate: false,
        tier: "premium" as const,
      };
    });
  },
);
