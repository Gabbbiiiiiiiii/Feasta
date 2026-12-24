import {
  DEFAULT_BASIC_PLAN_ID,
  DEFAULT_PREMIUM_PLAN_ID,
  PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
  PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
  SUBSCRIPTION_PLAN_ID_PATTERN,
  buildDefaultPremiumSubscriptionPlan,
  canAddPackageGalleryImage,
  canPublishAnotherAddonService,
  canPublishAnotherPackage,
  computeNextSubscriptionPeriod,
  defaultProviderSubscriptionEntitlement,
  findSubscriptionPlanById,
  normalizeProviderSubscriptionCatalog,
  resolveEffectiveSubscriptionFeatures,
  resolveEffectiveSubscriptionStatus,
  resolveEntitlementPlanId,
  resolveFeaturedPaidPlan,
  resolvePlanCheckoutPriceInCentavos,
  type ProviderSubscriptionAdminOverrideAction,
  type ProviderSubscriptionCatalog,
  type ProviderSubscriptionEntitlement,
  type ProviderSubscriptionPlan,
  type ProviderSubscriptionStatus,
  type ProviderSubscriptionTier,
  type ResolvedProviderSubscriptionFeatures,
} from "@feasta/shared-types/provider-subscription";
import {HttpsError} from "firebase-functions/v2/https";
import type {
  DocumentData,
  DocumentReference,
  Firestore,
  Transaction,
} from "firebase-admin/firestore";

import {
  writeAdminNotificationsInTransaction,
} from "../shared/admin-notification-domain.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {
  COMPANY_SUBSCRIPTION_LEDGER_COLLECTION,
  COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTIONS_DOC_PATH,
  companySubscriptionCreditLedgerId,
  parseCompanySubscriptionWallet,
  planCompanySubscriptionCredit,
} from "./company-subscription-finance-domain.js";

const COLLECTIONS = {
  appSettings: "appSettings",
  packages: "packages",
  addons: "addons",
  providers: "providers",
  providerSubscriptions: "providerSubscriptions",
} as const;

function mapCatalog(data: DocumentData | undefined): ProviderSubscriptionCatalog {
  return normalizeProviderSubscriptionCatalog(
    data as Record<string, unknown> | undefined,
  );
}

function mapEntitlement(
  providerId: string,
  data: DocumentData | undefined,
): ProviderSubscriptionEntitlement {
  const defaults = defaultProviderSubscriptionEntitlement(providerId);
  if (!data) return defaults;

  const toIso = (value: unknown): string | null => {
    if (value && typeof value === "object" && "toDate" in value) {
      return (value as {toDate: () => Date}).toDate().toISOString();
    }
    return typeof value === "string" ? value : null;
  };

  const tier = data.tier === "premium" ? "premium" : "basic";
  const rawPlanId = typeof data.planId === "string" ? data.planId.trim() : "";
  const planId =
    rawPlanId.length > 0 && SUBSCRIPTION_PLAN_ID_PATTERN.test(rawPlanId)
      ? tier === "basic" && rawPlanId !== DEFAULT_BASIC_PLAN_ID
        ? DEFAULT_BASIC_PLAN_ID
        : rawPlanId
      : tier === "premium"
        ? DEFAULT_PREMIUM_PLAN_ID
        : DEFAULT_BASIC_PLAN_ID;
  const planNameSnapshot =
    typeof data.planNameSnapshot === "string" &&
    data.planNameSnapshot.trim().length > 0
      ? data.planNameSnapshot.trim()
      : null;
  const status =
    data.status === "grace" || data.status === "lapsed" || data.status === "active"
      ? data.status
      : "active";

  return {
    schemaVersion: 1,
    providerId,
    tier,
    planId,
    planNameSnapshot,
    status,
    currentPeriodStartAt: toIso(data.currentPeriodStartAt),
    currentPeriodEndAt: toIso(data.currentPeriodEndAt),
    priceInCentavos:
      typeof data.priceInCentavos === "number" ? data.priceInCentavos : defaults.priceInCentavos,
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

export function subscriptionCatalogRef(db: Firestore): DocumentReference {
  return db
    .collection(COLLECTIONS.appSettings)
    .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID);
}

export function providerSubscriptionRef(
  db: Firestore,
  providerId: string,
): DocumentReference {
  return db.collection(COLLECTIONS.providerSubscriptions).doc(providerId);
}

export async function readSubscriptionCatalogInTransaction(
  transaction: Transaction,
  db: Firestore,
): Promise<ProviderSubscriptionCatalog> {
  const snapshot = await transaction.get(subscriptionCatalogRef(db));
  return mapCatalog(snapshot.data());
}

export async function readProviderEntitlementInTransaction(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
): Promise<ProviderSubscriptionEntitlement> {
  const snapshot = await transaction.get(providerSubscriptionRef(db, providerId));
  return mapEntitlement(providerId, snapshot.data());
}

export async function countPublishedPackagesInTransaction(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
): Promise<number> {
  const snapshot = await transaction.get(
    db
      .collection(COLLECTIONS.packages)
      .where("providerId", "==", providerId)
      .limit(500),
  );
  return snapshot.docs.filter((doc) => {
    const data = doc.data();
    return data?.isDeleted !== true && data?.status === "published";
  }).length;
}

export async function countPublishedAddonServicesInTransaction(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
): Promise<number> {
  const snapshot = await transaction.get(
    db
      .collection(COLLECTIONS.addons)
      .where("providerId", "==", providerId)
      .limit(500),
  );
  return snapshot.docs.filter((doc) => {
    const data = doc.data();
    const status = data?.status;
    return data?.isDeleted !== true && (status === "published" || status === "active");
  }).length;
}

export async function resolveProviderSubscriptionFeaturesInTransaction(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
}): Promise<{
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  features: ResolvedProviderSubscriptionFeatures;
}> {
  const [catalog, entitlement] = await Promise.all([
    readSubscriptionCatalogInTransaction(input.transaction, input.db),
    readProviderEntitlementInTransaction(input.transaction, input.db, input.providerId),
  ]);
  return {
    catalog,
    entitlement,
    features: resolveEffectiveSubscriptionFeatures(catalog, entitlement),
  };
}

function writeProviderSubscriptionProjection(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
  features: ResolvedProviderSubscriptionFeatures,
): void {
  transaction.set(
    db.collection(COLLECTIONS.providers).doc(providerId),
    {
      isPremiumSubscriber: features.showPremiumBadge,
      subscriptionDiscoveryBoost: features.discoveryBoostWeight,
      subscriptionTier: features.effectiveTier,
      subscriptionPlanId: features.effectivePlanId,
      subscriptionPlanName: features.effectivePlanName,
      subscriptionUpdatedAt: serverTimestamp(),
    },
    {merge: true},
  );
}

export async function assertProviderCanPublishPackage(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  packageAlreadyPublished?: boolean;
}): Promise<() => void> {
  if (input.packageAlreadyPublished) return () => undefined;

  const [catalog, entitlement, publishedCount] = await Promise.all([
    readSubscriptionCatalogInTransaction(input.transaction, input.db),
    readProviderEntitlementInTransaction(input.transaction, input.db, input.providerId),
    countPublishedPackagesInTransaction(input.transaction, input.db, input.providerId),
  ]);

  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);

  if (
    canPublishAnotherPackage({
      catalog,
      entitlement,
      publishedPackageCount: publishedCount,
    })
  ) {
    // Caller must invoke only after all transaction reads have completed.
    return () =>
      writeProviderSubscriptionProjection(
        input.transaction,
        input.db,
        input.providerId,
        features,
      );
  }

  const limit = features.maxPublishedPackages ?? catalog.basic.maxPublishedPackages ?? 5;
  throw new HttpsError(
    "failed-precondition",
    `${features.effectivePlanName} plan allows up to ${limit} published packages. ` +
      "Upgrade your subscription for higher limits.",
    {reason: "PROVIDER_SUBSCRIPTION_PACKAGE_LIMIT"},
  );
}

export async function assertProviderCanPublishAddonService(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  serviceAlreadyPublished?: boolean;
}): Promise<() => void> {
  if (input.serviceAlreadyPublished) return () => undefined;

  const [catalog, entitlement, publishedCount] = await Promise.all([
    readSubscriptionCatalogInTransaction(input.transaction, input.db),
    readProviderEntitlementInTransaction(input.transaction, input.db, input.providerId),
    countPublishedAddonServicesInTransaction(input.transaction, input.db, input.providerId),
  ]);

  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);

  if (
    canPublishAnotherAddonService({
      catalog,
      entitlement,
      publishedAddonServiceCount: publishedCount,
    })
  ) {
    // Caller must invoke only after all transaction reads have completed.
    return () =>
      writeProviderSubscriptionProjection(
        input.transaction,
        input.db,
        input.providerId,
        features,
      );
  }

  const limit =
    features.maxPublishedAddonServices ??
    catalog.basic.maxPublishedAddonServices ??
    5;
  throw new HttpsError(
    "failed-precondition",
    `${features.effectivePlanName} plan allows up to ${limit} published services. ` +
      "Upgrade your subscription for higher limits.",
    {reason: "PROVIDER_SUBSCRIPTION_ADDON_LIMIT"},
  );
}

export async function assertProviderPackageGalleryWithinLimit(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  nextImageCount: number;
  previousImageCount?: number;
}): Promise<void> {
  const previous = input.previousImageCount ?? 0;
  if (input.nextImageCount <= previous) return;

  const {catalog, entitlement, features} = await resolveProviderSubscriptionFeaturesInTransaction({
    transaction: input.transaction,
    db: input.db,
    providerId: input.providerId,
  });

  if (
    canAddPackageGalleryImage({
      catalog,
      entitlement,
      currentImageCount: previous,
      addingCount: input.nextImageCount - previous,
    })
  ) {
    return;
  }

  throw new HttpsError(
    "failed-precondition",
    `Your plan allows up to ${features.maxPackageGalleryImages} package gallery images.`,
    {reason: "PROVIDER_SUBSCRIPTION_GALLERY_LIMIT"},
  );
}

export function activatePremiumEntitlementWrite(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  catalog: ProviderSubscriptionCatalog;
  planId?: string | null;
  existingEntitlement?: ProviderSubscriptionEntitlement | null;
  priceInCentavos: number;
  catalogVersion: number;
  introUsed: boolean;
  paymentId?: string | null;
  periodDays?: number;
  now?: Date;
}): {
  planId: string;
  planName: string;
  periodStartAt: Date;
  periodEndAt: Date;
} {
  const now = input.now ?? new Date();
  const billingDays =
    typeof input.periodDays === "number" &&
    Number.isSafeInteger(input.periodDays) &&
    input.periodDays > 0
      ? input.periodDays
      : input.catalog.billingPeriodDays || PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS;

  const targetPlan =
    (input.planId ? findSubscriptionPlanById(input.catalog, input.planId) : null) ??
    resolveFeaturedPaidPlan(input.catalog) ??
    findSubscriptionPlanById(input.catalog, DEFAULT_PREMIUM_PLAN_ID) ??
    buildDefaultPremiumSubscriptionPlan(input.catalog.premium);

  // Switching to a different paid plan takes effect immediately for a fresh cycle.
  // Renewing the same active paid plan extends from the existing period end.
  const existingPlanId = input.existingEntitlement
    ? resolveEntitlementPlanId(input.existingEntitlement)
    : null;
  const isSameActivePaidPlan =
    input.existingEntitlement?.tier === "premium" &&
    existingPlanId === targetPlan.planId;

  const {periodStartAt, periodEndAt} = computeNextSubscriptionPeriod({
    now,
    currentPeriodEndAt: isSameActivePaidPlan
      ? (input.existingEntitlement?.currentPeriodEndAt ?? null)
      : null,
    periodDays: billingDays,
  });

  const existingPaymentCount = input.existingEntitlement?.paymentCount ?? 0;
  const existingTotalPaid = input.existingEntitlement?.totalPaidInCentavos ?? 0;
  const recordPaymentTotals =
    typeof input.paymentId === "string" && input.paymentId.trim().length > 0;

  input.transaction.set(
    providerSubscriptionRef(input.db, input.providerId),
    {
      schemaVersion: 1,
      providerId: input.providerId,
      tier: "premium",
      planId: targetPlan.planId,
      planNameSnapshot: targetPlan.name,
      status: "active",
      currentPeriodStartAt: periodStartAt,
      currentPeriodEndAt: periodEndAt,
      priceInCentavos: input.priceInCentavos,
      introUsed: input.introUsed,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      cancelReason: null,
      catalogVersionAtPurchase: input.catalogVersion,
      ...(recordPaymentTotals
        ? {
          lastPaymentId: input.paymentId,
          paymentCount: existingPaymentCount + 1,
          totalPaidInCentavos: existingTotalPaid + input.priceInCentavos,
        }
        : {}),
      updatedAt: serverTimestamp(),
    },
    {merge: true},
  );

  writeProviderSubscriptionProjection(
    input.transaction,
    input.db,
    input.providerId,
    {
      effectiveTier: "premium",
      effectivePlanId: targetPlan.planId,
      effectivePlanName: targetPlan.name,
      effectiveStatus: "active",
      premiumFeaturesActive: true,
      showPremiumBadge: targetPlan.showVerifiedBadge,
      badgeLabel: targetPlan.showVerifiedBadge
        ? (targetPlan.badgeLabel ?? targetPlan.name)
        : null,
      maxPublishedPackages: targetPlan.maxPublishedPackages,
      maxPublishedAddonServices: targetPlan.maxPublishedAddonServices,
      maxPackageGalleryImages: targetPlan.maxPackageGalleryImages,
      discoveryBoostWeight: targetPlan.discoveryBoostWeight,
      analyticsLevel: targetPlan.analyticsLevel,
    },
  );

  return {
    planId: targetPlan.planId,
    planName: targetPlan.name,
    periodStartAt,
    periodEndAt,
  };
}

export async function settleProviderSubscriptionPaymentInTransaction(input: {
  transaction: Transaction;
  db: Firestore;
  paymentId: string;
  paymentRef: DocumentReference;
  paymentData: Record<string, unknown>;
  paymentMethod?: "gcash" | "card" | "maya" | null;
  gatewayPaymentId?: string | null;
  adminRecipientIds?: readonly string[];
  now?: Date;
}): Promise<{
  paymentId: string;
  applied: boolean;
  duplicate: boolean;
  tier: "premium";
  planId: string;
  planName: string;
  periodStartAt: string | null;
  periodEndAt: string | null;
}> {
  const {transaction, db, paymentId, paymentRef, paymentData} = input;
  const requestedPlanId =
    typeof paymentData.planId === "string" &&
    SUBSCRIPTION_PLAN_ID_PATTERN.test(paymentData.planId.trim())
      ? paymentData.planId.trim()
      : DEFAULT_PREMIUM_PLAN_ID;
  const fallbackPlanName =
    typeof paymentData.planName === "string" &&
    paymentData.planName.trim().length > 0
      ? paymentData.planName.trim()
      : "Premium";

  if (paymentData.status === "paid") {
    return {
      paymentId,
      applied: false,
      duplicate: true,
      tier: "premium",
      planId: requestedPlanId,
      planName: fallbackPlanName,
      periodStartAt: null,
      periodEndAt: null,
    };
  }
  if (paymentData.status !== "pending") {
    throw new HttpsError(
      "failed-precondition",
      "This subscription checkout can no longer be completed.",
    );
  }

  const providerId =
    typeof paymentData.providerId === "string" &&
    paymentData.providerId.trim().length > 0
      ? paymentData.providerId.trim()
      : null;
  if (!providerId) {
    throw new HttpsError(
      "failed-precondition",
      "Subscription payment is missing provider identity.",
    );
  }

  const amountInCentavos = paymentData.amountInCentavos;
  if (
    typeof amountInCentavos !== "number" ||
    !Number.isSafeInteger(amountInCentavos) ||
    amountInCentavos <= 0
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Subscription payment amount is invalid.",
    );
  }

  const creditLedgerId = companySubscriptionCreditLedgerId(paymentId);
  const creditLedgerRef = db
    .collection(COMPANY_SUBSCRIPTION_LEDGER_COLLECTION)
    .doc(creditLedgerId);
  const walletRef = db
    .collection(COMPANY_SUBSCRIPTIONS_DOC_PATH.collection)
    .doc(COMPANY_SUBSCRIPTIONS_DOC_PATH.document);

  const [catalogSnap, entitlementSnap, walletSnap, creditLedgerSnap] =
    await Promise.all([
      transaction.get(subscriptionCatalogRef(db)),
      transaction.get(providerSubscriptionRef(db, providerId)),
      transaction.get(walletRef),
      transaction.get(creditLedgerRef),
    ]);

  if (creditLedgerSnap.exists) {
    return {
      paymentId,
      applied: false,
      duplicate: true,
      tier: "premium",
      planId: requestedPlanId,
      planName: fallbackPlanName,
      periodStartAt: null,
      periodEndAt: null,
    };
  }

  const catalog = mapCatalog(catalogSnap.data());
  const existingEntitlement = mapEntitlement(providerId, entitlementSnap.data());
  const catalogVersion =
    typeof paymentData.catalogVersion === "number" &&
    Number.isSafeInteger(paymentData.catalogVersion) &&
    paymentData.catalogVersion > 0
      ? paymentData.catalogVersion
      : catalog.catalogVersion;

  const {planId, planName, periodStartAt, periodEndAt} =
    activatePremiumEntitlementWrite({
      transaction,
      db,
      providerId,
      catalog,
      planId: requestedPlanId,
      existingEntitlement,
      priceInCentavos: amountInCentavos,
      catalogVersion,
      introUsed: true,
      paymentId,
      now: input.now,
    });

  const wallet = parseCompanySubscriptionWallet(
    walletSnap.exists ? (walletSnap.data() ?? {}) : null,
  );
  const plannedCredit = planCompanySubscriptionCredit({
    wallet,
    amountInCentavos,
    alreadyCredited: false,
  });

  const timestamp = serverTimestamp();

  transaction.update(paymentRef, {
    status: "paid",
    currency: "PHP",
    planId,
    planName,
    ...(input.paymentMethod ? {paymentMethod: input.paymentMethod} : {}),
    ...(input.gatewayPaymentId
      ? {gatewayPaymentId: input.gatewayPaymentId}
      : {}),
    periodStartAt,
    periodEndAt,
    paidAt: timestamp,
    completedAt: timestamp,
    updatedAt: timestamp,
  });

  const walletPayload = {
    ...plannedCredit.wallet,
    updatedAt: timestamp,
    lastCreditedAt: timestamp,
    lastCreditedPaymentId: paymentId,
    lastCreditedAmountInCentavos: plannedCredit.amountInCentavos,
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
    planId,
    amountInCentavos: plannedCredit.amountInCentavos,
    currency: "PHP",
    gatewayMode:
      typeof paymentData.gatewayMode === "string"
        ? paymentData.gatewayMode
        : "sandbox_mock",
    createdAt: timestamp,
  });

  if (input.adminRecipientIds && input.adminRecipientIds.length > 0) {
    const providerBusinessName =
      typeof paymentData.providerBusinessName === "string" &&
      paymentData.providerBusinessName.trim().length > 0
        ? paymentData.providerBusinessName.trim()
        : "A provider";
    const priorPlanId = resolveEntitlementPlanId(existingEntitlement);
    const isPlanSwitch =
      existingEntitlement.tier === "premium" && priorPlanId !== planId;
    const isRenewal =
      existingEntitlement.tier === "premium" && priorPlanId === planId;
    const formattedPhp = formatSubscriptionPhp(plannedCredit.amountInCentavos);
    const title = isPlanSwitch
      ? `Provider switched to ${planName}`
      : isRenewal
        ? `Provider renewed ${planName}`
        : `Provider subscribed to ${planName}`;

    writeAdminNotificationsInTransaction(
      transaction,
      db,
      input.adminRecipientIds,
      {
        scope: "sub_paid",
        entityId: paymentId,
        title,
        message:
          `${providerBusinessName} paid ${formattedPhp} for ${planName} ` +
          `(${catalog.billingPeriodDays} days).`,
        type: "provider_subscription_paid",
        relatedCollection: "providerSubscriptionPayments",
        relatedId: paymentId,
        metadata: {
          providerId,
          planId,
          planName,
          amountInCentavos: plannedCredit.amountInCentavos,
          isPlanSwitch,
          isRenewal,
        },
      },
    );
  }

  return {
    paymentId,
    applied: true,
    duplicate: false,
    tier: "premium",
    planId,
    planName,
    periodStartAt: periodStartAt.toISOString(),
    periodEndAt: periodEndAt.toISOString(),
  };
}

function formatSubscriptionPhp(centavos: number): string {
  const hasCentavos = centavos % 100 !== 0;
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: hasCentavos ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

export function resolveCheckoutQuote(input: {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  planId?: string | null;
}): {
  plan: ProviderSubscriptionPlan;
  planId: string;
  planName: string;
  amountInCentavos: number;
  regularPriceInCentavos: number;
  usingIntro: boolean;
  alreadyPremium: boolean;
  isPlanSwitch: boolean;
} {
  let targetPlan: ProviderSubscriptionPlan | null = null;
  if (typeof input.planId === "string" && input.planId.trim().length > 0) {
    targetPlan = findSubscriptionPlanById(input.catalog, input.planId);
    if (!targetPlan || targetPlan.kind !== "paid") {
      throw new HttpsError(
        "invalid-argument",
        "Choose a valid paid subscription plan.",
      );
    }
    if (targetPlan.status !== "active") {
      throw new HttpsError(
        "failed-precondition",
        "This subscription plan is no longer available for new signups.",
      );
    }
  } else {
    targetPlan = resolveFeaturedPaidPlan(input.catalog);
    if (!targetPlan) {
      throw new HttpsError(
        "failed-precondition",
        "No active paid subscription plan is currently available.",
      );
    }
  }

  const features = resolveEffectiveSubscriptionFeatures(
    input.catalog,
    input.entitlement,
  );
  const amountInCentavos = resolvePlanCheckoutPriceInCentavos({
    plan: targetPlan,
    introUsed: input.entitlement.introUsed,
  });
  const usingIntro =
    !input.entitlement.introUsed &&
    targetPlan.introPriceInCentavos !== null &&
    targetPlan.introPriceInCentavos >= 0 &&
    targetPlan.introPriceInCentavos < targetPlan.priceInCentavos;
  const isPlanSwitch =
    features.premiumFeaturesActive &&
    features.effectivePlanId !== targetPlan.planId;

  return {
    plan: targetPlan,
    planId: targetPlan.planId,
    planName: targetPlan.name,
    amountInCentavos,
    regularPriceInCentavos: targetPlan.priceInCentavos,
    usingIntro,
    alreadyPremium: features.premiumFeaturesActive,
    isPlanSwitch,
  };
}

export type SubscriptionReconciliationPlan = {
  nextTier: ProviderSubscriptionTier;
  nextPlanId: string;
  nextPlanName: string;
  nextStatus: ProviderSubscriptionStatus;
  features: ResolvedProviderSubscriptionFeatures;
  transitionKind: "entered_grace" | "lapsed";
};

export function planSubscriptionReconciliationTransition(input: {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  nowMs: number;
}): SubscriptionReconciliationPlan | null {
  const {catalog, entitlement, nowMs} = input;

  if (entitlement.tier !== "premium") {
    return null;
  }

  const effectiveStatus = resolveEffectiveSubscriptionStatus(
    catalog,
    entitlement,
    nowMs,
  );
  const features = resolveEffectiveSubscriptionFeatures(
    catalog,
    entitlement,
    nowMs,
  );

  if (effectiveStatus === "active") {
    return null;
  }

  if (effectiveStatus === "grace") {
    if (entitlement.status === "grace") {
      return null;
    }
    return {
      nextTier: "premium",
      nextPlanId: resolveEntitlementPlanId(entitlement),
      nextPlanName: features.effectivePlanName,
      nextStatus: "grace",
      features,
      transitionKind: "entered_grace",
    };
  }

  return {
    nextTier: "basic",
    nextPlanId: DEFAULT_BASIC_PLAN_ID,
    nextPlanName: features.effectivePlanName,
    nextStatus: "lapsed",
    features,
    transitionKind: "lapsed",
  };
}

export {mapCatalog, mapEntitlement, writeProviderSubscriptionProjection};
