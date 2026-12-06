/**
 * Provider subscription catalog and entitlement primitives.
 *
 * Money uses integer centavos. Catalog is Admin-maintained;
 * entitlements are server-written only.
 */
export declare const PROVIDER_SUBSCRIPTION_TIERS: readonly ["basic", "premium"];
export type ProviderSubscriptionTier = (typeof PROVIDER_SUBSCRIPTION_TIERS)[number];
export declare const PROVIDER_SUBSCRIPTION_STATUSES: readonly ["active", "grace", "lapsed"];
export type ProviderSubscriptionStatus = (typeof PROVIDER_SUBSCRIPTION_STATUSES)[number];
export declare const PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS: readonly ["basic", "detailed"];
export type ProviderSubscriptionAnalyticsLevel = (typeof PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS)[number];
export declare const PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID: "providerSubscriptions";
export declare const DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES = 5;
export declare const DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES = 5;
export declare const DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES = 8;
export declare const DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES = 30;
export declare const DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT = 0;
export declare const DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT = 100;
export declare const DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS = 7;
/** ₱0 */
export declare const DEFAULT_BASIC_PRICE_IN_CENTAVOS = 0;
/** ₱999 / month */
export declare const DEFAULT_PREMIUM_PRICE_IN_CENTAVOS = 99900;
/** ₱499 first-month intro */
export declare const DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS = 49900;
export declare const PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 30;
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
export declare function defaultProviderSubscriptionCatalog(): ProviderSubscriptionCatalog;
export declare function defaultProviderSubscriptionEntitlement(providerId: string): ProviderSubscriptionEntitlement;
export declare function parseProviderSubscriptionTier(value: unknown): ProviderSubscriptionTier | null;
/**
 * Premium features apply while status is active within the paid period,
 * or while status/effective state is grace.
 */
export declare function isPremiumSubscriptionActive(entitlement: ProviderSubscriptionEntitlement, nowMs?: number, gracePeriodDays?: number): boolean;
export declare function resolveEffectiveSubscriptionStatus(catalog: ProviderSubscriptionCatalog, entitlement: ProviderSubscriptionEntitlement, nowMs?: number): ProviderSubscriptionStatus;
export declare function resolveEffectiveSubscriptionFeatures(catalog: ProviderSubscriptionCatalog, entitlement: ProviderSubscriptionEntitlement, nowMs?: number): ResolvedProviderSubscriptionFeatures;
export declare function resolvePublishedPackageLimit(catalog: ProviderSubscriptionCatalog, entitlement: ProviderSubscriptionEntitlement, nowMs?: number): number | null;
export declare function resolvePublishedAddonServiceLimit(catalog: ProviderSubscriptionCatalog, entitlement: ProviderSubscriptionEntitlement, nowMs?: number): number | null;
export declare function canPublishAnotherPackage(input: {
    catalog: ProviderSubscriptionCatalog;
    entitlement: ProviderSubscriptionEntitlement;
    publishedPackageCount: number;
    nowMs?: number;
}): boolean;
export declare function canPublishAnotherAddonService(input: {
    catalog: ProviderSubscriptionCatalog;
    entitlement: ProviderSubscriptionEntitlement;
    publishedAddonServiceCount: number;
    nowMs?: number;
}): boolean;
export declare function canAddPackageGalleryImage(input: {
    catalog: ProviderSubscriptionCatalog;
    entitlement: ProviderSubscriptionEntitlement;
    currentImageCount: number;
    addingCount?: number;
    nowMs?: number;
}): boolean;
export declare function resolvePremiumCheckoutPriceInCentavos(input: {
    catalog: ProviderSubscriptionCatalog;
    introUsed: boolean;
}): number;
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
export declare function validateProviderSubscriptionCatalogUpdate(input: ProviderSubscriptionCatalogUpdateInput): string | null;
//# sourceMappingURL=provider-subscription.d.cts.map