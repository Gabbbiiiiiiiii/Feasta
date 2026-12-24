import {createHash, randomUUID} from "node:crypto";
import {FieldValue} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {
  PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
  isPendingSubscriptionCheckoutExpired,
} from "@feasta/shared-types/provider-subscription";

import {listActiveAdminUserIds} from "../shared/admin-recipients.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {requireRecentAuthentication} from "../shared/recent-auth.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject, requireString} from "../shared/validation.js";
import {
  isSandboxMockPaymentMode,
  SANDBOX_CHECKOUT_ID_PREFIX,
} from "../payments/payment-gateway-mode.js";
import {
  maskMockWithdrawalDestination,
  parseMockWithdrawalRequest,
} from "../provider-finance/provider-mock-withdrawal-domain.js";
import {
  COMPANY_SUBSCRIPTION_LEDGER_COLLECTION,
  COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTION_WITHDRAWALS_COLLECTION,
  COMPANY_SUBSCRIPTIONS_DOC_PATH,
  companySubscriptionWithdrawalId,
  companySubscriptionWithdrawalLedgerId,
  parseCompanySubscriptionWallet,
  planCompanySubscriptionWithdrawal,
} from "./company-subscription-finance-domain.js";
import {
  mapCatalog,
  mapEntitlement,
  providerSubscriptionRef,
  resolveCheckoutQuote,
  settleProviderSubscriptionPaymentInTransaction,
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

function readTimestampDate(value: unknown): Date | string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as {toDate?: () => Date}).toDate === "function"
  ) {
    return (value as {toDate: () => Date}).toDate();
  }
  if (value instanceof Date) return value;
  return typeof value === "string" ? value : null;
}

async function expireOtherPendingCheckouts(input: {
  providerId: string;
  excludePaymentId?: string;
  reason: "superseded_by_new_checkout" | "superseded_by_paid_checkout";
}): Promise<void> {
  const existingSnap = await db
    .collection("providerSubscriptionPayments")
    .where("providerId", "==", input.providerId)
    .limit(50)
    .get();

  const staleRefs = existingSnap.docs.filter((doc) => {
    if (input.excludePaymentId && doc.id === input.excludePaymentId) {
      return false;
    }
    return doc.data()?.status === "pending";
  });

  if (staleRefs.length === 0) return;

  const batch = db.batch();
  const timestamp = FieldValue.serverTimestamp();
  for (const doc of staleRefs) {
    batch.update(doc.ref, {
      status: "expired",
      expiredAt: timestamp,
      expiredReason: input.reason,
      updatedAt: timestamp,
    });
  }
  await batch.commit();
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
    rejectUnknownFields(input, ["planId"]);
    const requestedPlanId =
      input.planId !== undefined && input.planId !== null
        ? requireString(input.planId, "planId", {
          minLength: 2,
          maxLength: 40,
        })
        : undefined;

    const {providerId} = await requireProviderContext(actor.uid);
    const [catalogSnap, entitlementSnap, providerSnap] = await Promise.all([
      subscriptionCatalogRef(db).get(),
      providerSubscriptionRef(db, providerId).get(),
      db.collection("providers").doc(providerId).get(),
    ]);
    const catalog = mapCatalog(catalogSnap.data());
    const entitlement = mapEntitlement(providerId, entitlementSnap.data());
    const quote = resolveCheckoutQuote({
      catalog,
      entitlement,
      planId: requestedPlanId,
    });
    const providerData = providerSnap.data() ?? {};
    const providerBusinessName =
      typeof providerData.businessName === "string" &&
      providerData.businessName.trim().length > 0
        ? providerData.businessName.trim()
        : null;

    if (quote.amountInCentavos <= 0) {
      throw new HttpsError(
        "failed-precondition",
        `${quote.planName} subscription price is not configured.`,
      );
    }

    const paymentId = `psub_${randomUUID().replace(/-/gu, "").slice(0, 24)}`;
    const digest = createHash("sha256")
      .update(`provider_sub_checkout:${providerId}:${paymentId}`)
      .digest("hex");
    const checkoutId = `${SANDBOX_CHECKOUT_ID_PREFIX}${digest.slice(0, 24)}`;
    const checkoutUrl = buildProviderSandboxCheckoutUrl(paymentId);
    const billingPeriodDays =
      catalog.billingPeriodDays || PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS;

    await expireOtherPendingCheckouts({
      providerId,
      reason: "superseded_by_new_checkout",
    });

    await db.collection("providerSubscriptionPayments").doc(paymentId).set({
      schemaVersion: 1,
      paymentId,
      providerId,
      providerBusinessName,
      ownerUid: actor.uid,
      tier: "premium",
      planId: quote.planId,
      planName: quote.planName,
      currency: "PHP",
      amountInCentavos: quote.amountInCentavos,
      regularPriceInCentavos: quote.regularPriceInCentavos,
      billingPeriodDays,
      usingIntro: quote.usingIntro,
      isPlanSwitch: quote.isPlanSwitch,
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
      planId: quote.planId,
      planName: quote.planName,
      amountInCentavos: quote.amountInCentavos,
      usingIntro: quote.usingIntro,
      alreadyPremium: quote.alreadyPremium,
      isPlanSwitch: quote.isPlanSwitch,
      billingPeriodDays,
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
    rejectUnknownFields(input, ["paymentId", "outcome", "paymentMethod"]);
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
    const paymentMethod =
      input.paymentMethod === "gcash" ||
      input.paymentMethod === "card" ||
      input.paymentMethod === "maya"
        ? input.paymentMethod
        : null;

    const {providerId} = await requireProviderContext(actor.uid);
    const adminRecipientIds =
      outcome === "paid" ? await listActiveAdminUserIds() : [];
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

      if (
        outcome === "paid" &&
        isPendingSubscriptionCheckoutExpired({
          createdAt: readTimestampDate(payment.createdAt),
        })
      ) {
        transaction.update(paymentRef, {
          status: "expired",
          expiredAt: FieldValue.serverTimestamp(),
          expiredReason: "checkout_timeout",
          updatedAt: FieldValue.serverTimestamp(),
        });
        return {
          paymentId,
          outcome: "expired" as const,
          applied: true,
          duplicate: false,
          tier: "basic" as const,
        };
      }

      if (outcome === "failed") {
        transaction.update(paymentRef, {
          status: "failed",
          ...(paymentMethod ? {paymentMethod} : {}),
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

      const settled = await settleProviderSubscriptionPaymentInTransaction({
        transaction,
        db,
        paymentId,
        paymentRef,
        paymentData: payment,
        paymentMethod,
        adminRecipientIds,
      });

      return {
        paymentId,
        outcome: "paid" as const,
        applied: settled.applied,
        duplicate: settled.duplicate,
        tier: settled.tier,
      };
    }).then(async (result) => {
      if (result.outcome === "expired") {
        throw new HttpsError(
          "failed-precondition",
          "This subscription checkout has expired. Start a new upgrade checkout.",
        );
      }
      if (result.outcome === "paid" && result.applied) {
        await expireOtherPendingCheckouts({
          providerId,
          excludePaymentId: paymentId,
          reason: "superseded_by_paid_checkout",
        });
      }
      return result;
    });
  },
);

export type CompanySubscriptionWithdrawalResult = {
  withdrawalId: string;
  amountInCentavos: number;
  currency: "PHP";
  status: "succeeded";
  mode: "mock";
  destination: {
    type: "gcash" | "bank";
    accountName: string;
    mobileMasked: string | null;
    bankName: string | null;
    accountNumberMasked: string | null;
  };
  availableSubscriptionBalanceInCentavos: number;
  completedAt: string | null;
};

export const requestCompanySubscriptionWithdrawal = onCall(
  appCheckCallableOptions,
  async (request): Promise<CompanySubscriptionWithdrawalResult> => {
    let parsed;
    try {
      parsed = parseMockWithdrawalRequest(request.data);
    } catch (error) {
      throw new HttpsError(
        "invalid-argument",
        error instanceof Error
          ? error.message.replace(/^mock_withdrawal:\s*/u, "")
          : "Subscription withdrawal request is invalid.",
      );
    }

    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.admin]);
    requireRecentAuthentication(request.auth?.token.auth_time);

    await enforceCallableRateLimit(request, {
      scope: "providerSubscription.requestCompanySubscriptionWithdrawal",
      limit: 8,
      windowSeconds: 10 * 60,
    });

    const withdrawalId = companySubscriptionWithdrawalId(parsed.clientRequestId);
    const ledgerId = companySubscriptionWithdrawalLedgerId(withdrawalId);
    const withdrawalRef = db
      .collection(COMPANY_SUBSCRIPTION_WITHDRAWALS_COLLECTION)
      .doc(withdrawalId);
    const ledgerRef = db
      .collection(COMPANY_SUBSCRIPTION_LEDGER_COLLECTION)
      .doc(ledgerId);
    const walletRef = db
      .collection(COMPANY_SUBSCRIPTIONS_DOC_PATH.collection)
      .doc(COMPANY_SUBSCRIPTIONS_DOC_PATH.document);

    return db.runTransaction(async (transaction) => {
      const [withdrawalSnap, walletSnap] = await Promise.all([
        transaction.get(withdrawalRef),
        transaction.get(walletRef),
      ]);

      const currentWallet = parseCompanySubscriptionWallet(
        walletSnap.exists ? (walletSnap.data() ?? {}) : null,
      );

      if (withdrawalSnap.exists) {
        return projectExistingSubscriptionWithdrawal(
          withdrawalSnap.data() ?? {},
          currentWallet.availableBalanceInCentavos,
          parsed.amountInCentavos,
        );
      }

      let planned;
      try {
        planned = planCompanySubscriptionWithdrawal({
          wallet: currentWallet,
          amountInCentavos: parsed.amountInCentavos,
        });
      } catch (error) {
        const message =
          error instanceof Error &&
          error.message.startsWith("company_subscription:")
            ? error.message.replace(/^company_subscription:\s*/u, "")
            : "Subscription withdrawal could not be completed.";
        throw new HttpsError("failed-precondition", message);
      }

      const destination = maskMockWithdrawalDestination(parsed.destination);
      const timestamp = serverTimestamp();

      const walletPayload = {
        ...planned.wallet,
        updatedAt: timestamp,
        lastWithdrawnAt: timestamp,
        lastWithdrawnByAdminUid: actor.uid,
        lastWithdrawnAmountInCentavos: planned.amountInCentavos,
      };

      if (walletSnap.exists) {
        transaction.update(walletRef, walletPayload);
      } else {
        transaction.create(walletRef, {
          ...walletPayload,
          createdAt: timestamp,
        });
      }

      transaction.create(withdrawalRef, {
        schemaVersion: 1,
        withdrawalId,
        clientRequestId: parsed.clientRequestId,
        mode: "mock",
        currency: "PHP",
        amountInCentavos: planned.amountInCentavos,
        status: "succeeded",
        destination,
        withdrawnByAdminUid: actor.uid,
        createdAt: timestamp,
        updatedAt: timestamp,
        completedAt: timestamp,
      });

      transaction.create(ledgerRef, {
        schemaVersion: COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
        entryId: ledgerId,
        entryType: "subscription_withdrawal_debited",
        paymentId: null,
        withdrawalId,
        providerId: null,
        amountInCentavos: planned.amountInCentavos,
        currency: "PHP",
        withdrawnByAdminUid: actor.uid,
        createdAt: timestamp,
      });

      transaction.create(db.collection("adminLogs").doc(), {
        actorId: actor.uid,
        actorRole: "admin",
        action: "company_subscription_withdrawn",
        description: "Withdrew FEASTA provider subscription revenue.",
        targetCollection: COMPANY_SUBSCRIPTION_WITHDRAWALS_COLLECTION,
        targetId: withdrawalId,
        source: "cloud_function",
        amountInCentavos: planned.amountInCentavos,
        destination,
        createdAt: timestamp,
      });

      return {
        withdrawalId,
        amountInCentavos: planned.amountInCentavos,
        currency: "PHP" as const,
        status: "succeeded" as const,
        mode: "mock" as const,
        destination,
        availableSubscriptionBalanceInCentavos:
          planned.wallet.availableBalanceInCentavos,
        completedAt: new Date().toISOString(),
      };
    });
  },
);

function projectExistingSubscriptionWithdrawal(
  data: Record<string, unknown>,
  availableSubscriptionBalanceInCentavos: number,
  requestedAmountInCentavos: number,
): CompanySubscriptionWithdrawalResult {
  if (
    data.schemaVersion !== 1 ||
    data.mode !== "mock" ||
    data.currency !== "PHP" ||
    data.status !== "succeeded" ||
    typeof data.withdrawalId !== "string" ||
    !Number.isSafeInteger(data.amountInCentavos) ||
    data.amountInCentavos !== requestedAmountInCentavos
  ) {
    throw new HttpsError(
      "already-exists",
      "A different subscription withdrawal already used this request identity.",
    );
  }

  const destination =
    data.destination &&
    typeof data.destination === "object" &&
    !Array.isArray(data.destination)
      ? (data.destination as Record<string, unknown>)
      : null;

  if (
    !destination ||
    (destination.type !== "gcash" && destination.type !== "bank") ||
    typeof destination.accountName !== "string"
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Existing subscription withdrawal record is invalid.",
    );
  }

  return {
    withdrawalId: data.withdrawalId,
    amountInCentavos: data.amountInCentavos as number,
    currency: "PHP",
    status: "succeeded",
    mode: "mock",
    destination: {
      type: destination.type,
      accountName: destination.accountName,
      mobileMasked:
        typeof destination.mobileMasked === "string"
          ? destination.mobileMasked
          : null,
      bankName:
        typeof destination.bankName === "string" ? destination.bankName : null,
      accountNumberMasked:
        typeof destination.accountNumberMasked === "string"
          ? destination.accountNumberMasked
          : null,
    },
    availableSubscriptionBalanceInCentavos,
    completedAt:
      data.completedAt &&
      typeof (data.completedAt as {toDate?: () => Date}).toDate === "function"
        ? (data.completedAt as {toDate: () => Date}).toDate().toISOString()
        : null,
  };
}
