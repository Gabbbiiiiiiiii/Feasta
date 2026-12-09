import "server-only";

import {
  COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTIONS_DOC_ID,
  FIRESTORE_COLLECTIONS,
  canPublishAnotherPackage,
  companySubscriptionCreditLedgerId,
  computeNextSubscriptionPeriod,
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  isPendingSubscriptionCheckoutExpired,
  resolveEffectiveSubscriptionFeatures,
  resolvePremiumCheckoutPriceInCentavos,
  resolvePublishedPackageLimit,
  type ProviderSubscriptionAdminOverrideAction,
  type ProviderSubscriptionCatalog,
  type ProviderSubscriptionEntitlement,
  type ResolvedProviderSubscriptionFeatures,
} from "@feasta/shared-types";
import {FieldValue} from "firebase-admin/firestore";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

function requireProviderId(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("The provider account could not be loaded.");
  }
  const normalized = value.trim();
  if (
    normalized.length < 1 ||
    normalized.length > 128 ||
    normalized.includes("/") ||
    !/^[A-Za-z0-9_-]+$/u.test(normalized)
  ) {
    throw new Error("The provider account could not be loaded.");
  }
  return normalized;
}

function readNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function readPositiveIntOrNull(
  value: unknown,
  fallback: number | null,
): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  return fallback;
}

function mapCatalog(
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionCatalog {
  const defaults = defaultProviderSubscriptionCatalog();
  if (!data) return defaults;
  const basic = (data.basic ?? {}) as Record<string, unknown>;
  const premium = (data.premium ?? {}) as Record<string, unknown>;
  return {
    ...defaults,
    catalogVersion:
      typeof data.catalogVersion === "number" && data.catalogVersion > 0
        ? data.catalogVersion
        : 1,
    billingPeriodDays:
      typeof data.billingPeriodDays === "number" && data.billingPeriodDays > 0
        ? data.billingPeriodDays
        : defaults.billingPeriodDays,
    gracePeriodDays: readNonNegativeInt(data.gracePeriodDays, defaults.gracePeriodDays),
    basic: {
      ...defaults.basic,
      priceInCentavos: readNonNegativeInt(basic.priceInCentavos, defaults.basic.priceInCentavos),
      maxPublishedPackages: readPositiveIntOrNull(
        basic.maxPublishedPackages,
        defaults.basic.maxPublishedPackages,
      ),
      maxPublishedAddonServices: readPositiveIntOrNull(
        basic.maxPublishedAddonServices,
        defaults.basic.maxPublishedAddonServices,
      ),
      maxPackageGalleryImages:
        readPositiveIntOrNull(
          basic.maxPackageGalleryImages,
          defaults.basic.maxPackageGalleryImages,
        ) ?? defaults.basic.maxPackageGalleryImages,
      discoveryBoostWeight: 0,
      analyticsLevel: "basic",
    },
    premium: {
      ...defaults.premium,
      priceInCentavos: readNonNegativeInt(
        premium.priceInCentavos,
        defaults.premium.priceInCentavos,
      ),
      introPriceInCentavos: readNonNegativeInt(
        premium.introPriceInCentavos,
        defaults.premium.introPriceInCentavos ?? 0,
      ),
      maxPublishedPackages: null,
      maxPublishedAddonServices: null,
      maxPackageGalleryImages:
        readPositiveIntOrNull(
          premium.maxPackageGalleryImages,
          defaults.premium.maxPackageGalleryImages,
        ) ?? defaults.premium.maxPackageGalleryImages,
      discoveryBoostWeight: readNonNegativeInt(
        premium.discoveryBoostWeight,
        defaults.premium.discoveryBoostWeight,
      ),
      analyticsLevel: "detailed",
    },
  };
}

function mapEntitlement(
  providerId: string,
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionEntitlement {
  const defaults = defaultProviderSubscriptionEntitlement(providerId);
  if (!data) return defaults;
  const toIso = (value: unknown): string | null => {
    if (value && typeof value === "object" && "toDate" in value) {
      return (value as {toDate: () => Date}).toDate().toISOString();
    }
    return typeof value === "string" ? value : null;
  };
  return {
    ...defaults,
    tier: data.tier === "premium" ? "premium" : "basic",
    status:
      data.status === "grace" || data.status === "lapsed" || data.status === "active"
        ? data.status
        : "active",
    currentPeriodStartAt: toIso(data.currentPeriodStartAt),
    currentPeriodEndAt: toIso(data.currentPeriodEndAt),
    priceInCentavos:
      typeof data.priceInCentavos === "number" ? data.priceInCentavos : 0,
    introUsed: data.introUsed === true,
    cancelAtPeriodEnd: data.cancelAtPeriodEnd === true,
    canceledAt: toIso(data.canceledAt),
    catalogVersionAtPurchase:
      typeof data.catalogVersionAtPurchase === "number"
        ? data.catalogVersionAtPurchase
        : null,
    lastPaymentId:
      typeof data.lastPaymentId === "string" ? data.lastPaymentId : null,
    paymentCount:
      typeof data.paymentCount === "number" &&
      Number.isSafeInteger(data.paymentCount) &&
      data.paymentCount >= 0
        ? data.paymentCount
        : 0,
    totalPaidInCentavos:
      typeof data.totalPaidInCentavos === "number" &&
      Number.isSafeInteger(data.totalPaidInCentavos) &&
      data.totalPaidInCentavos >= 0
        ? data.totalPaidInCentavos
        : 0,
    lastAdminOverrideAction:
      data.lastAdminOverrideAction === "complimentary_grant" ||
      data.lastAdminOverrideAction === "admin_revoke"
        ? (data.lastAdminOverrideAction as ProviderSubscriptionAdminOverrideAction)
        : null,
    lastAdminOverrideReason:
      typeof data.lastAdminOverrideReason === "string"
        ? data.lastAdminOverrideReason
        : null,
    lastAdminOverrideAt: toIso(data.lastAdminOverrideAt),
    lastAdminOverrideBy:
      typeof data.lastAdminOverrideBy === "string"
        ? data.lastAdminOverrideBy
        : null,
    updatedAt: toIso(data.updatedAt),
  };
}

export type ProviderPremiumPromo = {
  providerId: string;
  showPremiumPromo: boolean;
  nearLimit: boolean;
  atLimit: boolean;
  publishedPackageCount: number;
  publishedPackageLimit: number | null;
  introPriceInCentavos: number;
  regularPriceInCentavos: number;
  checkoutPriceInCentavos: number;
  usingIntroPrice: boolean;
  galleryLimit: number;
  premiumGalleryLimit: number;
  billingPeriodDays?: number;
  gracePeriodDays?: number;
};

export type ProviderSubscriptionWorkspace = {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  features: ResolvedProviderSubscriptionFeatures;
  publishedPackageCount: number;
  publishedPackageLimit: number | null;
  canPublishMore: boolean;
  premiumActive: boolean;
  checkoutPriceInCentavos: number;
  usingIntroPrice: boolean;
  promo: ProviderPremiumPromo;
};

export function buildProviderPremiumPromo(
  workspace: Omit<ProviderSubscriptionWorkspace, "promo">,
  providerId: string,
): ProviderPremiumPromo {
  const limit = workspace.publishedPackageLimit;
  const atLimit = !workspace.canPublishMore;
  const nearLimit =
    limit !== null &&
    workspace.publishedPackageCount >= Math.max(1, limit - 1);
  return {
    providerId,
    showPremiumPromo: !workspace.premiumActive,
    nearLimit,
    atLimit,
    publishedPackageCount: workspace.publishedPackageCount,
    publishedPackageLimit: limit,
    introPriceInCentavos: workspace.catalog.premium.introPriceInCentavos ?? 0,
    regularPriceInCentavos: workspace.catalog.premium.priceInCentavos,
    checkoutPriceInCentavos: workspace.checkoutPriceInCentavos,
    usingIntroPrice: workspace.usingIntroPrice,
    galleryLimit: workspace.features.maxPackageGalleryImages,
    premiumGalleryLimit: workspace.catalog.premium.maxPackageGalleryImages,
    billingPeriodDays: workspace.catalog.billingPeriodDays,
    gracePeriodDays: workspace.catalog.gracePeriodDays,
  };
}

export async function getProviderSubscriptionWorkspace(): Promise<ProviderSubscriptionWorkspace> {
  const provider = await requireApprovedProvider();
  const providerId = requireProviderId(provider.providerId);

  const [catalogSnap, entitlementSnap, packagesSnap] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.appSettings)
      .doc("providerSubscriptions")
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
      .doc(providerId)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.packages)
      .where("providerId", "==", providerId)
      .limit(500)
      .get(),
  ]);

  const catalog = mapCatalog(catalogSnap.data() as Record<string, unknown> | undefined);
  const entitlement = mapEntitlement(
    providerId,
    entitlementSnap.data() as Record<string, unknown> | undefined,
  );
  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);
  const publishedPackageCount = packagesSnap.docs.filter(
    (doc) => doc.data()?.status === "published",
  ).length;
  const publishedPackageLimit = resolvePublishedPackageLimit(catalog, entitlement);
  const usingIntroPrice = !entitlement.introUsed;
  const canPublishMore = canPublishAnotherPackage({
    catalog,
    entitlement,
    publishedPackageCount,
  });
  const checkoutPriceInCentavos = resolvePremiumCheckoutPriceInCentavos({
    catalog,
    introUsed: entitlement.introUsed,
  });
  const premiumActive = features.premiumFeaturesActive;

  const workspaceWithoutPromo = {
    catalog,
    entitlement,
    features,
    publishedPackageCount,
    publishedPackageLimit,
    canPublishMore,
    premiumActive,
    checkoutPriceInCentavos,
    usingIntroPrice,
  };

  return {
    ...workspaceWithoutPromo,
    promo: buildProviderPremiumPromo(workspaceWithoutPromo, providerId),
  };
}

const SAFE_PAYMENT_ID = /^[A-Za-z0-9_-]{8,160}$/u;

export type CompleteProviderSubscriptionSandboxInput = {
  paymentId: string;
  outcome: "paid" | "failed";
  paymentMethod?: "gcash" | "card" | "maya";
};

export type CompleteProviderSubscriptionSandboxResult = {
  paymentId: string;
  outcome: "paid" | "failed";
  applied: boolean;
  duplicate: boolean;
  tier: "basic" | "premium";
};

export async function completeProviderSubscriptionSandboxCheckoutServer(
  input: CompleteProviderSubscriptionSandboxInput,
): Promise<CompleteProviderSubscriptionSandboxResult> {
  const paymentId =
    typeof input.paymentId === "string" ? input.paymentId.trim() : "";
  if (!SAFE_PAYMENT_ID.test(paymentId)) {
    throw new Error("The subscription checkout link is invalid.");
  }
  if (input.outcome !== "paid" && input.outcome !== "failed") {
    throw new Error("Invalid subscription checkout outcome.");
  }
  const paymentMethod =
    input.paymentMethod === "gcash" ||
    input.paymentMethod === "card" ||
    input.paymentMethod === "maya"
      ? input.paymentMethod
      : null;

  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);

  const paymentRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
    .doc(paymentId);
  const catalogRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc("providerSubscriptions");
  const entitlementRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
    .doc(providerId);
  const providerRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providers)
    .doc(providerId);
  const walletRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.companyFinance)
    .doc(COMPANY_SUBSCRIPTIONS_DOC_ID);
  const creditLedgerId = companySubscriptionCreditLedgerId(paymentId);
  const creditLedgerRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.companySubscriptionLedgerEntries)
    .doc(creditLedgerId);

  const transactionResult = await adminDb.runTransaction(async (transaction) => {
    const [
      paymentSnap,
      catalogSnap,
      entitlementSnap,
      walletSnap,
      creditLedgerSnap,
    ] = await Promise.all([
      transaction.get(paymentRef),
      transaction.get(catalogRef),
      transaction.get(entitlementRef),
      transaction.get(walletRef),
      transaction.get(creditLedgerRef),
    ]);

    if (!paymentSnap.exists) {
      throw new Error("Subscription checkout was not found.");
    }

    const payment = (paymentSnap.data() ?? {}) as Record<string, unknown>;
    if (
      payment.providerId !== providerId ||
      payment.ownerUid !== account.uid
    ) {
      throw new Error("This subscription checkout does not belong to your account.");
    }
    if (payment.gatewayMode !== "sandbox_mock") {
      throw new Error("This subscription checkout is not in sandbox mode.");
    }

    if (payment.status === "paid" || creditLedgerSnap.exists) {
      return {
        paymentId,
        outcome: "paid" as const,
        applied: false,
        duplicate: true,
        tier: "premium" as const,
        expired: false,
      };
    }
    if (payment.status !== "pending") {
      throw new Error("This subscription checkout can no longer be completed.");
    }

    const timestamp = FieldValue.serverTimestamp();
    const createdAtRaw = payment.createdAt;
    const createdAtDate =
      createdAtRaw &&
      typeof createdAtRaw === "object" &&
      "toDate" in createdAtRaw &&
      typeof (createdAtRaw as {toDate?: () => Date}).toDate === "function"
        ? (createdAtRaw as {toDate: () => Date}).toDate()
        : createdAtRaw instanceof Date || typeof createdAtRaw === "string"
          ? createdAtRaw
          : null;

    if (
      input.outcome === "paid" &&
      isPendingSubscriptionCheckoutExpired({createdAt: createdAtDate})
    ) {
      transaction.update(paymentRef, {
        status: "expired",
        expiredAt: timestamp,
        expiredReason: "checkout_timeout",
        updatedAt: timestamp,
      });

      return {
        paymentId,
        outcome: "failed" as const,
        applied: true,
        duplicate: false,
        tier: "basic" as const,
        expired: true,
      };
    }

    if (input.outcome === "failed") {
      transaction.update(paymentRef, {
        status: "failed",
        ...(paymentMethod ? {paymentMethod} : {}),
        updatedAt: timestamp,
        completedAt: timestamp,
      });

      return {
        paymentId,
        outcome: "failed" as const,
        applied: true,
        duplicate: false,
        tier: "basic" as const,
        expired: false,
      };
    }

    const amountInCentavos = payment.amountInCentavos;
    if (
      typeof amountInCentavos !== "number" ||
      !Number.isSafeInteger(amountInCentavos) ||
      amountInCentavos <= 0
    ) {
      throw new Error("Subscription payment amount is invalid.");
    }

    const catalog = mapCatalog(
      catalogSnap.data() as Record<string, unknown> | undefined,
    );
    const existingEntitlement = mapEntitlement(
      providerId,
      entitlementSnap.data() as Record<string, unknown> | undefined,
    );
    const catalogVersion =
      typeof payment.catalogVersion === "number" &&
      Number.isSafeInteger(payment.catalogVersion) &&
      payment.catalogVersion > 0
        ? payment.catalogVersion
        : catalog.catalogVersion;

    const now = new Date();
    const {periodStartAt, periodEndAt} = computeNextSubscriptionPeriod({
      now,
      currentPeriodEndAt: existingEntitlement.currentPeriodEndAt,
      periodDays: catalog.billingPeriodDays,
    });

    const walletData = (walletSnap.exists ? walletSnap.data() : undefined) as
      | Record<string, unknown>
      | undefined;
    const currentAvailable =
      typeof walletData?.availableBalanceInCentavos === "number" &&
      Number.isSafeInteger(walletData.availableBalanceInCentavos) &&
      walletData.availableBalanceInCentavos >= 0
        ? walletData.availableBalanceInCentavos
        : 0;
    const currentCollected =
      typeof walletData?.totalCollectedInCentavos === "number" &&
      Number.isSafeInteger(walletData.totalCollectedInCentavos) &&
      walletData.totalCollectedInCentavos >= 0
        ? walletData.totalCollectedInCentavos
        : 0;
    const currentWithdrawn =
      typeof walletData?.withdrawnInCentavos === "number" &&
      Number.isSafeInteger(walletData.withdrawnInCentavos) &&
      walletData.withdrawnInCentavos >= 0
        ? walletData.withdrawnInCentavos
        : 0;

    transaction.set(
      entitlementRef,
      {
        schemaVersion: 1,
        providerId,
        tier: "premium",
        status: "active",
        currentPeriodStartAt: periodStartAt,
        currentPeriodEndAt: periodEndAt,
        priceInCentavos: amountInCentavos,
        introUsed: true,
        cancelAtPeriodEnd: false,
        canceledAt: null,
        cancelReason: null,
        catalogVersionAtPurchase: catalogVersion,
        lastPaymentId: paymentId,
        paymentCount: (existingEntitlement.paymentCount ?? 0) + 1,
        totalPaidInCentavos:
          (existingEntitlement.totalPaidInCentavos ?? 0) + amountInCentavos,
        updatedAt: timestamp,
      },
      {merge: true},
    );

    transaction.set(
      providerRef,
      {
        isPremiumSubscriber: true,
        subscriptionDiscoveryBoost: catalog.premium.discoveryBoostWeight,
        subscriptionTier: "premium",
        subscriptionUpdatedAt: timestamp,
      },
      {merge: true},
    );

    transaction.update(paymentRef, {
      status: "paid",
      currency: "PHP",
      ...(paymentMethod ? {paymentMethod} : {}),
      periodStartAt,
      periodEndAt,
      paidAt: timestamp,
      updatedAt: timestamp,
      completedAt: timestamp,
    });

    const walletPayload = {
      schemaVersion: COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
      currency: "PHP",
      availableBalanceInCentavos: currentAvailable + amountInCentavos,
      totalCollectedInCentavos: currentCollected + amountInCentavos,
      withdrawnInCentavos: currentWithdrawn,
      updatedAt: timestamp,
      lastCreditedAt: timestamp,
      lastCreditedPaymentId: paymentId,
      lastCreditedAmountInCentavos: amountInCentavos,
    };

    if (walletSnap.exists) {
      transaction.update(walletRef, walletPayload);
    } else {
      transaction.create(walletRef, {
        ...walletPayload,
        createdAt: timestamp,
      });
    }

    transaction.create(creditLedgerRef, {
      schemaVersion: COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
      entryId: creditLedgerId,
      entryType: "subscription_payment_credited",
      paymentId,
      withdrawalId: null,
      providerId,
      amountInCentavos,
      currency: "PHP",
      gatewayMode: "sandbox_mock",
      createdAt: timestamp,
    });

    return {
      paymentId,
      outcome: "paid" as const,
      applied: true,
      duplicate: false,
      tier: "premium" as const,
      expired: false,
    };
  });

  if (transactionResult.expired) {
    throw new Error(
      "This subscription checkout has expired. Start a new upgrade checkout.",
    );
  }

  if (transactionResult.outcome === "paid" && transactionResult.applied) {
    const existingPendingSnap = await adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
      .where("providerId", "==", providerId)
      .limit(50)
      .get();
    const staleDocs = existingPendingSnap.docs.filter(
      (doc) => doc.id !== paymentId && doc.data()?.status === "pending",
    );
    if (staleDocs.length > 0) {
      const batch = adminDb.batch();
      const timestamp = FieldValue.serverTimestamp();
      for (const doc of staleDocs) {
        batch.update(doc.ref, {
          status: "expired",
          expiredAt: timestamp,
          expiredReason: "superseded_by_paid_checkout",
          updatedAt: timestamp,
        });
      }
      await batch.commit();
    }
  }

  return {
    paymentId: transactionResult.paymentId,
    outcome: transactionResult.outcome,
    applied: transactionResult.applied,
    duplicate: transactionResult.duplicate,
    tier: transactionResult.tier,
  };
}

export type ProviderSubscriptionCancelMode = "end_of_period" | "immediate";

export type CancelProviderSubscriptionInput = {
  mode: ProviderSubscriptionCancelMode;
  reason?: string;
};

export type CancelProviderSubscriptionResult = {
  modeApplied: ProviderSubscriptionCancelMode;
  effectiveTier: "basic" | "premium";
  effectiveStatus: "active" | "grace" | "lapsed";
  cancelAtPeriodEnd: boolean;
  currentPeriodEndAt: string | null;
};

export type ResumeProviderSubscriptionResult = {
  effectiveTier: "premium";
  effectiveStatus: "active";
  cancelAtPeriodEnd: false;
  currentPeriodEndAt: string | null;
};

export async function cancelProviderSubscription(
  input: CancelProviderSubscriptionInput,
): Promise<CancelProviderSubscriptionResult> {
  if (input.mode !== "end_of_period" && input.mode !== "immediate") {
    throw new Error("Choose how you want to cancel your subscription.");
  }

  const trimmedReason =
    typeof input.reason === "string" ? input.reason.trim().slice(0, 500) : "";

  const provider = await requireApprovedProvider();
  const providerId = requireProviderId(provider.providerId);

  const catalogRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc("providerSubscriptions");
  const entitlementRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
    .doc(providerId);
  const providerRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providers)
    .doc(providerId);

  return adminDb.runTransaction(async (transaction) => {
    const [catalogSnap, entitlementSnap] = await Promise.all([
      transaction.get(catalogRef),
      transaction.get(entitlementRef),
    ]);

    const catalog = mapCatalog(
      catalogSnap.data() as Record<string, unknown> | undefined,
    );
    const entitlement = mapEntitlement(
      providerId,
      entitlementSnap.data() as Record<string, unknown> | undefined,
    );
    const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);

    if (!features.premiumFeaturesActive) {
      throw new Error("You do not have an active Premium subscription to cancel.");
    }

    const timestamp = FieldValue.serverTimestamp();
    const applyImmediate =
      input.mode === "immediate" || features.effectiveStatus !== "active";

    if (applyImmediate) {
      transaction.set(
        entitlementRef,
        {
          schemaVersion: 1,
          providerId,
          tier: "basic",
          status: "lapsed",
          priceInCentavos: 0,
          introUsed: true,
          cancelAtPeriodEnd: false,
          canceledAt: timestamp,
          cancelReason: trimmedReason || null,
          currentPeriodEndAt: timestamp,
          updatedAt: timestamp,
        },
        {merge: true},
      );

      transaction.set(
        providerRef,
        {
          isPremiumSubscriber: false,
          subscriptionDiscoveryBoost: 0,
          subscriptionTier: "basic",
          subscriptionUpdatedAt: timestamp,
        },
        {merge: true},
      );

      return {
        modeApplied: "immediate",
        effectiveTier: "basic",
        effectiveStatus: "lapsed",
        cancelAtPeriodEnd: false,
        currentPeriodEndAt: null,
      };
    }

    transaction.set(
      entitlementRef,
      {
        schemaVersion: 1,
        providerId,
        tier: "premium",
        status: "active",
        introUsed: true,
        cancelAtPeriodEnd: true,
        canceledAt: timestamp,
        cancelReason: trimmedReason || null,
        updatedAt: timestamp,
      },
      {merge: true},
    );

    return {
      modeApplied: "end_of_period",
      effectiveTier: "premium",
      effectiveStatus: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEndAt: entitlement.currentPeriodEndAt,
    };
  });
}

export async function resumeProviderSubscription(): Promise<ResumeProviderSubscriptionResult> {
  const provider = await requireApprovedProvider();
  const providerId = requireProviderId(provider.providerId);

  const catalogRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc("providerSubscriptions");
  const entitlementRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
    .doc(providerId);

  return adminDb.runTransaction(async (transaction) => {
    const [catalogSnap, entitlementSnap] = await Promise.all([
      transaction.get(catalogRef),
      transaction.get(entitlementRef),
    ]);

    const catalog = mapCatalog(
      catalogSnap.data() as Record<string, unknown> | undefined,
    );
    const entitlement = mapEntitlement(
      providerId,
      entitlementSnap.data() as Record<string, unknown> | undefined,
    );
    const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);

    if (
      entitlement.tier !== "premium" ||
      features.effectiveStatus !== "active" ||
      !entitlement.cancelAtPeriodEnd
    ) {
      throw new Error(
        "This Premium subscription cannot be resumed. Start a new checkout to subscribe.",
      );
    }

    transaction.set(
      entitlementRef,
      {
        cancelAtPeriodEnd: false,
        canceledAt: null,
        cancelReason: null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      {merge: true},
    );

    return {
      effectiveTier: "premium",
      effectiveStatus: "active",
      cancelAtPeriodEnd: false,
      currentPeriodEndAt: entitlement.currentPeriodEndAt,
    };
  });
}
