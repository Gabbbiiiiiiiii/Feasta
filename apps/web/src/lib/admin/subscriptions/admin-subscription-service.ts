import "server-only";

import {
  COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTIONS_DOC_ID,
  DEFAULT_BASIC_PLAN_ID,
  DEFAULT_PREMIUM_PLAN_ID,
  FIRESTORE_COLLECTIONS,
  MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS,
  MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS,
  PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
  SUBSCRIPTION_PLAN_ID_PATTERN,
  buildDefaultBasicSubscriptionPlan,
  companySubscriptionCreditLedgerId,
  computeNextSubscriptionPeriod,
  defaultProviderSubscriptionEntitlement,
  findSubscriptionPlanById,
  getCatalogPlans,
  normalizeProviderSubscriptionCatalog,
  resolveEffectiveSubscriptionFeatures,
  resolveEffectiveSubscriptionPaymentStatus,
  resolveEntitlementPlanId,
  resolveFeaturedPaidPlan,
  type ProviderSubscriptionAdminOverrideAction,
  type ProviderSubscriptionCatalog,
  type ProviderSubscriptionEntitlement,
  type ProviderSubscriptionPaymentStatus,
  type ProviderSubscriptionStatus,
  type ProviderSubscriptionTier,
} from "@feasta/shared-types";
import {FieldValue} from "firebase-admin/firestore";

import {requireAdmin} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

import type {
  AdminReconcileSubscriptionsResult,
  AdminSubscriberDetails,
  AdminSubscriberRow,
  AdminSubscriptionCatalogSummary,
  AdminSubscriptionOverrideResult,
  AdminSubscriptionPaymentRow,
  AdminSubscriptionsBoard,
  AdminSubscriptionWalletSummary,
  AdminSubscriptionWithdrawalRow,
  GrantComplimentaryPremiumInput,
  RevokePremiumSubscriptionInput,
} from "./admin-subscription-types";

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,180}$/u;

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

function toIso(value: unknown): string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as {toDate?: () => Date}).toDate === "function"
  ) {
    return (value as {toDate: () => Date}).toDate().toISOString();
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function readNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function readNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function mapCatalog(
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionCatalog {
  return normalizeProviderSubscriptionCatalog(data);
}

function summarizeCatalog(
  catalog: ProviderSubscriptionCatalog,
): AdminSubscriptionCatalogSummary {
  const introCentavos = catalog.premium.introPriceInCentavos ?? 0;
  const plans = getCatalogPlans(catalog);
  return {
    catalogVersion: catalog.catalogVersion,
    billingPeriodDays: catalog.billingPeriodDays,
    gracePeriodDays: catalog.gracePeriodDays,
    basicPriceInCentavos: catalog.basic.priceInCentavos,
    formattedBasicPrice: formatPhp(catalog.basic.priceInCentavos),
    premiumPriceInCentavos: catalog.premium.priceInCentavos,
    formattedPremiumPrice: formatPhp(catalog.premium.priceInCentavos),
    premiumIntroPriceInCentavos: introCentavos,
    formattedPremiumIntroPrice: formatPhp(introCentavos),
    basicMaxPublishedPackages: catalog.basic.maxPublishedPackages,
    basicMaxPublishedAddonServices: catalog.basic.maxPublishedAddonServices,
    basicMaxPackageGalleryImages: catalog.basic.maxPackageGalleryImages,
    premiumMaxPackageGalleryImages: catalog.premium.maxPackageGalleryImages,
    premiumDiscoveryBoostWeight: catalog.premium.discoveryBoostWeight,
    updatedAt: catalog.updatedAt,
    availablePlans: plans.map((plan) => ({
      planId: plan.planId,
      name: plan.name,
      kind: plan.kind,
      status: plan.status,
      priceInCentavos: plan.priceInCentavos,
      formattedPrice: formatPhp(plan.priceInCentavos),
      isFeatured: plan.isFeatured,
    })),
  };
}

function mapEntitlement(
  providerId: string,
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionEntitlement {
  const defaults = defaultProviderSubscriptionEntitlement(providerId);
  if (!data) return defaults;

  const tier: ProviderSubscriptionTier =
    data.tier === "premium" ? "premium" : "basic";
  const rawPlanId = readNonEmptyString(data.planId);
  const planId =
    rawPlanId && SUBSCRIPTION_PLAN_ID_PATTERN.test(rawPlanId)
      ? tier === "basic" && rawPlanId !== DEFAULT_BASIC_PLAN_ID
        ? DEFAULT_BASIC_PLAN_ID
        : rawPlanId
      : tier === "premium"
        ? DEFAULT_PREMIUM_PLAN_ID
        : DEFAULT_BASIC_PLAN_ID;
  const planNameSnapshot = readNonEmptyString(data.planNameSnapshot);
  const status: ProviderSubscriptionStatus =
    data.status === "grace" ||
    data.status === "lapsed" ||
    data.status === "active"
      ? data.status
      : "active";
  const overrideAction: ProviderSubscriptionAdminOverrideAction | null =
    data.lastAdminOverrideAction === "complimentary_grant" ||
    data.lastAdminOverrideAction === "admin_revoke"
      ? data.lastAdminOverrideAction
      : null;

  return {
    ...defaults,
    tier,
    planId,
    planNameSnapshot,
    status,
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
    lastPaymentId: readNonEmptyString(data.lastPaymentId),
    paymentCount: readNonNegativeInt(data.paymentCount, 0),
    totalPaidInCentavos: readNonNegativeInt(data.totalPaidInCentavos, 0),
    lastAdminOverrideAction: overrideAction,
    lastAdminOverrideReason: readNonEmptyString(data.lastAdminOverrideReason),
    lastAdminOverrideAt: toIso(data.lastAdminOverrideAt),
    lastAdminOverrideBy: readNonEmptyString(data.lastAdminOverrideBy),
    updatedAt: toIso(data.updatedAt),
  };
}

function mapWallet(
  data: Record<string, unknown> | undefined,
): AdminSubscriptionWalletSummary {
  const available = readNonNegativeInt(data?.availableBalanceInCentavos, 0);
  const collected = readNonNegativeInt(data?.totalCollectedInCentavos, 0);
  const withdrawn = readNonNegativeInt(data?.withdrawnInCentavos, 0);

  return {
    currency: "PHP",
    mode: "mock",
    availableBalanceInCentavos: available,
    formattedAvailableBalance: formatPhp(available),
    totalCollectedInCentavos: collected,
    formattedTotalCollected: formatPhp(collected),
    withdrawnInCentavos: withdrawn,
    formattedWithdrawn: formatPhp(withdrawn),
    lastCreditedAt: toIso(data?.lastCreditedAt),
    lastWithdrawnAt: toIso(data?.lastWithdrawnAt),
  };
}

function resolvePaymentPeriodWindow(input: {
  storedStartAt: string | null;
  storedEndAt: string | null;
  status: ProviderSubscriptionPaymentStatus;
  paymentId: string;
  paidAt: string | null;
  createdAt: string | null;
  entitlement: ProviderSubscriptionEntitlement | undefined;
  billingPeriodDays: number;
}): {periodStartAt: string | null; periodEndAt: string | null} {
  if (input.storedStartAt && input.storedEndAt) {
    return {
      periodStartAt: input.storedStartAt,
      periodEndAt: input.storedEndAt,
    };
  }

  if (input.status !== "paid") {
    return {
      periodStartAt: input.storedStartAt,
      periodEndAt: input.storedEndAt,
    };
  }

  if (
    input.entitlement?.currentPeriodStartAt &&
    input.entitlement.currentPeriodEndAt &&
    (!input.entitlement.lastPaymentId ||
      input.entitlement.lastPaymentId === input.paymentId)
  ) {
    return {
      periodStartAt: input.entitlement.currentPeriodStartAt,
      periodEndAt: input.entitlement.currentPeriodEndAt,
    };
  }

  const baseIso = input.paidAt ?? input.createdAt;
  const baseMs = baseIso ? Date.parse(baseIso) : Number.NaN;
  if (Number.isFinite(baseMs)) {
    return {
      periodStartAt: new Date(baseMs).toISOString(),
      periodEndAt: new Date(
        baseMs + input.billingPeriodDays * 86_400_000,
      ).toISOString(),
    };
  }

  return {
    periodStartAt: input.storedStartAt,
    periodEndAt: input.storedEndAt,
  };
}

function normalizePaymentStatus(value: unknown): ProviderSubscriptionPaymentStatus {
  if (
    value === "paid" ||
    value === "failed" ||
    value === "expired" ||
    value === "pending"
  ) {
    return value;
  }
  return "pending";
}

function mapWithdrawalRow(
  id: string,
  data: Record<string, unknown>,
): AdminSubscriptionWithdrawalRow {
  const amount = readNonNegativeInt(data.amountInCentavos, 0);
  const destination =
    data.destination && typeof data.destination === "object"
      ? (data.destination as Record<string, unknown>)
      : {};
  const destinationType = destination.type === "bank" ? "bank" : "gcash";
  const accountName = readNonEmptyString(destination.accountName) ?? "FEASTA";
  const destinationSummary =
    destinationType === "gcash"
      ? readNonEmptyString(destination.mobileMasked) ?? "Masked GCash"
      : [
          readNonEmptyString(destination.bankName),
          readNonEmptyString(destination.accountNumberMasked),
        ]
          .filter((part): part is string => Boolean(part))
          .join(" · ") || "Masked bank account";

  return {
    withdrawalId: readNonEmptyString(data.withdrawalId) ?? id,
    amountInCentavos: amount,
    formattedAmount: formatPhp(amount),
    destinationType,
    accountName,
    destinationSummary,
    status: readNonEmptyString(data.status) ?? "succeeded",
    completedAt: toIso(data.completedAt) ?? toIso(data.createdAt),
    withdrawnByAdminUid: readNonEmptyString(data.withdrawnByAdminUid),
  };
}

function buildSubscriberRow(input: {
  providerId: string;
  providerData: Record<string, unknown>;
  entitlement: ProviderSubscriptionEntitlement;
  catalog: ProviderSubscriptionCatalog;
  publishedPackageCount: number;
  publishedAddonCount: number;
  paidStats: {count: number; totalInCentavos: number; lastPaymentId: string | null};
  nowMs: number;
}): AdminSubscriberRow {
  const features = resolveEffectiveSubscriptionFeatures(
    input.catalog,
    input.entitlement,
    input.nowMs,
  );
  const providerName =
    readNonEmptyString(input.providerData.businessName) ??
    readNonEmptyString(input.providerData.displayName) ??
    `Provider ${input.providerId.slice(0, 8)}`;
  const paymentCount = Math.max(
    input.entitlement.paymentCount ?? 0,
    input.paidStats.count,
  );
  const totalPaidInCentavos = Math.max(
    input.entitlement.totalPaidInCentavos ?? 0,
    input.paidStats.totalInCentavos,
  );

  return {
    providerId: input.providerId,
    providerName,
    ownerUid:
      readNonEmptyString(input.providerData.ownerId) ??
      readNonEmptyString(input.providerData.ownerUid),
    providerEmail:
      readNonEmptyString(input.providerData.businessEmail) ??
      readNonEmptyString(input.providerData.email),
    effectiveTier: features.effectiveTier,
    effectiveStatus: features.effectiveStatus,
    storedTier: input.entitlement.tier,
    storedStatus: input.entitlement.status,
    planId: features.effectivePlanId,
    planName: features.effectivePlanName,
    premiumFeaturesActive: features.premiumFeaturesActive,
    currentPeriodStartAt: input.entitlement.currentPeriodStartAt,
    currentPeriodEndAt: input.entitlement.currentPeriodEndAt,
    cancelAtPeriodEnd: input.entitlement.cancelAtPeriodEnd === true,
    canceledAt: input.entitlement.canceledAt ?? null,
    introUsed: input.entitlement.introUsed,
    publishedPackageCount: input.publishedPackageCount,
    maxPublishedPackages: features.maxPublishedPackages,
    publishedAddonCount: input.publishedAddonCount,
    maxPublishedAddonServices: features.maxPublishedAddonServices,
    maxPackageGalleryImages: features.maxPackageGalleryImages,
    discoveryBoostWeight: features.discoveryBoostWeight,
    paymentCount,
    totalPaidInCentavos,
    formattedTotalPaid: formatPhp(totalPaidInCentavos),
    lastPaymentId:
      input.entitlement.lastPaymentId ?? input.paidStats.lastPaymentId,
    lastAdminOverrideAction: input.entitlement.lastAdminOverrideAction ?? null,
    lastAdminOverrideReason: input.entitlement.lastAdminOverrideReason ?? null,
    lastAdminOverrideAt: input.entitlement.lastAdminOverrideAt ?? null,
    lastAdminOverrideBy: input.entitlement.lastAdminOverrideBy ?? null,
  };
}

function requireValidProviderId(value: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!SAFE_ID_PATTERN.test(trimmed)) {
    throw new Error("The provider reference is invalid.");
  }
  return trimmed;
}

function requireValidReason(value: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (trimmed.length < 8 || trimmed.length > 500) {
    throw new Error("Audit reason must be between 8 and 500 characters.");
  }
  return trimmed;
}

export async function getAdminSubscriptionsBoard(): Promise<AdminSubscriptionsBoard> {
  await requireAdmin();
  const nowMs = Date.now();

  const [
    catalogSnap,
    walletSnap,
    providersSnap,
    entitlementsSnap,
    paymentsSnap,
    withdrawalsSnap,
    ledgerSnap,
    packagesSnap,
    addonsSnap,
  ] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.appSettings)
      .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.companyFinance)
      .doc(COMPANY_SUBSCRIPTIONS_DOC_ID)
      .get(),
    adminDb.collection(FIRESTORE_COLLECTIONS.providers).limit(500).get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
      .limit(500)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
      .limit(500)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.companySubscriptionWithdrawals)
      .limit(200)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.companySubscriptionLedgerEntries)
      .limit(1000)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.packages)
      .where("status", "==", "published")
      .limit(2000)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.addons)
      .where("status", "==", "published")
      .limit(2000)
      .get(),
  ]);

  const catalog = mapCatalog(
    catalogSnap.data() as Record<string, unknown> | undefined,
  );
  const wallet = mapWallet(
    walletSnap.exists ? (walletSnap.data() as Record<string, unknown>) : undefined,
  );

  const creditedPaymentIds = new Set<string>();
  for (const doc of ledgerSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    if (
      data.entryType === "subscription_payment_credited" &&
      typeof data.paymentId === "string"
    ) {
      creditedPaymentIds.add(data.paymentId);
    }
  }

  const providerMap = new Map<string, Record<string, unknown>>();
  for (const doc of providersSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    if (data.isDeleted === true) continue;
    providerMap.set(doc.id, data);
  }

  const entitlementMap = new Map<string, ProviderSubscriptionEntitlement>();
  for (const doc of entitlementsSnap.docs) {
    entitlementMap.set(
      doc.id,
      mapEntitlement(doc.id, doc.data() as Record<string, unknown>),
    );
  }

  const packageCounts = new Map<string, number>();
  for (const doc of packagesSnap.docs) {
    const providerId = readNonEmptyString(doc.data().providerId);
    if (providerId) {
      packageCounts.set(providerId, (packageCounts.get(providerId) ?? 0) + 1);
    }
  }

  const addonCounts = new Map<string, number>();
  for (const doc of addonsSnap.docs) {
    const providerId = readNonEmptyString(doc.data().providerId);
    if (providerId) {
      addonCounts.set(providerId, (addonCounts.get(providerId) ?? 0) + 1);
    }
  }

  const paidStatsByProvider = new Map<
    string,
    {count: number; totalInCentavos: number; lastPaymentId: string | null}
  >();

  const payments: AdminSubscriptionPaymentRow[] = paymentsSnap.docs
    .map((doc) => {
      const data = doc.data() as Record<string, unknown>;
      const paymentId = readNonEmptyString(data.paymentId) ?? doc.id;
      const providerId = readNonEmptyString(data.providerId) ?? "unknown";
      const providerRecord = providerMap.get(providerId);
      const providerName =
        readNonEmptyString(data.providerBusinessName) ??
        readNonEmptyString(providerRecord?.businessName) ??
        readNonEmptyString(providerRecord?.displayName) ??
        `Provider ${providerId.slice(0, 8)}`;
      const amountInCentavos = readNonNegativeInt(data.amountInCentavos, 0);
      const createdAt = toIso(data.createdAt);
      const status = resolveEffectiveSubscriptionPaymentStatus({
        status: normalizePaymentStatus(data.status),
        createdAt,
        nowMs,
      });
      const creditedToWallet = creditedPaymentIds.has(paymentId);

      if (status === "paid" && providerId !== "unknown") {
        const current = paidStatsByProvider.get(providerId) ?? {
          count: 0,
          totalInCentavos: 0,
          lastPaymentId: null,
        };
        current.count += 1;
        current.totalInCentavos += amountInCentavos;
        current.lastPaymentId = paymentId;
        paidStatsByProvider.set(providerId, current);
      }

      const tier: ProviderSubscriptionTier =
        data.tier === "basic" ? "basic" : "premium";
      const rawPlanId = readNonEmptyString(data.planId);
      const paymentPlanId =
        rawPlanId && SUBSCRIPTION_PLAN_ID_PATTERN.test(rawPlanId)
          ? rawPlanId
          : tier === "basic"
            ? DEFAULT_BASIC_PLAN_ID
            : DEFAULT_PREMIUM_PLAN_ID;
      const paymentPlan = findSubscriptionPlanById(catalog, paymentPlanId);
      const paymentPlanName =
        readNonEmptyString(data.planName) ??
        paymentPlan?.name ??
        (tier === "basic" ? "Basic" : "Premium");
      const paidAt = toIso(data.paidAt) ?? toIso(data.completedAt);
      const {periodStartAt, periodEndAt} = resolvePaymentPeriodWindow({
        storedStartAt: toIso(data.periodStartAt),
        storedEndAt: toIso(data.periodEndAt),
        status,
        paymentId,
        paidAt,
        createdAt,
        entitlement: entitlementMap.get(providerId),
        billingPeriodDays: catalog.billingPeriodDays,
      });

      return {
        paymentId,
        providerId,
        providerName,
        tier,
        planId: paymentPlanId,
        planName: paymentPlanName,
        usingIntro: data.usingIntro === true,
        amountInCentavos,
        formattedAmount: formatPhp(amountInCentavos),
        status,
        gatewayMode: readNonEmptyString(data.gatewayMode) ?? "sandbox_mock",
        paymentMethod: readNonEmptyString(data.paymentMethod),
        periodStartAt,
        periodEndAt,
        paidAt,
        createdAt,
        creditedToWallet,
      };
    })
    .sort((left, right) => {
      const leftMs = Date.parse(left.paidAt ?? left.createdAt ?? "") || 0;
      const rightMs = Date.parse(right.paidAt ?? right.createdAt ?? "") || 0;
      return rightMs - leftMs;
    });

  const allProviderIds = new Set<string>([
    ...providerMap.keys(),
    ...entitlementMap.keys(),
  ]);

  const subscribers: AdminSubscriberRow[] = [];
  for (const providerId of allProviderIds) {
    const providerData = providerMap.get(providerId) ?? {};
    const entitlement =
      entitlementMap.get(providerId) ??
      defaultProviderSubscriptionEntitlement(providerId);
    const paidStats = paidStatsByProvider.get(providerId) ?? {
      count: 0,
      totalInCentavos: 0,
      lastPaymentId: null,
    };

    subscribers.push(
      buildSubscriberRow({
        providerId,
        providerData,
        entitlement,
        catalog,
        publishedPackageCount: packageCounts.get(providerId) ?? 0,
        publishedAddonCount: addonCounts.get(providerId) ?? 0,
        paidStats,
        nowMs,
      }),
    );
  }

  const rankSubscriber = (row: AdminSubscriberRow): number => {
    if (row.effectiveTier === "premium" && row.effectiveStatus === "active") {
      return 0;
    }
    if (row.effectiveTier === "premium" && row.effectiveStatus === "grace") {
      return 1;
    }
    if (row.effectiveStatus === "lapsed") {
      return 2;
    }
    return 3;
  };

  subscribers.sort((left, right) => {
    const rankDiff = rankSubscriber(left) - rankSubscriber(right);
    if (rankDiff !== 0) return rankDiff;
    return left.providerName.localeCompare(right.providerName);
  });

  const withdrawals: AdminSubscriptionWithdrawalRow[] = withdrawalsSnap.docs
    .map((doc) =>
      mapWithdrawalRow(doc.id, doc.data() as Record<string, unknown>),
    )
    .sort((left, right) => {
      const leftMs = Date.parse(left.completedAt ?? "") || 0;
      const rightMs = Date.parse(right.completedAt ?? "") || 0;
      return rightMs - leftMs;
    });

  let activePremiumCount = 0;
  let graceCount = 0;
  let lapsedCount = 0;
  let basicCount = 0;

  const tierSet = new Set<ProviderSubscriptionTier>();
  const statusSet = new Set<ProviderSubscriptionStatus>();

  for (const row of subscribers) {
    tierSet.add(row.effectiveTier);
    statusSet.add(row.effectiveStatus);
    if (row.effectiveTier === "premium" && row.effectiveStatus === "active") {
      activePremiumCount += 1;
    } else if (row.effectiveTier === "premium" && row.effectiveStatus === "grace") {
      graceCount += 1;
    } else if (row.effectiveStatus === "lapsed") {
      lapsedCount += 1;
    } else {
      basicCount += 1;
    }
  }

  let paidPaymentCount = 0;
  let uncreditedPaidCount = 0;
  const paymentStatusSet = new Set<ProviderSubscriptionPaymentStatus>();
  for (const payment of payments) {
    paymentStatusSet.add(payment.status);
    if (payment.status === "paid") {
      paidPaymentCount += 1;
      if (!payment.creditedToWallet) {
        uncreditedPaidCount += 1;
      }
    }
  }

  const tierOrder: ProviderSubscriptionTier[] = ["premium", "basic"];
  const statusOrder: ProviderSubscriptionStatus[] = [
    "active",
    "grace",
    "lapsed",
  ];
  const paymentStatusOrder: ProviderSubscriptionPaymentStatus[] = [
    "paid",
    "pending",
    "failed",
    "expired",
  ];

  return {
    catalog: summarizeCatalog(catalog),
    wallet,
    stats: {
      totalProviders: subscribers.length,
      activePremiumCount,
      graceCount,
      lapsedCount,
      basicCount,
      paidPaymentCount,
      uncreditedPaidCount,
    },
    subscribers,
    payments,
    withdrawals,
    availableSubscriberTiers: tierOrder.filter((tier) => tierSet.has(tier)),
    availableSubscriberStatuses: statusOrder.filter((status) =>
      statusSet.has(status),
    ),
    availablePaymentStatuses: paymentStatusOrder.filter((status) =>
      paymentStatusSet.has(status),
    ),
  };
}

export async function getAdminSubscriberDetails(
  providerIdInput: string,
): Promise<AdminSubscriberDetails> {
  await requireAdmin();
  const providerId = requireValidProviderId(providerIdInput);
  const nowMs = Date.now();

  const [
    catalogSnap,
    providerSnap,
    entitlementSnap,
    paymentsSnap,
    packagesSnap,
    addonsSnap,
    ledgerSnap,
  ] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.appSettings)
      .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID)
      .get(),
    adminDb.collection(FIRESTORE_COLLECTIONS.providers).doc(providerId).get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
      .doc(providerId)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
      .where("providerId", "==", providerId)
      .limit(200)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.packages)
      .where("providerId", "==", providerId)
      .where("status", "==", "published")
      .limit(500)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.addons)
      .where("providerId", "==", providerId)
      .where("status", "==", "published")
      .limit(500)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.companySubscriptionLedgerEntries)
      .where("providerId", "==", providerId)
      .limit(200)
      .get(),
  ]);

  if (!providerSnap.exists && !entitlementSnap.exists) {
    throw new Error("Provider subscription record was not found.");
  }

  const catalog = mapCatalog(
    catalogSnap.data() as Record<string, unknown> | undefined,
  );
  const providerData = (providerSnap.data() ?? {}) as Record<string, unknown>;
  const entitlement = mapEntitlement(
    providerId,
    entitlementSnap.data() as Record<string, unknown> | undefined,
  );

  const creditedIds = new Set<string>();
  for (const doc of ledgerSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    if (
      data.entryType === "subscription_payment_credited" &&
      typeof data.paymentId === "string"
    ) {
      creditedIds.add(data.paymentId);
    }
  }

  let paidCount = 0;
  let paidTotal = 0;
  let lastPaymentId: string | null = null;
  const fallbackName =
    readNonEmptyString(providerData.businessName) ??
    readNonEmptyString(providerData.displayName) ??
    `Provider ${providerId.slice(0, 8)}`;

  const payments: AdminSubscriptionPaymentRow[] = paymentsSnap.docs
    .map((doc) => {
      const data = doc.data() as Record<string, unknown>;
      const paymentId = readNonEmptyString(data.paymentId) ?? doc.id;
      const amountInCentavos = readNonNegativeInt(data.amountInCentavos, 0);
      const createdAt = toIso(data.createdAt);
      const status = resolveEffectiveSubscriptionPaymentStatus({
        status: normalizePaymentStatus(data.status),
        createdAt,
        nowMs,
      });
      if (status === "paid") {
        paidCount += 1;
        paidTotal += amountInCentavos;
        lastPaymentId = paymentId;
      }

      const tier: ProviderSubscriptionTier =
        data.tier === "basic" ? "basic" : "premium";
      const rawPlanId = readNonEmptyString(data.planId);
      const paymentPlanId =
        rawPlanId && SUBSCRIPTION_PLAN_ID_PATTERN.test(rawPlanId)
          ? rawPlanId
          : tier === "basic"
            ? DEFAULT_BASIC_PLAN_ID
            : DEFAULT_PREMIUM_PLAN_ID;
      const paymentPlan = findSubscriptionPlanById(catalog, paymentPlanId);
      const paymentPlanName =
        readNonEmptyString(data.planName) ??
        paymentPlan?.name ??
        (tier === "basic" ? "Basic" : "Premium");
      const paidAt = toIso(data.paidAt) ?? toIso(data.completedAt);
      const {periodStartAt, periodEndAt} = resolvePaymentPeriodWindow({
        storedStartAt: toIso(data.periodStartAt),
        storedEndAt: toIso(data.periodEndAt),
        status,
        paymentId,
        paidAt,
        createdAt,
        entitlement,
        billingPeriodDays: catalog.billingPeriodDays,
      });

      return {
        paymentId,
        providerId,
        providerName:
          readNonEmptyString(data.providerBusinessName) ?? fallbackName,
        tier,
        planId: paymentPlanId,
        planName: paymentPlanName,
        usingIntro: data.usingIntro === true,
        amountInCentavos,
        formattedAmount: formatPhp(amountInCentavos),
        status,
        gatewayMode: readNonEmptyString(data.gatewayMode) ?? "sandbox_mock",
        paymentMethod: readNonEmptyString(data.paymentMethod),
        periodStartAt,
        periodEndAt,
        paidAt,
        createdAt,
        creditedToWallet: creditedIds.has(paymentId),
      };
    })
    .sort((left, right) => {
      const leftMs = Date.parse(left.paidAt ?? left.createdAt ?? "") || 0;
      const rightMs = Date.parse(right.paidAt ?? right.createdAt ?? "") || 0;
      return rightMs - leftMs;
    });

  const subscriber = buildSubscriberRow({
    providerId,
    providerData,
    entitlement,
    catalog,
    publishedPackageCount: packagesSnap.size,
    publishedAddonCount: addonsSnap.size,
    paidStats: {
      count: paidCount,
      totalInCentavos: paidTotal,
      lastPaymentId,
    },
    nowMs,
  });

  return {
    subscriber,
    catalog: summarizeCatalog(catalog),
    payments,
  };
}

export async function grantComplimentaryPremiumDays(
  input: GrantComplimentaryPremiumInput,
): Promise<AdminSubscriptionOverrideResult> {
  const admin = await requireAdmin();
  const providerId = requireValidProviderId(input.providerId);
  const reason = requireValidReason(input.reason);
  const days = input.days;

  if (
    typeof days !== "number" ||
    !Number.isSafeInteger(days) ||
    days < MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS ||
    days > MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS
  ) {
    throw new Error(
      `Complimentary days must be a whole number between ${MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS} and ${MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS}.`,
    );
  }

  const catalogRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID);
  const providerRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providers)
    .doc(providerId);
  const entitlementRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
    .doc(providerId);

  return adminDb.runTransaction(async (transaction) => {
    const [catalogSnap, providerSnap, entitlementSnap] = await Promise.all([
      transaction.get(catalogRef),
      transaction.get(providerRef),
      transaction.get(entitlementRef),
    ]);

    if (!providerSnap.exists) {
      throw new Error("Provider account was not found.");
    }

    const catalog = mapCatalog(
      catalogSnap.data() as Record<string, unknown> | undefined,
    );
    const existing = mapEntitlement(
      providerId,
      entitlementSnap.data() as Record<string, unknown> | undefined,
    );
    const requestedPlanId = readNonEmptyString(input.planId);
    const targetPlan = requestedPlanId
      ? findSubscriptionPlanById(catalog, requestedPlanId)
      : resolveFeaturedPaidPlan(catalog);
    if (!targetPlan || targetPlan.kind !== "paid") {
      throw new Error("Choose a valid paid subscription plan to grant.");
    }
    if (targetPlan.status !== "active") {
      throw new Error("Archived subscription plans cannot be granted.");
    }

    const existingPlanId = resolveEntitlementPlanId(existing);
    const isSamePlan =
      existing.tier === "premium" && existingPlanId === targetPlan.planId;
    const now = new Date();
    const {periodStartAt, periodEndAt} = computeNextSubscriptionPeriod({
      now,
      currentPeriodEndAt: isSamePlan ? existing.currentPeriodEndAt : null,
      periodDays: days,
    });
    const timestamp = FieldValue.serverTimestamp();

    transaction.set(
      entitlementRef,
      {
        schemaVersion: 1,
        providerId,
        tier: "premium",
        planId: targetPlan.planId,
        planNameSnapshot: targetPlan.name,
        status: "active",
        currentPeriodStartAt: periodStartAt,
        currentPeriodEndAt: periodEndAt,
        priceInCentavos: existing.priceInCentavos ?? 0,
        introUsed: existing.introUsed,
        cancelAtPeriodEnd: false,
        canceledAt: null,
        cancelReason: null,
        catalogVersionAtPurchase:
          existing.catalogVersionAtPurchase ?? catalog.catalogVersion,
        lastAdminOverrideAction: "complimentary_grant",
        lastAdminOverrideReason: reason,
        lastAdminOverrideAt: timestamp,
        lastAdminOverrideBy: admin.uid,
        updatedAt: timestamp,
      },
      {merge: true},
    );

    transaction.set(
      providerRef,
      {
        isPremiumSubscriber: targetPlan.showVerifiedBadge,
        subscriptionDiscoveryBoost: targetPlan.discoveryBoostWeight,
        subscriptionTier: "premium",
        subscriptionPlanId: targetPlan.planId,
        subscriptionPlanName: targetPlan.name,
        subscriptionUpdatedAt: timestamp,
      },
      {merge: true},
    );

    transaction.create(
      adminDb.collection(FIRESTORE_COLLECTIONS.adminLogs).doc(),
      {
        actorId: admin.uid,
        actorRole: "admin",
        action: "provider_subscription_complimentary_granted",
        description: `Granted ${days} complimentary ${targetPlan.name} day${days === 1 ? "" : "s"} to provider ${providerId}.`,
        targetCollection: FIRESTORE_COLLECTIONS.providerSubscriptions,
        targetId: providerId,
        source: "web_admin",
        reason,
        planId: targetPlan.planId,
        planName: targetPlan.name,
        complimentaryDays: days,
        walletCashImpactInCentavos: 0,
        before: {
          tier: existing.tier,
          planId: existingPlanId,
          status: existing.status,
          currentPeriodEndAt: existing.currentPeriodEndAt,
        },
        after: {
          tier: "premium",
          planId: targetPlan.planId,
          planName: targetPlan.name,
          status: "active",
          currentPeriodStartAt: periodStartAt.toISOString(),
          currentPeriodEndAt: periodEndAt.toISOString(),
        },
        createdAt: timestamp,
      },
    );

    const providerDocData =
      providerSnap.data() as Record<string, unknown> | undefined;
    const ownerUid =
      readNonEmptyString(providerDocData?.ownerId) ??
      readNonEmptyString(providerDocData?.ownerUid);
    if (ownerUid) {
      transaction.create(
        adminDb.collection(FIRESTORE_COLLECTIONS.notifications).doc(),
        {
          userId: ownerUid,
          title: `Complimentary ${targetPlan.name} access granted`,
          message: `FEASTA support granted ${days} complimentary day${days === 1 ? "" : "s"} of ${targetPlan.name} access (valid through ${new Intl.DateTimeFormat("en-PH", {dateStyle: "medium", timeZone: "Asia/Manila"}).format(periodEndAt)}).`,
          type: "provider_subscription",
          relatedId: providerId,
          relatedCollection: FIRESTORE_COLLECTIONS.providerSubscriptions,
          metadata: {
            providerId,
            action: "complimentary_grant",
            planId: targetPlan.planId,
            planName: targetPlan.name,
            days,
            periodEndAt: periodEndAt.toISOString(),
          },
          isRead: false,
          readAt: null,
          deliveryStatus: "pending",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      );
    }

    return {
      providerId,
      action: "complimentary_grant",
      effectiveTier: "premium",
      effectiveStatus: "active",
      currentPeriodEndAt: periodEndAt.toISOString(),
      walletCashImpactInCentavos: 0,
    };
  });
}

export async function revokeProviderPremiumSubscription(
  input: RevokePremiumSubscriptionInput,
): Promise<AdminSubscriptionOverrideResult> {
  const admin = await requireAdmin();
  const providerId = requireValidProviderId(input.providerId);
  const reason = requireValidReason(input.reason);

  const catalogRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID);
  const providerRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providers)
    .doc(providerId);
  const entitlementRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
    .doc(providerId);

  return adminDb.runTransaction(async (transaction) => {
    const [catalogSnap, providerSnap, entitlementSnap] = await Promise.all([
      transaction.get(catalogRef),
      transaction.get(providerRef),
      transaction.get(entitlementRef),
    ]);

    if (!providerSnap.exists && !entitlementSnap.exists) {
      throw new Error("Provider subscription record was not found.");
    }

    const catalog = mapCatalog(
      catalogSnap.data() as Record<string, unknown> | undefined,
    );
    const existing = mapEntitlement(
      providerId,
      entitlementSnap.data() as Record<string, unknown> | undefined,
    );
    const effective = resolveEffectiveSubscriptionFeatures(catalog, existing);
    if (!effective.premiumFeaturesActive) {
      throw new Error("This provider does not currently have active Premium access.");
    }

    const timestamp = FieldValue.serverTimestamp();

    const basicPlan =
      findSubscriptionPlanById(catalog, DEFAULT_BASIC_PLAN_ID) ??
      buildDefaultBasicSubscriptionPlan(catalog.basic);

    transaction.set(
      entitlementRef,
      {
        schemaVersion: 1,
        providerId,
        tier: "basic",
        planId: DEFAULT_BASIC_PLAN_ID,
        planNameSnapshot: basicPlan.name,
        status: "lapsed",
        cancelAtPeriodEnd: false,
        canceledAt: timestamp,
        cancelReason: reason,
        lastAdminOverrideAction: "admin_revoke",
        lastAdminOverrideReason: reason,
        lastAdminOverrideAt: timestamp,
        lastAdminOverrideBy: admin.uid,
        updatedAt: timestamp,
      },
      {merge: true},
    );

    if (providerSnap.exists) {
      transaction.set(
        providerRef,
        {
          isPremiumSubscriber: false,
          subscriptionDiscoveryBoost: 0,
          subscriptionTier: "basic",
          subscriptionPlanId: DEFAULT_BASIC_PLAN_ID,
          subscriptionPlanName: basicPlan.name,
          subscriptionUpdatedAt: timestamp,
        },
        {merge: true},
      );
    }

    transaction.create(
      adminDb.collection(FIRESTORE_COLLECTIONS.adminLogs).doc(),
      {
        actorId: admin.uid,
        actorRole: "admin",
        action: "provider_subscription_revoked",
        description: `Revoked Premium subscription immediately for provider ${providerId}.`,
        targetCollection: FIRESTORE_COLLECTIONS.providerSubscriptions,
        targetId: providerId,
        source: "web_admin",
        reason,
        walletCashImpactInCentavos: 0,
        before: {
          tier: existing.tier,
          status: existing.status,
          currentPeriodEndAt: existing.currentPeriodEndAt,
        },
        after: {
          tier: "basic",
          status: "lapsed",
        },
        createdAt: timestamp,
      },
    );

    const providerDocData =
      providerSnap.data() as Record<string, unknown> | undefined;
    const ownerUid =
      readNonEmptyString(providerDocData?.ownerId) ??
      readNonEmptyString(providerDocData?.ownerUid);
    if (ownerUid) {
      transaction.create(
        adminDb.collection(FIRESTORE_COLLECTIONS.notifications).doc(),
        {
          userId: ownerUid,
          title: "Premium subscription revoked",
          message:
            "FEASTA administration revoked your Premium access and returned your account to Basic plan limits. Contact support if you have questions.",
          type: "provider_subscription",
          relatedId: providerId,
          relatedCollection: FIRESTORE_COLLECTIONS.providerSubscriptions,
          metadata: {
            providerId,
            action: "admin_revoke",
          },
          isRead: false,
          readAt: null,
          deliveryStatus: "pending",
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      );
    }

    return {
      providerId,
      action: "admin_revoke",
      effectiveTier: "basic",
      effectiveStatus: "lapsed",
      currentPeriodEndAt: existing.currentPeriodEndAt,
      walletCashImpactInCentavos: 0,
    };
  });
}

export async function reconcileUncreditedSubscriptionPayments(): Promise<AdminReconcileSubscriptionsResult> {
  const admin = await requireAdmin();

  const [paidSnap, ledgerSnap] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
      .where("status", "==", "paid")
      .limit(500)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.companySubscriptionLedgerEntries)
      .limit(1000)
      .get(),
  ]);

  const creditedIds = new Set<string>();
  for (const doc of ledgerSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    if (
      data.entryType === "subscription_payment_credited" &&
      typeof data.paymentId === "string"
    ) {
      creditedIds.add(data.paymentId);
    }
  }

  const walletRef = adminDb
    .collection(FIRESTORE_COLLECTIONS.companyFinance)
    .doc(COMPANY_SUBSCRIPTIONS_DOC_ID);

  let creditedCount = 0;
  let creditedAmountInCentavos = 0;

  for (const doc of paidSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    const paymentId = readNonEmptyString(data.paymentId) ?? doc.id;
    if (creditedIds.has(paymentId)) continue;

    const amountInCentavos = readNonNegativeInt(data.amountInCentavos, 0);
    if (amountInCentavos <= 0) continue;

    const providerId = readNonEmptyString(data.providerId);
    if (!providerId) continue;

    const creditLedgerId = companySubscriptionCreditLedgerId(paymentId);
    const creditLedgerRef = adminDb
      .collection(FIRESTORE_COLLECTIONS.companySubscriptionLedgerEntries)
      .doc(creditLedgerId);

    const applied = await adminDb.runTransaction(async (transaction) => {
      const [latestLedgerSnap, walletSnap] = await Promise.all([
        transaction.get(creditLedgerRef),
        transaction.get(walletRef),
      ]);
      if (latestLedgerSnap.exists) {
        return false;
      }

      const walletData = (walletSnap.exists ? walletSnap.data() : undefined) as
        | Record<string, unknown>
        | undefined;
      const available = readNonNegativeInt(
        walletData?.availableBalanceInCentavos,
        0,
      );
      const collected = readNonNegativeInt(
        walletData?.totalCollectedInCentavos,
        0,
      );
      const withdrawn = readNonNegativeInt(walletData?.withdrawnInCentavos, 0);
      const timestamp = FieldValue.serverTimestamp();

      const walletPayload = {
        schemaVersion: COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
        currency: "PHP",
        availableBalanceInCentavos: available + amountInCentavos,
        totalCollectedInCentavos: collected + amountInCentavos,
        withdrawnInCentavos: withdrawn,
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
        gatewayMode: readNonEmptyString(data.gatewayMode) ?? "sandbox_mock",
        reconciledByAdminUid: admin.uid,
        createdAt: timestamp,
      });

      return true;
    });

    if (applied) {
      creditedCount += 1;
      creditedAmountInCentavos += amountInCentavos;
    }
  }

  if (creditedCount > 0) {
    await adminDb.collection(FIRESTORE_COLLECTIONS.adminLogs).add({
      actorId: admin.uid,
      actorRole: "admin",
      action: "company_subscription_payments_reconciled",
      description: `Credited ${creditedCount} previously paid subscription checkout${creditedCount === 1 ? "" : "s"} into companyFinance/subscriptions.`,
      targetCollection: FIRESTORE_COLLECTIONS.companyFinance,
      targetId: COMPANY_SUBSCRIPTIONS_DOC_ID,
      source: "web_admin",
      creditedCount,
      creditedAmountInCentavos,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  return {
    creditedCount,
    creditedAmountInCentavos,
    formattedCreditedAmount: formatPhp(creditedAmountInCentavos),
  };
}
