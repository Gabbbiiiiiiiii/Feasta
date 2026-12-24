/**
 * Provider subscription catalog and entitlement primitives.
 *
 * Money uses integer centavos. Catalog is Admin-maintained;
 * entitlements are server-written only.
 */

export const PROVIDER_SUBSCRIPTION_TIERS = [
  "basic",
  "premium",
] as const;

export type ProviderSubscriptionTier =
  (typeof PROVIDER_SUBSCRIPTION_TIERS)[number];

export const PROVIDER_SUBSCRIPTION_PLAN_STATUSES = [
  "active",
  "archived",
] as const;

export type ProviderSubscriptionPlanStatus =
  (typeof PROVIDER_SUBSCRIPTION_PLAN_STATUSES)[number];

export const PROVIDER_SUBSCRIPTION_PLAN_KINDS = [
  "free_base",
  "paid",
] as const;

export type ProviderSubscriptionPlanKind =
  (typeof PROVIDER_SUBSCRIPTION_PLAN_KINDS)[number];

export const DEFAULT_BASIC_PLAN_ID = "basic" as const;
export const DEFAULT_PREMIUM_PLAN_ID = "premium" as const;
export const MAX_PROVIDER_SUBSCRIPTION_PLANS = 12;
export const MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS = 6;
export const MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS = 4;
export const SUBSCRIPTION_PLAN_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,39}$/u;

export const PROVIDER_SUBSCRIPTION_STATUSES = [
  "active",
  "grace",
  "lapsed",
] as const;

export type ProviderSubscriptionStatus =
  (typeof PROVIDER_SUBSCRIPTION_STATUSES)[number];

export const PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS = [
  "basic",
  "detailed",
] as const;

export type ProviderSubscriptionAnalyticsLevel =
  (typeof PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS)[number];

export const PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES = [
  "pending",
  "paid",
  "failed",
  "expired",
] as const;

export type ProviderSubscriptionPaymentStatus =
  (typeof PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES)[number];

export const PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS = [
  "complimentary_grant",
  "admin_revoke",
] as const;

export type ProviderSubscriptionAdminOverrideAction =
  (typeof PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS)[number];

export const PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID =
  "providerSubscriptions" as const;

export const COMPANY_SUBSCRIPTIONS_DOC_ID = "subscriptions" as const;
export const COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION = 1 as const;
export const COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION = 1 as const;

export const MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 1;
export const MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 365;
export const MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = 1;
export const MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = 365;

/** Abandoned pending subscription checkouts expire after 60 minutes. */
export const PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS = 60 * 60 * 1000;

export function isPendingSubscriptionCheckoutExpired(input: {
  createdAt: Date | string | null | undefined;
  nowMs?: number;
  ttlMs?: number;
}): boolean {
  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS;
  if (!Number.isFinite(nowMs) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return false;
  }
  let createdMs = Number.NaN;
  if (input.createdAt instanceof Date) {
    createdMs = input.createdAt.getTime();
  } else if (typeof input.createdAt === "string") {
    createdMs = Date.parse(input.createdAt);
  }
  if (!Number.isFinite(createdMs)) {
    return false;
  }
  return nowMs - createdMs >= ttlMs;
}

export function resolveEffectiveSubscriptionPaymentStatus(input: {
  status: ProviderSubscriptionPaymentStatus;
  createdAt: Date | string | null | undefined;
  nowMs?: number;
  ttlMs?: number;
}): ProviderSubscriptionPaymentStatus {
  if (
    input.status === "pending" &&
    isPendingSubscriptionCheckoutExpired({
      createdAt: input.createdAt,
      nowMs: input.nowMs,
      ttlMs: input.ttlMs,
    })
  ) {
    return "expired";
  }
  return input.status;
}

export type CompanySubscriptionWalletSnapshot = {
  schemaVersion: 1;
  currency: "PHP";
  availableBalanceInCentavos: number;
  totalCollectedInCentavos: number;
  withdrawnInCentavos: number;
};

export const DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES = 5;
export const DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES = 5;
export const DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES = 8;
export const DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES = 30;
export const DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT = 0;
export const DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT = 100;
export const DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS = 7;

/** ₱0 */
export const DEFAULT_BASIC_PRICE_IN_CENTAVOS = 0;

/** ₱999 / month */
export const DEFAULT_PREMIUM_PRICE_IN_CENTAVOS = 99_900;

/** ₱499 first-month intro */
export const DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS = 49_900;

export const PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 30;

export type ProviderSubscriptionPlanDefinition = {
  tier: ProviderSubscriptionTier;
  priceInCentavos: number;
  introPriceInCentavos: number | null;
  maxPublishedPackages: number | null;
  maxPublishedAddonServices: number | null;
  maxPackageGalleryImages: number;
  discoveryBoostWeight: number;
  analyticsLevel: ProviderSubscriptionAnalyticsLevel;
};

export type ProviderSubscriptionPlan = {
  planId: string;
  name: string;
  tagline: string;
  description: string | null;
  kind: ProviderSubscriptionPlanKind;
  status: ProviderSubscriptionPlanStatus;
  displayOrder: number;
  isFeatured: boolean;
  priceInCentavos: number;
  introPriceInCentavos: number | null;
  maxPublishedPackages: number | null;
  maxPublishedAddonServices: number | null;
  maxPackageGalleryImages: number;
  discoveryBoostWeight: number;
  analyticsLevel: ProviderSubscriptionAnalyticsLevel;
  showVerifiedBadge: boolean;
  badgeLabel: string | null;
  customHighlights: string[];
};

export type ProviderSubscriptionCatalog = {
  schemaVersion: 1 | 2;
  isPublic: true;
  currencyCode: "PHP";
  billingPeriodDays: number;
  gracePeriodDays: number;
  catalogVersion: number;
  catalogEffectiveAt: string | null;
  basic: ProviderSubscriptionPlanDefinition;
  premium: ProviderSubscriptionPlanDefinition;
  plans?: ProviderSubscriptionPlan[];
  updatedAt: string | null;
  updatedBy: string | null;
};

export type ProviderSubscriptionEntitlement = {
  schemaVersion: 1;
  providerId: string;
  tier: ProviderSubscriptionTier;
  planId?: string | null;
  planNameSnapshot?: string | null;
  status: ProviderSubscriptionStatus;
  currentPeriodStartAt: string | null;
  currentPeriodEndAt: string | null;
  priceInCentavos: number | null;
  introUsed: boolean;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: string | null;
  catalogVersionAtPurchase: number | null;
  lastPaymentId?: string | null;
  paymentCount?: number;
  totalPaidInCentavos?: number;
  lastAdminOverrideAction?: ProviderSubscriptionAdminOverrideAction | null;
  lastAdminOverrideReason?: string | null;
  lastAdminOverrideAt?: string | null;
  lastAdminOverrideBy?: string | null;
  updatedAt: string | null;
};

export type ResolvedProviderSubscriptionFeatures = {
  effectiveTier: ProviderSubscriptionTier;
  effectivePlanId: string;
  effectivePlanName: string;
  effectiveStatus: ProviderSubscriptionStatus;
  premiumFeaturesActive: boolean;
  showPremiumBadge: boolean;
  badgeLabel: string | null;
  maxPublishedPackages: number | null;
  maxPublishedAddonServices: number | null;
  maxPackageGalleryImages: number;
  discoveryBoostWeight: number;
  analyticsLevel: ProviderSubscriptionAnalyticsLevel;
};

function planDefaults(
  tier: ProviderSubscriptionTier,
): ProviderSubscriptionPlanDefinition {
  if (tier === "premium") {
    return {
      tier: "premium",
      priceInCentavos: DEFAULT_PREMIUM_PRICE_IN_CENTAVOS,
      introPriceInCentavos: DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS,
      maxPublishedPackages: null,
      maxPublishedAddonServices: null,
      maxPackageGalleryImages: DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES,
      discoveryBoostWeight: DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT,
      analyticsLevel: "detailed",
    };
  }
  return {
    tier: "basic",
    priceInCentavos: DEFAULT_BASIC_PRICE_IN_CENTAVOS,
    introPriceInCentavos: null,
    maxPublishedPackages: DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES,
    maxPublishedAddonServices: DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES,
    maxPackageGalleryImages: DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES,
    discoveryBoostWeight: DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT,
    analyticsLevel: "basic",
  };
}

export function buildDefaultBasicSubscriptionPlan(
  legacy?: Partial<ProviderSubscriptionPlanDefinition>,
): ProviderSubscriptionPlan {
  const base = planDefaults("basic");
  return {
    planId: DEFAULT_BASIC_PLAN_ID,
    name: "Basic",
    tagline: "Essential storefront",
    description: "Everything you need to start accepting bookings.",
    kind: "free_base",
    status: "active",
    displayOrder: 0,
    isFeatured: false,
    priceInCentavos: legacy?.priceInCentavos ?? base.priceInCentavos,
    introPriceInCentavos: null,
    maxPublishedPackages:
      legacy?.maxPublishedPackages !== undefined
        ? legacy.maxPublishedPackages
        : base.maxPublishedPackages,
    maxPublishedAddonServices:
      legacy?.maxPublishedAddonServices !== undefined
        ? legacy.maxPublishedAddonServices
        : base.maxPublishedAddonServices,
    maxPackageGalleryImages:
      legacy?.maxPackageGalleryImages ?? base.maxPackageGalleryImages,
    discoveryBoostWeight: 0,
    analyticsLevel: "basic",
    showVerifiedBadge: false,
    badgeLabel: null,
    customHighlights: [],
  };
}

export function buildDefaultPremiumSubscriptionPlan(
  legacy?: Partial<ProviderSubscriptionPlanDefinition>,
): ProviderSubscriptionPlan {
  const base = planDefaults("premium");
  return {
    planId: DEFAULT_PREMIUM_PLAN_ID,
    name: "Premium",
    tagline: "Grow your storefront",
    description:
      "Higher package capacity, larger galleries, priority discovery, and detailed analytics.",
    kind: "paid",
    status: "active",
    displayOrder: 1,
    isFeatured: true,
    priceInCentavos: legacy?.priceInCentavos ?? base.priceInCentavos,
    introPriceInCentavos:
      legacy?.introPriceInCentavos !== undefined
        ? legacy.introPriceInCentavos
        : base.introPriceInCentavos,
    maxPublishedPackages:
      legacy?.maxPublishedPackages !== undefined
        ? legacy.maxPublishedPackages
        : base.maxPublishedPackages,
    maxPublishedAddonServices:
      legacy?.maxPublishedAddonServices !== undefined
        ? legacy.maxPublishedAddonServices
        : base.maxPublishedAddonServices,
    maxPackageGalleryImages:
      legacy?.maxPackageGalleryImages ?? base.maxPackageGalleryImages,
    discoveryBoostWeight:
      legacy?.discoveryBoostWeight ?? base.discoveryBoostWeight,
    analyticsLevel: legacy?.analyticsLevel ?? base.analyticsLevel,
    showVerifiedBadge: true,
    badgeLabel: "Premium",
    customHighlights: [],
  };
}

export function slugifySubscriptionPlanId(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 40);
  return slug;
}

export function sortSubscriptionPlans(
  plans: readonly ProviderSubscriptionPlan[],
): ProviderSubscriptionPlan[] {
  return [...plans].sort((left, right) => {
    if (left.kind !== right.kind) {
      return left.kind === "free_base" ? -1 : 1;
    }
    if (left.displayOrder !== right.displayOrder) {
      return left.displayOrder - right.displayOrder;
    }
    return left.name.localeCompare(right.name);
  });
}

export function getCatalogPlans(
  catalog: ProviderSubscriptionCatalog,
): ProviderSubscriptionPlan[] {
  if (
    catalog.schemaVersion === 2 &&
    Array.isArray(catalog.plans) &&
    catalog.plans.length > 0
  ) {
    return sortSubscriptionPlans(catalog.plans);
  }
  return [
    buildDefaultBasicSubscriptionPlan(catalog.basic),
    buildDefaultPremiumSubscriptionPlan(catalog.premium),
  ];
}

export function getActivePaidSubscriptionPlans(
  catalog: ProviderSubscriptionCatalog,
): ProviderSubscriptionPlan[] {
  return getCatalogPlans(catalog).filter(
    (plan) => plan.kind === "paid" && plan.status === "active",
  );
}

export function findSubscriptionPlanById(
  catalog: ProviderSubscriptionCatalog,
  planId: string | null | undefined,
): ProviderSubscriptionPlan | null {
  if (typeof planId !== "string" || planId.trim().length === 0) return null;
  const normalized = planId.trim();
  return (
    getCatalogPlans(catalog).find((plan) => plan.planId === normalized) ?? null
  );
}

export function resolveFeaturedPaidPlan(
  catalog: ProviderSubscriptionCatalog,
): ProviderSubscriptionPlan | null {
  const activePaid = getActivePaidSubscriptionPlans(catalog);
  if (activePaid.length === 0) return null;
  return (
    activePaid.find((plan) => plan.isFeatured) ??
    activePaid.find((plan) => plan.planId === DEFAULT_PREMIUM_PLAN_ID) ??
    activePaid[0] ??
    null
  );
}

export function buildMirroredLegacyPlans(
  plans: readonly ProviderSubscriptionPlan[],
): {
  basic: ProviderSubscriptionPlanDefinition;
  premium: ProviderSubscriptionPlanDefinition;
} {
  const ordered = sortSubscriptionPlans(plans);
  const basicPlan =
    ordered.find((plan) => plan.kind === "free_base") ??
    buildDefaultBasicSubscriptionPlan();
  const paidCandidates = ordered.filter((plan) => plan.kind === "paid");
  const activePaid = paidCandidates.filter((plan) => plan.status === "active");
  const primaryPaid =
    activePaid.find((plan) => plan.isFeatured) ??
    activePaid.find((plan) => plan.planId === DEFAULT_PREMIUM_PLAN_ID) ??
    activePaid[0] ??
    paidCandidates.find((plan) => plan.planId === DEFAULT_PREMIUM_PLAN_ID) ??
    paidCandidates[0] ??
    buildDefaultPremiumSubscriptionPlan();

  return {
    basic: {
      tier: "basic",
      priceInCentavos: basicPlan.priceInCentavos,
      introPriceInCentavos: null,
      maxPublishedPackages: basicPlan.maxPublishedPackages,
      maxPublishedAddonServices: basicPlan.maxPublishedAddonServices,
      maxPackageGalleryImages: basicPlan.maxPackageGalleryImages,
      discoveryBoostWeight: 0,
      analyticsLevel: "basic",
    },
    premium: {
      tier: "premium",
      priceInCentavos: primaryPaid.priceInCentavos,
      introPriceInCentavos: primaryPaid.introPriceInCentavos ?? 0,
      maxPublishedPackages: primaryPaid.maxPublishedPackages,
      maxPublishedAddonServices: primaryPaid.maxPublishedAddonServices,
      maxPackageGalleryImages: primaryPaid.maxPackageGalleryImages,
      discoveryBoostWeight: primaryPaid.discoveryBoostWeight,
      analyticsLevel: primaryPaid.analyticsLevel,
    },
  };
}

function readCatalogNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function readCatalogPositiveIntOrNull(
  value: unknown,
  fallback: number | null,
): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  return fallback;
}

function readCatalogIso(value: unknown): string | null {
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
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function mapNormalizedPlan(
  raw: unknown,
  index: number,
): ProviderSubscriptionPlan | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  const rawId = typeof data.planId === "string" ? data.planId.trim() : "";
  if (!SUBSCRIPTION_PLAN_ID_PATTERN.test(rawId)) return null;

  const isFreeBase =
    data.kind === "free_base" || rawId === DEFAULT_BASIC_PLAN_ID;
  const fallback = isFreeBase
    ? buildDefaultBasicSubscriptionPlan()
    : buildDefaultPremiumSubscriptionPlan();
  const name =
    typeof data.name === "string" && data.name.trim().length > 0
      ? data.name.trim().slice(0, 40)
      : isFreeBase
        ? "Basic"
        : rawId;
  const tagline =
    typeof data.tagline === "string" && data.tagline.trim().length > 0
      ? data.tagline.trim().slice(0, 80)
      : fallback.tagline;
  const description =
    typeof data.description === "string" && data.description.trim().length > 0
      ? data.description.trim().slice(0, 180)
      : null;
  const status: ProviderSubscriptionPlanStatus =
    !isFreeBase && data.status === "archived" ? "archived" : "active";
  const priceInCentavos = readCatalogNonNegativeInt(
    data.priceInCentavos,
    fallback.priceInCentavos,
  );
  const introPriceInCentavos = isFreeBase
    ? null
    : data.introPriceInCentavos === null ||
        data.introPriceInCentavos === undefined
      ? null
      : readCatalogNonNegativeInt(data.introPriceInCentavos, 0);
  const customHighlights = Array.isArray(data.customHighlights)
    ? data.customHighlights
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().slice(0, 80))
      .filter((item) => item.length > 0)
      .slice(0, MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS)
    : [];

  return {
    planId: isFreeBase ? DEFAULT_BASIC_PLAN_ID : rawId,
    name,
    tagline,
    description,
    kind: isFreeBase ? "free_base" : "paid",
    status,
    displayOrder: isFreeBase
      ? 0
      : readCatalogNonNegativeInt(data.displayOrder, index + 1),
    isFeatured: !isFreeBase && status === "active" && data.isFeatured === true,
    priceInCentavos,
    introPriceInCentavos,
    maxPublishedPackages: isFreeBase
      ? (readCatalogPositiveIntOrNull(
        data.maxPublishedPackages,
        DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES,
      ) ?? DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES)
      : readCatalogPositiveIntOrNull(data.maxPublishedPackages, null),
    maxPublishedAddonServices: isFreeBase
      ? (readCatalogPositiveIntOrNull(
        data.maxPublishedAddonServices,
        DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES,
      ) ?? DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES)
      : readCatalogPositiveIntOrNull(data.maxPublishedAddonServices, null),
    maxPackageGalleryImages:
      readCatalogPositiveIntOrNull(
        data.maxPackageGalleryImages,
        fallback.maxPackageGalleryImages,
      ) ?? fallback.maxPackageGalleryImages,
    discoveryBoostWeight: isFreeBase
      ? 0
      : readCatalogNonNegativeInt(
        data.discoveryBoostWeight,
        fallback.discoveryBoostWeight,
      ),
    analyticsLevel: isFreeBase
      ? "basic"
      : data.analyticsLevel === "detailed"
        ? "detailed"
        : "basic",
    showVerifiedBadge: !isFreeBase && data.showVerifiedBadge !== false,
    badgeLabel:
      !isFreeBase &&
      typeof data.badgeLabel === "string" &&
      data.badgeLabel.trim().length > 0
        ? data.badgeLabel.trim().slice(0, 32)
        : !isFreeBase
          ? name
          : null,
    customHighlights,
  };
}

export function normalizeProviderSubscriptionCatalog(
  data: Record<string, unknown> | undefined | null,
): ProviderSubscriptionCatalog {
  const defaults = defaultProviderSubscriptionCatalog();
  if (!data) {
    return {
      ...defaults,
      schemaVersion: 2,
      plans: [
        buildDefaultBasicSubscriptionPlan(defaults.basic),
        buildDefaultPremiumSubscriptionPlan(defaults.premium),
      ],
    };
  }

  const billingPeriodDays =
    typeof data.billingPeriodDays === "number" &&
    Number.isSafeInteger(data.billingPeriodDays) &&
    data.billingPeriodDays > 0
      ? data.billingPeriodDays
      : defaults.billingPeriodDays;
  const gracePeriodDays = readCatalogNonNegativeInt(
    data.gracePeriodDays,
    defaults.gracePeriodDays,
  );
  const catalogVersion =
    typeof data.catalogVersion === "number" &&
    Number.isSafeInteger(data.catalogVersion) &&
    data.catalogVersion > 0
      ? data.catalogVersion
      : 1;

  const rawBasic = (data.basic ?? {}) as Record<string, unknown>;
  const rawPremium = (data.premium ?? {}) as Record<string, unknown>;
  const legacyBasic: ProviderSubscriptionPlanDefinition = {
    tier: "basic",
    priceInCentavos: readCatalogNonNegativeInt(
      rawBasic.priceInCentavos,
      defaults.basic.priceInCentavos,
    ),
    introPriceInCentavos: null,
    maxPublishedPackages: readCatalogPositiveIntOrNull(
      rawBasic.maxPublishedPackages,
      defaults.basic.maxPublishedPackages,
    ),
    maxPublishedAddonServices: readCatalogPositiveIntOrNull(
      rawBasic.maxPublishedAddonServices,
      defaults.basic.maxPublishedAddonServices,
    ),
    maxPackageGalleryImages:
      readCatalogPositiveIntOrNull(
        rawBasic.maxPackageGalleryImages,
        defaults.basic.maxPackageGalleryImages,
      ) ?? defaults.basic.maxPackageGalleryImages,
    discoveryBoostWeight: 0,
    analyticsLevel: "basic",
  };
  const legacyPremium: ProviderSubscriptionPlanDefinition = {
    tier: "premium",
    priceInCentavos: readCatalogNonNegativeInt(
      rawPremium.priceInCentavos,
      defaults.premium.priceInCentavos,
    ),
    introPriceInCentavos: readCatalogNonNegativeInt(
      rawPremium.introPriceInCentavos,
      defaults.premium.introPriceInCentavos ?? 0,
    ),
    maxPublishedPackages: readCatalogPositiveIntOrNull(
      rawPremium.maxPublishedPackages,
      null,
    ),
    maxPublishedAddonServices: readCatalogPositiveIntOrNull(
      rawPremium.maxPublishedAddonServices,
      null,
    ),
    maxPackageGalleryImages:
      readCatalogPositiveIntOrNull(
        rawPremium.maxPackageGalleryImages,
        defaults.premium.maxPackageGalleryImages,
      ) ?? defaults.premium.maxPackageGalleryImages,
    discoveryBoostWeight: readCatalogNonNegativeInt(
      rawPremium.discoveryBoostWeight,
      defaults.premium.discoveryBoostWeight,
    ),
    analyticsLevel:
      rawPremium.analyticsLevel === "basic" ? "basic" : "detailed",
  };

  let plans: ProviderSubscriptionPlan[];
  if (Array.isArray(data.plans) && data.plans.length > 0) {
    const byId = new Map<string, ProviderSubscriptionPlan>();
    data.plans.forEach((entry, index) => {
      const mapped = mapNormalizedPlan(entry, index);
      if (mapped && !byId.has(mapped.planId)) {
        byId.set(mapped.planId, mapped);
      }
    });
    if (!byId.has(DEFAULT_BASIC_PLAN_ID)) {
      byId.set(
        DEFAULT_BASIC_PLAN_ID,
        buildDefaultBasicSubscriptionPlan(legacyBasic),
      );
    }
    plans = sortSubscriptionPlans([...byId.values()]);
  } else {
    plans = [
      buildDefaultBasicSubscriptionPlan(legacyBasic),
      buildDefaultPremiumSubscriptionPlan(legacyPremium),
    ];
  }

  const mirrored = buildMirroredLegacyPlans(plans);

  return {
    schemaVersion: 2,
    isPublic: true,
    currencyCode: "PHP",
    billingPeriodDays,
    gracePeriodDays,
    catalogVersion,
    catalogEffectiveAt: readCatalogIso(data.catalogEffectiveAt),
    basic: mirrored.basic,
    premium: mirrored.premium,
    plans,
    updatedAt: readCatalogIso(data.updatedAt),
    updatedBy:
      typeof data.updatedBy === "string" && data.updatedBy.trim().length > 0
        ? data.updatedBy.trim()
        : null,
  };
}

export function defaultProviderSubscriptionCatalog(): ProviderSubscriptionCatalog {
  return {
    schemaVersion: 1,
    isPublic: true,
    currencyCode: "PHP",
    billingPeriodDays: PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
    gracePeriodDays: DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS,
    catalogVersion: 1,
    catalogEffectiveAt: null,
    basic: planDefaults("basic"),
    premium: planDefaults("premium"),
    updatedAt: null,
    updatedBy: null,
  };
}

export function defaultProviderSubscriptionEntitlement(
  providerId: string,
): ProviderSubscriptionEntitlement {
  return {
    schemaVersion: 1,
    providerId,
    tier: "basic",
    planId: DEFAULT_BASIC_PLAN_ID,
    planNameSnapshot: "Basic",
    status: "active",
    currentPeriodStartAt: null,
    currentPeriodEndAt: null,
    priceInCentavos: 0,
    introUsed: false,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    catalogVersionAtPurchase: null,
    updatedAt: null,
  };
}

export function resolveEntitlementPlanId(
  entitlement: Pick<ProviderSubscriptionEntitlement, "tier" | "planId">,
): string {
  const raw =
    typeof entitlement.planId === "string" ? entitlement.planId.trim() : "";
  if (raw.length > 0 && SUBSCRIPTION_PLAN_ID_PATTERN.test(raw)) {
    if (entitlement.tier === "basic" && raw !== DEFAULT_BASIC_PLAN_ID) {
      return DEFAULT_BASIC_PLAN_ID;
    }
    return raw;
  }
  return entitlement.tier === "premium"
    ? DEFAULT_PREMIUM_PLAN_ID
    : DEFAULT_BASIC_PLAN_ID;
}

function isPaidEntitlement(
  entitlement: Pick<ProviderSubscriptionEntitlement, "tier" | "planId">,
): boolean {
  if (entitlement.tier === "premium") return true;
  const raw =
    typeof entitlement.planId === "string" ? entitlement.planId.trim() : "";
  return raw.length > 0 && raw !== DEFAULT_BASIC_PLAN_ID && entitlement.tier !== "basic";
}

export function parseProviderSubscriptionTier(
  value: unknown,
): ProviderSubscriptionTier | null {
  return (
    PROVIDER_SUBSCRIPTION_TIERS as readonly unknown[]
  ).includes(value)
    ? (value as ProviderSubscriptionTier)
    : null;
}

/**
 * Paid plan features apply while status is active within the paid period,
 * or while status/effective state is grace.
 */
export function isPremiumSubscriptionActive(
  entitlement: ProviderSubscriptionEntitlement,
  nowMs: number = Date.now(),
  gracePeriodDays: number = DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS,
): boolean {
  return resolveEffectiveSubscriptionFeatures(
    defaultProviderSubscriptionCatalogWithGrace(gracePeriodDays),
    entitlement,
    nowMs,
  ).premiumFeaturesActive;
}

function defaultProviderSubscriptionCatalogWithGrace(
  gracePeriodDays: number,
): ProviderSubscriptionCatalog {
  const catalog = defaultProviderSubscriptionCatalog();
  return {
    ...catalog,
    gracePeriodDays:
      Number.isSafeInteger(gracePeriodDays) && gracePeriodDays >= 0
        ? gracePeriodDays
        : catalog.gracePeriodDays,
  };
}

export function resolveEffectiveSubscriptionStatus(
  catalog: ProviderSubscriptionCatalog,
  entitlement: ProviderSubscriptionEntitlement,
  nowMs: number = Date.now(),
): ProviderSubscriptionStatus {
  if (!isPaidEntitlement(entitlement)) {
    return entitlement.status === "lapsed" ? "lapsed" : "active";
  }
  if (entitlement.status === "lapsed") return "lapsed";

  const endMs = entitlement.currentPeriodEndAt
    ? Date.parse(entitlement.currentPeriodEndAt)
    : Number.NaN;
  if (!Number.isFinite(endMs)) {
    return entitlement.status === "grace" ? "grace" : "active";
  }

  if (nowMs < endMs) return "active";

  if (entitlement.cancelAtPeriodEnd === true) return "lapsed";

  const graceDays =
    Number.isSafeInteger(catalog.gracePeriodDays) && catalog.gracePeriodDays >= 0
      ? catalog.gracePeriodDays
      : DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS;
  const graceEndMs = endMs + graceDays * 24 * 60 * 60 * 1000;
  if (nowMs < graceEndMs) return "grace";
  return "lapsed";
}

export function resolveEffectiveSubscriptionFeatures(
  catalog: ProviderSubscriptionCatalog,
  entitlement: ProviderSubscriptionEntitlement,
  nowMs: number = Date.now(),
): ResolvedProviderSubscriptionFeatures {
  const plans = getCatalogPlans(catalog);
  const basicPlan =
    plans.find((plan) => plan.kind === "free_base") ??
    buildDefaultBasicSubscriptionPlan(catalog.basic);
  const effectiveStatus = resolveEffectiveSubscriptionStatus(
    catalog,
    entitlement,
    nowMs,
  );
  const entitlementPlanId = resolveEntitlementPlanId(entitlement);
  const paidEntitlement = isPaidEntitlement(entitlement);
  const paidFeaturesActive =
    paidEntitlement &&
    (effectiveStatus === "active" || effectiveStatus === "grace");

  let resolvedPlan: ProviderSubscriptionPlan = basicPlan;
  if (paidFeaturesActive) {
    resolvedPlan =
      plans.find(
        (plan) => plan.planId === entitlementPlanId && plan.kind === "paid",
      ) ??
      plans.find(
        (plan) => plan.planId === DEFAULT_PREMIUM_PLAN_ID && plan.kind === "paid",
      ) ??
      plans.find((plan) => plan.kind === "paid") ??
      buildDefaultPremiumSubscriptionPlan(catalog.premium);
  }

  return {
    effectiveTier: paidFeaturesActive ? "premium" : "basic",
    effectivePlanId: resolvedPlan.planId,
    effectivePlanName: resolvedPlan.name,
    effectiveStatus,
    premiumFeaturesActive: paidFeaturesActive,
    showPremiumBadge: paidFeaturesActive && resolvedPlan.showVerifiedBadge,
    badgeLabel:
      paidFeaturesActive && resolvedPlan.showVerifiedBadge
        ? (resolvedPlan.badgeLabel ?? resolvedPlan.name)
        : null,
    maxPublishedPackages: resolvedPlan.maxPublishedPackages,
    maxPublishedAddonServices: resolvedPlan.maxPublishedAddonServices,
    maxPackageGalleryImages: resolvedPlan.maxPackageGalleryImages,
    discoveryBoostWeight: resolvedPlan.discoveryBoostWeight,
    analyticsLevel: resolvedPlan.analyticsLevel,
  };
}

export function resolvePublishedPackageLimit(
  catalog: ProviderSubscriptionCatalog,
  entitlement: ProviderSubscriptionEntitlement,
  nowMs: number = Date.now(),
): number | null {
  return resolveEffectiveSubscriptionFeatures(catalog, entitlement, nowMs)
    .maxPublishedPackages;
}

export function resolvePublishedAddonServiceLimit(
  catalog: ProviderSubscriptionCatalog,
  entitlement: ProviderSubscriptionEntitlement,
  nowMs: number = Date.now(),
): number | null {
  return resolveEffectiveSubscriptionFeatures(catalog, entitlement, nowMs)
    .maxPublishedAddonServices;
}

export function canPublishAnotherPackage(input: {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  publishedPackageCount: number;
  nowMs?: number;
}): boolean {
  const limit = resolvePublishedPackageLimit(
    input.catalog,
    input.entitlement,
    input.nowMs,
  );
  if (limit === null) return true;
  return input.publishedPackageCount < limit;
}

export function canPublishAnotherAddonService(input: {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  publishedAddonServiceCount: number;
  nowMs?: number;
}): boolean {
  const limit = resolvePublishedAddonServiceLimit(
    input.catalog,
    input.entitlement,
    input.nowMs,
  );
  if (limit === null) return true;
  return input.publishedAddonServiceCount < limit;
}

export function canAddPackageGalleryImage(input: {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  currentImageCount: number;
  addingCount?: number;
  nowMs?: number;
}): boolean {
  const features = resolveEffectiveSubscriptionFeatures(
    input.catalog,
    input.entitlement,
    input.nowMs,
  );
  const adding = input.addingCount ?? 1;
  // Keep existing over-limit galleries; only block growth beyond the cap.
  if (input.currentImageCount >= features.maxPackageGalleryImages) {
    return adding <= 0;
  }
  return input.currentImageCount + adding <= features.maxPackageGalleryImages;
}

export function resolvePlanCheckoutPriceInCentavos(input: {
  plan: Pick<ProviderSubscriptionPlan, "priceInCentavos" | "introPriceInCentavos">;
  introUsed: boolean;
}): number {
  const intro = input.plan.introPriceInCentavos;
  if (
    !input.introUsed &&
    intro !== null &&
    intro >= 0 &&
    intro < input.plan.priceInCentavos
  ) {
    return intro;
  }
  return input.plan.priceInCentavos;
}

export function resolvePremiumCheckoutPriceInCentavos(input: {
  catalog: ProviderSubscriptionCatalog;
  introUsed: boolean;
  planId?: string | null;
}): number {
  if (input.planId) {
    const plan = findSubscriptionPlanById(input.catalog, input.planId);
    if (plan) {
      return resolvePlanCheckoutPriceInCentavos({
        plan,
        introUsed: input.introUsed,
      });
    }
  }
  const intro = input.catalog.premium.introPriceInCentavos;
  if (!input.introUsed && intro !== null && intro >= 0) {
    return intro;
  }
  return input.catalog.premium.priceInCentavos;
}

export function companySubscriptionCreditLedgerId(paymentId: string): string {
  const trimmed = paymentId.trim();
  if (!/^[A-Za-z0-9_-]{1,180}$/u.test(trimmed)) {
    throw new Error("Subscription payment identity is invalid.");
  }
  return `sub_credit_${trimmed}`;
}

export function companySubscriptionWithdrawalId(
  clientRequestId: string,
): string {
  const trimmed = clientRequestId.trim();
  if (!/^[A-Za-z0-9_-]{8,80}$/u.test(trimmed)) {
    throw new Error("Subscription withdrawal request identity is invalid.");
  }
  return `sub_wd_${trimmed}`;
}

export function companySubscriptionWithdrawalLedgerId(
  withdrawalId: string,
): string {
  const trimmed = withdrawalId.trim();
  if (!/^[A-Za-z0-9_-]{1,180}$/u.test(trimmed)) {
    throw new Error("Subscription withdrawal identity is invalid.");
  }
  return `sub_wd_ledger_${trimmed}`;
}

export function computeNextSubscriptionPeriod(input: {
  now: Date;
  currentPeriodEndAt?: Date | string | null;
  periodDays: number;
}): {
  periodStartAt: Date;
  periodEndAt: Date;
} {
  if (
    !Number.isSafeInteger(input.periodDays) ||
    input.periodDays < MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS ||
    input.periodDays > MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS
  ) {
    throw new Error("Subscription period days must be between 1 and 365.");
  }
  const nowMs = input.now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new Error("Reference date is invalid.");
  }
  let existingEndMs = Number.NaN;
  if (input.currentPeriodEndAt instanceof Date) {
    existingEndMs = input.currentPeriodEndAt.getTime();
  } else if (typeof input.currentPeriodEndAt === "string") {
    existingEndMs = Date.parse(input.currentPeriodEndAt);
  }
  const baseMs =
    Number.isFinite(existingEndMs) && existingEndMs > nowMs
      ? existingEndMs
      : nowMs;
  const durationMs = input.periodDays * 24 * 60 * 60 * 1000;
  return {
    periodStartAt: new Date(baseMs),
    periodEndAt: new Date(baseMs + durationMs),
  };
}

export type ProviderSubscriptionCatalogUpdateInput = {
  basicPriceInCentavos: number;
  basicMaxPublishedPackages: number;
  basicMaxPublishedAddonServices: number;
  basicMaxPackageGalleryImages: number;
  premiumPriceInCentavos: number;
  premiumIntroPriceInCentavos: number;
  premiumMaxPackageGalleryImages: number;
  premiumDiscoveryBoostWeight: number;
  billingPeriodDays: number;
  gracePeriodDays: number;
};

export function validateProviderSubscriptionCatalogUpdate(
  input: ProviderSubscriptionCatalogUpdateInput,
): string | null {
  const {
    basicPriceInCentavos,
    basicMaxPublishedPackages,
    basicMaxPublishedAddonServices,
    basicMaxPackageGalleryImages,
    premiumPriceInCentavos,
    premiumIntroPriceInCentavos,
    premiumMaxPackageGalleryImages,
    premiumDiscoveryBoostWeight,
    billingPeriodDays,
    gracePeriodDays,
  } = input;

  if (
    !Number.isSafeInteger(basicPriceInCentavos) ||
    basicPriceInCentavos < 0
  ) {
    return "Basic price must be a non-negative centavo amount.";
  }
  if (
    !Number.isSafeInteger(basicMaxPublishedPackages) ||
    basicMaxPublishedPackages < 1 ||
    basicMaxPublishedPackages > 10_000
  ) {
    return "Basic package limit must be between 1 and 10,000.";
  }
  if (
    !Number.isSafeInteger(basicMaxPublishedAddonServices) ||
    basicMaxPublishedAddonServices < 1 ||
    basicMaxPublishedAddonServices > 10_000
  ) {
    return "Basic addon service limit must be between 1 and 10,000.";
  }
  if (
    !Number.isSafeInteger(basicMaxPackageGalleryImages) ||
    basicMaxPackageGalleryImages < 1 ||
    basicMaxPackageGalleryImages > 100
  ) {
    return "Basic gallery image limit must be between 1 and 100.";
  }
  if (
    !Number.isSafeInteger(premiumPriceInCentavos) ||
    premiumPriceInCentavos <= 0
  ) {
    return "Premium monthly price must be greater than ₱0.";
  }
  if (
    !Number.isSafeInteger(premiumIntroPriceInCentavos) ||
    premiumIntroPriceInCentavos < 0
  ) {
    return "Premium intro price must be a non-negative centavo amount.";
  }
  if (premiumIntroPriceInCentavos > premiumPriceInCentavos) {
    return "Premium intro price cannot exceed the regular monthly price.";
  }
  if (
    !Number.isSafeInteger(premiumMaxPackageGalleryImages) ||
    premiumMaxPackageGalleryImages < 1 ||
    premiumMaxPackageGalleryImages > 100
  ) {
    return "Premium gallery image limit must be between 1 and 100.";
  }
  if (premiumMaxPackageGalleryImages < basicMaxPackageGalleryImages) {
    return "Premium gallery image limit cannot be lower than Basic.";
  }
  if (
    !Number.isSafeInteger(premiumDiscoveryBoostWeight) ||
    premiumDiscoveryBoostWeight < 0 ||
    premiumDiscoveryBoostWeight > 10_000
  ) {
    return "Premium discovery boost weight must be between 0 and 10,000.";
  }
  if (
    !Number.isSafeInteger(billingPeriodDays) ||
    billingPeriodDays < MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS ||
    billingPeriodDays > MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS
  ) {
    return "Billing period must be between 1 and 365 days.";
  }
  if (
    !Number.isSafeInteger(gracePeriodDays) ||
    gracePeriodDays < 0 ||
    gracePeriodDays > 90
  ) {
    return "Grace period must be between 0 and 90 days.";
  }
  return null;
}

export type ProviderSubscriptionBillingDefaultsInput = {
  billingPeriodDays: number;
  gracePeriodDays: number;
};

export function validateSubscriptionBillingDefaults(
  input: ProviderSubscriptionBillingDefaultsInput,
): string | null {
  if (
    !Number.isSafeInteger(input.billingPeriodDays) ||
    input.billingPeriodDays < MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS ||
    input.billingPeriodDays > MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS
  ) {
    return "Billing period must be between 1 and 365 days.";
  }
  if (
    !Number.isSafeInteger(input.gracePeriodDays) ||
    input.gracePeriodDays < 0 ||
    input.gracePeriodDays > 90
  ) {
    return "Grace period must be between 0 and 90 days.";
  }
  return null;
}

export type ProviderSubscriptionPlanInput = {
  planId: string;
  name: string;
  tagline: string;
  description?: string | null;
  kind?: ProviderSubscriptionPlanKind;
  status?: ProviderSubscriptionPlanStatus;
  displayOrder: number;
  isFeatured: boolean;
  priceInCentavos: number;
  introPriceInCentavos: number | null;
  maxPublishedPackages: number | null;
  maxPublishedAddonServices: number | null;
  maxPackageGalleryImages: number;
  discoveryBoostWeight: number;
  analyticsLevel: ProviderSubscriptionAnalyticsLevel;
  showVerifiedBadge: boolean;
  badgeLabel?: string | null;
  customHighlights?: string[];
};

const SUBSCRIPTION_UNSAFE_CONTROL_PATTERN =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\uFFFD]/u;
const SUBSCRIPTION_ANGLE_BRACKET_PATTERN = /[<>]/u;
const SUBSCRIPTION_HTML_TAG_PATTERN =
  /(?:<\/?[a-zA-Z!/?][^>]*>|javascript\s*:)/iu;
const SUBSCRIPTION_NAME_ALLOWED_PATTERN = /^[\p{L}\p{N}\s&/\-',().]+$/u;
const SUBSCRIPTION_CONSECUTIVE_PUNCT_PATTERN = /[&/\-',.]\s*[&/\-',.]/u;
const SUBSCRIPTION_REPEATED_LETTER_PATTERN = /(\p{L})\1{2,}/iu;
const SUBSCRIPTION_REPEATED_TEXT_LETTER_PATTERN = /(\p{L})\1{3,}/iu;
const SUBSCRIPTION_REPEATED_SYLLABLE_PATTERN = /(\p{L}{2})\1{2,}/iu;
const SUBSCRIPTION_REPEATED_DIGIT_PATTERN = /(\d)\1{3,}/u;
const SUBSCRIPTION_REPEATED_SYMBOL_PATTERN = /[!@#$%^&*_+=?~|\\:;]{3,}/u;
const SUBSCRIPTION_KEYBOARD_MASH_PATTERN =
  /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|fdsa|gfds|hgfd|jhgf|kjhg|lkjh|rewq|trew|ytre|uytr|iuyt|oiuy|poiu|vcxz|bvcx|nbvc|mnbv|qazw|wsxe|edcr|rfvt|dsad|sdad|adad)/iu;
const SUBSCRIPTION_VOWEL_PATTERN = /[aeiouyáéíóúàèìòùâêîôûäëïöü]/iu;
const SUBSCRIPTION_SIX_CONSONANTS_PATTERN =
  /[^aeiouyáéíóúàèìòùâêîôûäëïöü\d\s\W_]{6,}/iu;
const MAX_SUBSCRIPTION_PRICE_IN_CENTAVOS = 1_000_000_000;

const SUBSCRIPTION_INVARIANT_PLURALS = new Set([
  "news",
  "series",
  "species",
  "lens",
  "jeans",
]);

function singularizeSubscriptionWord(word: string): string {
  if (word === "ids") return "id";
  if (word.length <= 3 || SUBSCRIPTION_INVARIANT_PLURALS.has(word)) return word;
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:sses|shes|ches|xes|zes)$/u.test(word)) {
    return word.slice(0, -2);
  }
  if (word.endsWith("s") && !/(?:ss|us|is|ics)$/u.test(word)) {
    return word.slice(0, -1);
  }
  return word;
}

function normalizeSubscriptionLookupName(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/gu, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  if (!normalized) return "";
  return normalized.split(/\s+/u).map(singularizeSubscriptionWord).join(" ");
}

function validateStrictSubscriptionLabel(
  raw: string,
  label: string,
  minLength: number,
  maxLength: number,
): string | null {
  if (SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(raw)) {
    return `${label} contains invalid control or invisible characters.`;
  }
  const value = raw.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (value.length === 0) {
    return `${label} is required.`;
  }
  if (SUBSCRIPTION_ANGLE_BRACKET_PATTERN.test(value)) {
    return `${label} cannot contain angle brackets (< or >).`;
  }
  if (value.length < minLength || value.length > maxLength) {
    return `${label} must be between ${minLength} and ${maxLength} characters.`;
  }
  const letters = (value.match(/\p{L}/gu) ?? []).length;
  const digits = (value.match(/\p{N}/gu) ?? []).length;
  if (letters < 2) {
    return `${label} must include recognizable words (at least 2 letters), not numbers or symbols only.`;
  }
  if (!SUBSCRIPTION_NAME_ALLOWED_PATTERN.test(value)) {
    return `${label} can only contain letters, numbers, spaces, and basic punctuation (&, -, /, ', (, ), ,, .).`;
  }
  if (!/^[\p{L}\p{N}]/u.test(value) || !/[\p{L}\p{N}).]$/u.test(value)) {
    return `${label} must start with a letter or number and cannot end with stray punctuation.`;
  }
  if (SUBSCRIPTION_CONSECUTIVE_PUNCT_PATTERN.test(value)) {
    return `${label} cannot contain repeated punctuation marks.`;
  }
  if (SUBSCRIPTION_REPEATED_DIGIT_PATTERN.test(value)) {
    return `${label} cannot contain four or more identical digits in a row.`;
  }
  if (digits >= 6 && digits > letters) {
    return `${label} contains too many numbers. Enter a clear, readable name.`;
  }
  if (SUBSCRIPTION_REPEATED_LETTER_PATTERN.test(value.replace(/\biii\b/giu, " "))) {
    return `${label} cannot contain three or more repeated letters in a row.`;
  }
  if (
    SUBSCRIPTION_REPEATED_SYLLABLE_PATTERN.test(value) ||
    SUBSCRIPTION_KEYBOARD_MASH_PATTERN.test(value)
  ) {
    return `Enter a clear, recognizable ${label.toLowerCase()}.`;
  }
  for (const token of value.split(/[\s&/\-',().]+/u).filter(Boolean)) {
    if (token.length > 22) {
      return `${label} contains an unusually long word without spaces.`;
    }
    if (
      /^\p{L}+$/u.test(token) &&
      token.length >= 5 &&
      (!SUBSCRIPTION_VOWEL_PATTERN.test(token) ||
        SUBSCRIPTION_SIX_CONSONANTS_PATTERN.test(token))
    ) {
      return `${label} must use recognizable words without random letter sequences.`;
    }
  }
  return null;
}

function validateStrictSubscriptionText(
  raw: string,
  label: string,
  minLength: number,
  maxLength: number,
  allowNewlines: boolean,
): string | null {
  const checked = allowNewlines ? raw.replace(/\r\n|\n/gu, "") : raw;
  if (SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(checked)) {
    return `${label} contains invalid control or invisible characters.`;
  }
  const value = raw.normalize("NFKC").trim().replace(allowNewlines ? /[ \t]+/gu : /\s+/gu, " ");
  if (minLength > 0 && value.length < minLength) {
    return `${label} must be between ${minLength} and ${maxLength} characters.`;
  }
  if (value.length > maxLength) {
    return minLength > 0
      ? `${label} must be between ${minLength} and ${maxLength} characters.`
      : `${label} must be ${maxLength} characters or fewer.`;
  }
  if (SUBSCRIPTION_HTML_TAG_PATTERN.test(value) || (!allowNewlines && SUBSCRIPTION_ANGLE_BRACKET_PATTERN.test(value))) {
    return allowNewlines
      ? `${label} cannot contain HTML tags or script content.`
      : `${label} cannot contain angle brackets (< or >).`;
  }
  if (value.length > 0) {
    const letters = (value.match(/\p{L}/gu) ?? []).length;
    if (letters < 2) {
      return `${label} must contain readable words, not only numbers or symbols.`;
    }
    if (SUBSCRIPTION_REPEATED_SYMBOL_PATTERN.test(value)) {
      return `${label} cannot contain repeated special symbols.`;
    }
    if (SUBSCRIPTION_REPEATED_TEXT_LETTER_PATTERN.test(value)) {
      return `${label} cannot contain four or more repeated letters in a row.`;
    }
    if (SUBSCRIPTION_KEYBOARD_MASH_PATTERN.test(value)) {
      return `Enter a clear, readable ${label.toLowerCase()}.`;
    }
  }
  return null;
}

export function validateSubscriptionPlanInput(
  input: ProviderSubscriptionPlanInput,
  existingPlans: readonly ProviderSubscriptionPlan[],
  mode: "create" | "update",
): string | null {
  const planId = typeof input.planId === "string" ? input.planId.trim() : "";
  if (!SUBSCRIPTION_PLAN_ID_PATTERN.test(planId)) {
    return "Plan ID must be 2–40 lowercase letters, numbers, hyphens, or underscores.";
  }

  const rawName = typeof input.name === "string" ? input.name : "";
  const nameError = validateStrictSubscriptionLabel(rawName, "Plan name", 2, 40);
  if (nameError) return nameError;
  const name = rawName.normalize("NFKC").trim().replace(/\s+/gu, " ");

  const rawTagline = typeof input.tagline === "string" ? input.tagline : "";
  const taglineError = validateStrictSubscriptionText(rawTagline, "Plan tagline", 2, 80, false);
  if (taglineError) return taglineError;

  const rawDescription =
    typeof input.description === "string" ? input.description : "";
  const descriptionError = validateStrictSubscriptionText(
    rawDescription,
    "Plan description",
    0,
    180,
    true,
  );
  if (descriptionError) return descriptionError;

  const existingTarget = existingPlans.find((plan) => plan.planId === planId);
  if (mode === "create") {
    if (planId === DEFAULT_BASIC_PLAN_ID) {
      return "The 'basic' plan ID is reserved for the base free plan.";
    }
    if (existingTarget) {
      return `A subscription plan with ID "${planId}" already exists.`;
    }
    if (existingPlans.length >= MAX_PROVIDER_SUBSCRIPTION_PLANS) {
      return `You can maintain at most ${MAX_PROVIDER_SUBSCRIPTION_PLANS} subscription plans.`;
    }
    const activePaidCount = existingPlans.filter(
      (plan) => plan.kind === "paid" && plan.status === "active",
    ).length;
    if (activePaidCount >= MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS) {
      return `You can have at most ${MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS} active paid plans at once. Archive an existing plan first.`;
    }
  } else if (!existingTarget) {
    return `Subscription plan "${planId}" was not found.`;
  }

  const normalizedName = normalizeSubscriptionLookupName(name);
  const duplicateName = existingPlans.find(
    (plan) =>
      plan.planId !== planId &&
      normalizeSubscriptionLookupName(plan.name) === normalizedName,
  );
  if (duplicateName) {
    return `A subscription plan named "${name}" already exists.`;
  }

  const isFreeBase =
    mode === "update"
      ? existingTarget?.kind === "free_base"
      : input.kind === "free_base";

  if (mode === "create" && isFreeBase) {
    return "Additional plans must be paid plans. Edit the existing Basic plan for the free tier.";
  }

  if (isFreeBase) {
    if (
      !Number.isSafeInteger(input.priceInCentavos) ||
      input.priceInCentavos !== 0
    ) {
      return "Basic free plan price must be ₱0.";
    }
    if (
      input.maxPublishedPackages === null ||
      !Number.isSafeInteger(input.maxPublishedPackages) ||
      input.maxPublishedPackages < 1 ||
      input.maxPublishedPackages > 10_000
    ) {
      return "Basic published package limit must be between 1 and 10,000.";
    }
    if (
      input.maxPublishedAddonServices === null ||
      !Number.isSafeInteger(input.maxPublishedAddonServices) ||
      input.maxPublishedAddonServices < 1 ||
      input.maxPublishedAddonServices > 10_000
    ) {
      return "Basic published service limit must be between 1 and 10,000.";
    }
  } else {
    if (
      !Number.isSafeInteger(input.priceInCentavos) ||
      input.priceInCentavos <= 0 ||
      input.priceInCentavos > MAX_SUBSCRIPTION_PRICE_IN_CENTAVOS
    ) {
      return "Paid plan monthly price must be between ₱0.01 and ₱10,000,000.";
    }
    if (input.introPriceInCentavos !== null) {
      if (
        !Number.isSafeInteger(input.introPriceInCentavos) ||
        input.introPriceInCentavos <= 0
      ) {
        return "First-month intro price must be greater than ₱0, or left blank.";
      }
      if (input.introPriceInCentavos > input.priceInCentavos) {
        return "First-month intro price cannot exceed the regular monthly price.";
      }
    }
    if (
      input.maxPublishedPackages !== null &&
      (!Number.isSafeInteger(input.maxPublishedPackages) ||
        input.maxPublishedPackages < 1 ||
        input.maxPublishedPackages > 10_000)
    ) {
      return "Published package limit must be unlimited or between 1 and 10,000.";
    }
    if (
      input.maxPublishedAddonServices !== null &&
      (!Number.isSafeInteger(input.maxPublishedAddonServices) ||
        input.maxPublishedAddonServices < 1 ||
        input.maxPublishedAddonServices > 10_000)
    ) {
      return "Published service limit must be unlimited or between 1 and 10,000.";
    }
  }

  if (
    !Number.isSafeInteger(input.maxPackageGalleryImages) ||
    input.maxPackageGalleryImages < 1 ||
    input.maxPackageGalleryImages > 100
  ) {
    return "Gallery image limit must be between 1 and 100.";
  }

  if (
    !Number.isSafeInteger(input.discoveryBoostWeight) ||
    input.discoveryBoostWeight < 0 ||
    input.discoveryBoostWeight > 10_000
  ) {
    return "Discovery boost weight must be between 0 and 10,000.";
  }

  if (
    input.analyticsLevel !== "basic" &&
    input.analyticsLevel !== "detailed"
  ) {
    return "Analytics level must be basic or detailed.";
  }

  if (
    !Number.isSafeInteger(input.displayOrder) ||
    input.displayOrder < 0 ||
    input.displayOrder > 999
  ) {
    return "Display order must be a whole number between 0 and 999.";
  }

  if (typeof input.badgeLabel === "string" && input.badgeLabel.trim().length > 0) {
    const badgeError = validateStrictSubscriptionLabel(
      input.badgeLabel,
      "Badge label",
      2,
      32,
    );
    if (badgeError) return badgeError;
  } else if (
    typeof input.badgeLabel === "string" &&
    SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(input.badgeLabel)
  ) {
    return "Badge label contains invalid control or invisible characters.";
  }

  if (input.customHighlights !== undefined) {
    if (!Array.isArray(input.customHighlights)) {
      return "Custom highlights must be a list of short text lines.";
    }
    if (input.customHighlights.length > MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS) {
      return `You can add at most ${MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS} custom highlights per plan.`;
    }
    for (const item of input.customHighlights) {
      if (typeof item !== "string" || item.trim().length > 80) {
        return "Each custom highlight must be 80 characters or fewer.";
      }
    }
  }

  return null;
}
