"use strict";
/**
 * Provider subscription catalog and entitlement primitives.
 *
 * Money uses integer centavos. Catalog is Admin-maintained;
 * entitlements are server-written only.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS = exports.DEFAULT_PREMIUM_PRICE_IN_CENTAVOS = exports.DEFAULT_BASIC_PRICE_IN_CENTAVOS = exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS = exports.DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT = exports.DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT = exports.DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES = exports.DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES = exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES = exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES = exports.PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID = exports.PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS = exports.PROVIDER_SUBSCRIPTION_STATUSES = exports.PROVIDER_SUBSCRIPTION_TIERS = void 0;
exports.defaultProviderSubscriptionCatalog = defaultProviderSubscriptionCatalog;
exports.defaultProviderSubscriptionEntitlement = defaultProviderSubscriptionEntitlement;
exports.parseProviderSubscriptionTier = parseProviderSubscriptionTier;
exports.isPremiumSubscriptionActive = isPremiumSubscriptionActive;
exports.resolveEffectiveSubscriptionStatus = resolveEffectiveSubscriptionStatus;
exports.resolveEffectiveSubscriptionFeatures = resolveEffectiveSubscriptionFeatures;
exports.resolvePublishedPackageLimit = resolvePublishedPackageLimit;
exports.resolvePublishedAddonServiceLimit = resolvePublishedAddonServiceLimit;
exports.canPublishAnotherPackage = canPublishAnotherPackage;
exports.canPublishAnotherAddonService = canPublishAnotherAddonService;
exports.canAddPackageGalleryImage = canAddPackageGalleryImage;
exports.resolvePremiumCheckoutPriceInCentavos = resolvePremiumCheckoutPriceInCentavos;
exports.validateProviderSubscriptionCatalogUpdate = validateProviderSubscriptionCatalogUpdate;
exports.PROVIDER_SUBSCRIPTION_TIERS = [
    "basic",
    "premium",
];
exports.PROVIDER_SUBSCRIPTION_STATUSES = [
    "active",
    "grace",
    "lapsed",
];
exports.PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS = [
    "basic",
    "detailed",
];
exports.PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID = "providerSubscriptions";
exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES = 5;
exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES = 5;
exports.DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES = 8;
exports.DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES = 30;
exports.DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT = 0;
exports.DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT = 100;
exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS = 7;
/** ₱0 */
exports.DEFAULT_BASIC_PRICE_IN_CENTAVOS = 0;
/** ₱999 / month */
exports.DEFAULT_PREMIUM_PRICE_IN_CENTAVOS = 99_900;
/** ₱499 first-month intro */
exports.DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS = 49_900;
exports.PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 30;
function planDefaults(tier) {
    if (tier === "premium") {
        return {
            tier: "premium",
            priceInCentavos: exports.DEFAULT_PREMIUM_PRICE_IN_CENTAVOS,
            introPriceInCentavos: exports.DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS,
            maxPublishedPackages: null,
            maxPublishedAddonServices: null,
            maxPackageGalleryImages: exports.DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES,
            discoveryBoostWeight: exports.DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT,
            analyticsLevel: "detailed",
        };
    }
    return {
        tier: "basic",
        priceInCentavos: exports.DEFAULT_BASIC_PRICE_IN_CENTAVOS,
        introPriceInCentavos: null,
        maxPublishedPackages: exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES,
        maxPublishedAddonServices: exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES,
        maxPackageGalleryImages: exports.DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES,
        discoveryBoostWeight: exports.DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT,
        analyticsLevel: "basic",
    };
}
function defaultProviderSubscriptionCatalog() {
    return {
        schemaVersion: 1,
        isPublic: true,
        currencyCode: "PHP",
        billingPeriodDays: exports.PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
        gracePeriodDays: exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS,
        catalogVersion: 1,
        catalogEffectiveAt: null,
        basic: planDefaults("basic"),
        premium: planDefaults("premium"),
        updatedAt: null,
        updatedBy: null,
    };
}
function defaultProviderSubscriptionEntitlement(providerId) {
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
function parseProviderSubscriptionTier(value) {
    return exports.PROVIDER_SUBSCRIPTION_TIERS.includes(value)
        ? value
        : null;
}
/**
 * Premium features apply while status is active within the paid period,
 * or while status/effective state is grace.
 */
function isPremiumSubscriptionActive(entitlement, nowMs = Date.now(), gracePeriodDays = exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS) {
    return resolveEffectiveSubscriptionFeatures(defaultProviderSubscriptionCatalogWithGrace(gracePeriodDays), entitlement, nowMs).premiumFeaturesActive;
}
function defaultProviderSubscriptionCatalogWithGrace(gracePeriodDays) {
    const catalog = defaultProviderSubscriptionCatalog();
    return {
        ...catalog,
        gracePeriodDays: Number.isSafeInteger(gracePeriodDays) && gracePeriodDays >= 0
            ? gracePeriodDays
            : catalog.gracePeriodDays,
    };
}
function resolveEffectiveSubscriptionStatus(catalog, entitlement, nowMs = Date.now()) {
    if (entitlement.tier !== "premium") {
        return entitlement.status === "lapsed" ? "lapsed" : "active";
    }
    if (entitlement.status === "lapsed")
        return "lapsed";
    const endMs = entitlement.currentPeriodEndAt
        ? Date.parse(entitlement.currentPeriodEndAt)
        : Number.NaN;
    if (!Number.isFinite(endMs)) {
        return entitlement.status === "grace" ? "grace" : "active";
    }
    if (nowMs < endMs)
        return "active";
    if (entitlement.cancelAtPeriodEnd === true)
        return "lapsed";
    const graceDays = Number.isSafeInteger(catalog.gracePeriodDays) && catalog.gracePeriodDays >= 0
        ? catalog.gracePeriodDays
        : exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS;
    const graceEndMs = endMs + graceDays * 24 * 60 * 60 * 1000;
    if (nowMs < graceEndMs)
        return "grace";
    return "lapsed";
}
function resolveEffectiveSubscriptionFeatures(catalog, entitlement, nowMs = Date.now()) {
    const effectiveStatus = resolveEffectiveSubscriptionStatus(catalog, entitlement, nowMs);
    const premiumFeaturesActive = entitlement.tier === "premium" &&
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
function resolvePublishedPackageLimit(catalog, entitlement, nowMs = Date.now()) {
    return resolveEffectiveSubscriptionFeatures(catalog, entitlement, nowMs)
        .maxPublishedPackages;
}
function resolvePublishedAddonServiceLimit(catalog, entitlement, nowMs = Date.now()) {
    return resolveEffectiveSubscriptionFeatures(catalog, entitlement, nowMs)
        .maxPublishedAddonServices;
}
function canPublishAnotherPackage(input) {
    const limit = resolvePublishedPackageLimit(input.catalog, input.entitlement, input.nowMs);
    if (limit === null)
        return true;
    return input.publishedPackageCount < limit;
}
function canPublishAnotherAddonService(input) {
    const limit = resolvePublishedAddonServiceLimit(input.catalog, input.entitlement, input.nowMs);
    if (limit === null)
        return true;
    return input.publishedAddonServiceCount < limit;
}
function canAddPackageGalleryImage(input) {
    const features = resolveEffectiveSubscriptionFeatures(input.catalog, input.entitlement, input.nowMs);
    const adding = input.addingCount ?? 1;
    // Keep existing over-limit galleries; only block growth beyond the cap.
    if (input.currentImageCount >= features.maxPackageGalleryImages) {
        return adding <= 0;
    }
    return input.currentImageCount + adding <= features.maxPackageGalleryImages;
}
function resolvePremiumCheckoutPriceInCentavos(input) {
    const intro = input.catalog.premium.introPriceInCentavos;
    if (!input.introUsed && intro !== null && intro >= 0) {
        return intro;
    }
    return input.catalog.premium.priceInCentavos;
}
function validateProviderSubscriptionCatalogUpdate(input) {
    const { basicPriceInCentavos, basicMaxPublishedPackages, basicMaxPublishedAddonServices, basicMaxPackageGalleryImages, premiumPriceInCentavos, premiumIntroPriceInCentavos, premiumMaxPackageGalleryImages, premiumDiscoveryBoostWeight, gracePeriodDays, } = input;
    if (!Number.isSafeInteger(basicPriceInCentavos) ||
        basicPriceInCentavos < 0) {
        return "Basic price must be a non-negative centavo amount.";
    }
    if (!Number.isSafeInteger(basicMaxPublishedPackages) ||
        basicMaxPublishedPackages < 1 ||
        basicMaxPublishedPackages > 10_000) {
        return "Basic package limit must be between 1 and 10,000.";
    }
    if (!Number.isSafeInteger(basicMaxPublishedAddonServices) ||
        basicMaxPublishedAddonServices < 1 ||
        basicMaxPublishedAddonServices > 10_000) {
        return "Basic addon service limit must be between 1 and 10,000.";
    }
    if (!Number.isSafeInteger(basicMaxPackageGalleryImages) ||
        basicMaxPackageGalleryImages < 1 ||
        basicMaxPackageGalleryImages > 100) {
        return "Basic gallery image limit must be between 1 and 100.";
    }
    if (!Number.isSafeInteger(premiumPriceInCentavos) ||
        premiumPriceInCentavos <= 0) {
        return "Premium monthly price must be greater than ₱0.";
    }
    if (!Number.isSafeInteger(premiumIntroPriceInCentavos) ||
        premiumIntroPriceInCentavos < 0) {
        return "Premium intro price must be a non-negative centavo amount.";
    }
    if (premiumIntroPriceInCentavos > premiumPriceInCentavos) {
        return "Premium intro price cannot exceed the regular monthly price.";
    }
    if (!Number.isSafeInteger(premiumMaxPackageGalleryImages) ||
        premiumMaxPackageGalleryImages < 1 ||
        premiumMaxPackageGalleryImages > 100) {
        return "Premium gallery image limit must be between 1 and 100.";
    }
    if (premiumMaxPackageGalleryImages < basicMaxPackageGalleryImages) {
        return "Premium gallery image limit cannot be lower than Basic.";
    }
    if (!Number.isSafeInteger(premiumDiscoveryBoostWeight) ||
        premiumDiscoveryBoostWeight < 0 ||
        premiumDiscoveryBoostWeight > 10_000) {
        return "Premium discovery boost weight must be between 0 and 10,000.";
    }
    if (!Number.isSafeInteger(gracePeriodDays) ||
        gracePeriodDays < 0 ||
        gracePeriodDays > 90) {
        return "Grace period must be between 0 and 90 days.";
    }
    return null;
}
//# sourceMappingURL=provider-subscription.cjs.map