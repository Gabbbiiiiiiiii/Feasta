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

export const PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID =
  "providerSubscriptions" as const;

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

export type ProviderSubscriptionCatalog = {
  schemaVersion: 1;
  isPublic: true;
  currencyCode: "PHP";
  billingPeriodDays: number;
  gracePeriodDays: number;
  catalogVersion: number;
  catalogEffectiveAt: string | null;
  basic: ProviderSubscriptionPlanDefinition;
  premium: ProviderSubscriptionPlanDefinition;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type ProviderSubscriptionEntitlement = {
  schemaVersion: 1;
  providerId: string;
  tier: ProviderSubscriptionTier;
  status: ProviderSubscriptionStatus;
  currentPeriodStartAt: string | null;
  currentPeriodEndAt: string | null;
  priceInCentavos: number | null;
  introUsed: boolean;
  cancelAtPeriodEnd?: boolean;
  canceledAt?: string | null;
  catalogVersionAtPurchase: number | null;
  updatedAt: string | null;
};

export type ResolvedProviderSubscriptionFeatures = {
  effectiveTier: ProviderSubscriptionTier;
  effectiveStatus: ProviderSubscriptionStatus;
  premiumFeaturesActive: boolean;
  showPremiumBadge: boolean;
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
 * Premium features apply while status is active within the paid period,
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
  if (entitlement.tier !== "premium") {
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
  const effectiveStatus = resolveEffectiveSubscriptionStatus(
    catalog,
    entitlement,
    nowMs,
  );
  const premiumFeaturesActive =
    entitlement.tier === "premium" &&
    (effectiveStatus === "active" || effectiveStatus === "grace");
  const plan = premiumFeaturesActive ? catalog.premium : catalog.basic;

  return {
    effectiveTier: premiumFeaturesActive ? "premium" : "basic",
    effectiveStatus,
    premiumFeaturesActive,
    showPremiumBadge: premiumFeaturesActive,
    maxPublishedPackages: plan.maxPublishedPackages,
    maxPublishedAddonServices: plan.maxPublishedAddonServices,
    maxPackageGalleryImages: plan.maxPackageGalleryImages,
    discoveryBoostWeight: plan.discoveryBoostWeight,
    analyticsLevel: plan.analyticsLevel,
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

export function resolvePremiumCheckoutPriceInCentavos(input: {
  catalog: ProviderSubscriptionCatalog;
  introUsed: boolean;
}): number {
  const intro = input.catalog.premium.introPriceInCentavos;
  if (!input.introUsed && intro !== null && intro >= 0) {
    return intro;
  }
  return input.catalog.premium.priceInCentavos;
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
    !Number.isSafeInteger(gracePeriodDays) ||
    gracePeriodDays < 0 ||
    gracePeriodDays > 90
  ) {
    return "Grace period must be between 0 and 90 days.";
  }
  return null;
}
