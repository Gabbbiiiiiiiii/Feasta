/**
 * Provider subscription catalog and entitlement primitives.
 *
 * Money uses integer centavos. Catalog is Admin-maintained;
 * entitlements are server-written only.
 */
export declare const PROVIDER_SUBSCRIPTION_TIERS: readonly ["basic", "premium"];
export type ProviderSubscriptionTier = (typeof PROVIDER_SUBSCRIPTION_TIERS)[number];
export declare const PROVIDER_SUBSCRIPTION_PLAN_STATUSES: readonly ["active", "archived"];
export type ProviderSubscriptionPlanStatus = (typeof PROVIDER_SUBSCRIPTION_PLAN_STATUSES)[number];
export declare const PROVIDER_SUBSCRIPTION_PLAN_KINDS: readonly ["free_base", "paid"];
export type ProviderSubscriptionPlanKind = (typeof PROVIDER_SUBSCRIPTION_PLAN_KINDS)[number];
export declare const DEFAULT_BASIC_PLAN_ID: "basic";
export declare const DEFAULT_PREMIUM_PLAN_ID: "premium";
export declare const MAX_PROVIDER_SUBSCRIPTION_PLANS = 12;
export declare const MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS = 6;
export declare const MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS = 4;
export declare const SUBSCRIPTION_PLAN_ID_PATTERN: RegExp;
export declare const PROVIDER_SUBSCRIPTION_STATUSES: readonly ["active", "grace", "lapsed"];
export type ProviderSubscriptionStatus = (typeof PROVIDER_SUBSCRIPTION_STATUSES)[number];
export declare const PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS: readonly ["basic", "detailed"];
export type ProviderSubscriptionAnalyticsLevel = (typeof PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS)[number];
export declare const PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES: readonly ["pending", "paid", "failed", "expired"];
export type ProviderSubscriptionPaymentStatus = (typeof PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES)[number];
export declare const PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS: readonly ["complimentary_grant", "admin_revoke"];
export type ProviderSubscriptionAdminOverrideAction = (typeof PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS)[number];
export declare const PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID: "providerSubscriptions";
export declare const COMPANY_SUBSCRIPTIONS_DOC_ID: "subscriptions";
export declare const COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION: 1;
export declare const COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION: 1;
export declare const MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 1;
export declare const MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 365;
export declare const MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = 1;
export declare const MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = 365;
/** Abandoned pending subscription checkouts expire after 60 minutes. */
export declare const PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS: number;
export declare function isPendingSubscriptionCheckoutExpired(input: {
    createdAt: Date | string | null | undefined;
    nowMs?: number;
    ttlMs?: number;
}): boolean;
export declare function resolveEffectiveSubscriptionPaymentStatus(input: {
    status: ProviderSubscriptionPaymentStatus;
    createdAt: Date | string | null | undefined;
    nowMs?: number;
    ttlMs?: number;
}): ProviderSubscriptionPaymentStatus;
export type CompanySubscriptionWalletSnapshot = {
    schemaVersion: 1;
    currency: "PHP";
    availableBalanceInCentavos: number;
    totalCollectedInCentavos: number;
    withdrawnInCentavos: number;
};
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
export declare function buildDefaultBasicSubscriptionPlan(legacy?: Partial<ProviderSubscriptionPlanDefinition>): ProviderSubscriptionPlan;
export declare function buildDefaultPremiumSubscriptionPlan(legacy?: Partial<ProviderSubscriptionPlanDefinition>): ProviderSubscriptionPlan;
export declare function slugifySubscriptionPlanId(value: string): string;
export declare function sortSubscriptionPlans(plans: readonly ProviderSubscriptionPlan[]): ProviderSubscriptionPlan[];
export declare function getCatalogPlans(catalog: ProviderSubscriptionCatalog): ProviderSubscriptionPlan[];
export declare function getActivePaidSubscriptionPlans(catalog: ProviderSubscriptionCatalog): ProviderSubscriptionPlan[];
export declare function findSubscriptionPlanById(catalog: ProviderSubscriptionCatalog, planId: string | null | undefined): ProviderSubscriptionPlan | null;
export declare function resolveFeaturedPaidPlan(catalog: ProviderSubscriptionCatalog): ProviderSubscriptionPlan | null;
export declare function buildMirroredLegacyPlans(plans: readonly ProviderSubscriptionPlan[]): {
    basic: ProviderSubscriptionPlanDefinition;
    premium: ProviderSubscriptionPlanDefinition;
};
export declare function normalizeProviderSubscriptionCatalog(data: Record<string, unknown> | undefined | null): ProviderSubscriptionCatalog;
export declare function defaultProviderSubscriptionCatalog(): ProviderSubscriptionCatalog;
export declare function defaultProviderSubscriptionEntitlement(providerId: string): ProviderSubscriptionEntitlement;
export declare function resolveEntitlementPlanId(entitlement: Pick<ProviderSubscriptionEntitlement, "tier" | "planId">): string;
export declare function parseProviderSubscriptionTier(value: unknown): ProviderSubscriptionTier | null;
/**
 * Paid plan features apply while status is active within the paid period,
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
export declare function resolvePlanCheckoutPriceInCentavos(input: {
    plan: Pick<ProviderSubscriptionPlan, "priceInCentavos" | "introPriceInCentavos">;
    introUsed: boolean;
}): number;
export declare function resolvePremiumCheckoutPriceInCentavos(input: {
    catalog: ProviderSubscriptionCatalog;
    introUsed: boolean;
    planId?: string | null;
}): number;
export declare function companySubscriptionCreditLedgerId(paymentId: string): string;
export declare function companySubscriptionWithdrawalId(clientRequestId: string): string;
export declare function companySubscriptionWithdrawalLedgerId(withdrawalId: string): string;
export declare function computeNextSubscriptionPeriod(input: {
    now: Date;
    currentPeriodEndAt?: Date | string | null;
    periodDays: number;
}): {
    periodStartAt: Date;
    periodEndAt: Date;
};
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
export declare function validateProviderSubscriptionCatalogUpdate(input: ProviderSubscriptionCatalogUpdateInput): string | null;
export type ProviderSubscriptionBillingDefaultsInput = {
    billingPeriodDays: number;
    gracePeriodDays: number;
};
export declare function validateSubscriptionBillingDefaults(input: ProviderSubscriptionBillingDefaultsInput): string | null;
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
export declare function validateSubscriptionPlanInput(input: ProviderSubscriptionPlanInput, existingPlans: readonly ProviderSubscriptionPlan[], mode: "create" | "update"): string | null;
//# sourceMappingURL=provider-subscription.d.cts.map