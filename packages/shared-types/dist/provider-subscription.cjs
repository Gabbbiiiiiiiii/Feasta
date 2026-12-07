"use strict";
/**
 * Provider subscription catalog and entitlement primitives.
 *
 * Money uses integer centavos. Catalog is Admin-maintained;
 * entitlements are server-written only.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS = exports.DEFAULT_PREMIUM_PRICE_IN_CENTAVOS = exports.DEFAULT_BASIC_PRICE_IN_CENTAVOS = exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS = exports.DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT = exports.DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT = exports.DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES = exports.DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES = exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES = exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES = exports.PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS = exports.MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = exports.MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = exports.MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION = exports.COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION = exports.COMPANY_SUBSCRIPTIONS_DOC_ID = exports.PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID = exports.PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS = exports.PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES = exports.PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS = exports.PROVIDER_SUBSCRIPTION_STATUSES = exports.PROVIDER_SUBSCRIPTION_TIERS = void 0;
exports.isPendingSubscriptionCheckoutExpired = isPendingSubscriptionCheckoutExpired;
exports.resolveEffectiveSubscriptionPaymentStatus = resolveEffectiveSubscriptionPaymentStatus;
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
exports.companySubscriptionCreditLedgerId = companySubscriptionCreditLedgerId;
exports.companySubscriptionWithdrawalId = companySubscriptionWithdrawalId;
exports.companySubscriptionWithdrawalLedgerId = companySubscriptionWithdrawalLedgerId;
exports.computeNextSubscriptionPeriod = computeNextSubscriptionPeriod;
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
exports.PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES = [
    "pending",
    "paid",
    "failed",
    "expired",
];
exports.PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS = [
    "complimentary_grant",
    "admin_revoke",
];
exports.PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID = "providerSubscriptions";
exports.COMPANY_SUBSCRIPTIONS_DOC_ID = "subscriptions";
exports.COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION = 1;
exports.COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION = 1;
exports.MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 1;
exports.MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = 365;
exports.MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = 1;
exports.MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = 365;
/** Abandoned pending subscription checkouts expire after 60 minutes. */
exports.PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS = 60 * 60 * 1000;
function isPendingSubscriptionCheckoutExpired(input) {
    const nowMs = input.nowMs ?? Date.now();
    const ttlMs = input.ttlMs ?? exports.PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS;
    if (!Number.isFinite(nowMs) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
        return false;
    }
    let createdMs = Number.NaN;
    if (input.createdAt instanceof Date) {
        createdMs = input.createdAt.getTime();
    }
    else if (typeof input.createdAt === "string") {
        createdMs = Date.parse(input.createdAt);
    }
    if (!Number.isFinite(createdMs)) {
        return false;
    }
    return nowMs - createdMs >= ttlMs;
}
function resolveEffectiveSubscriptionPaymentStatus(input) {
    if (input.status === "pending" &&
        isPendingSubscriptionCheckoutExpired({
            createdAt: input.createdAt,
            nowMs: input.nowMs,
            ttlMs: input.ttlMs,
        })) {
        return "expired";
    }
    return input.status;
}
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
function companySubscriptionCreditLedgerId(paymentId) {
    const trimmed = paymentId.trim();
    if (!/^[A-Za-z0-9_-]{1,180}$/u.test(trimmed)) {
        throw new Error("Subscription payment identity is invalid.");
    }
    return `sub_credit_${trimmed}`;
}
function companySubscriptionWithdrawalId(clientRequestId) {
    const trimmed = clientRequestId.trim();
    if (!/^[A-Za-z0-9_-]{8,80}$/u.test(trimmed)) {
        throw new Error("Subscription withdrawal request identity is invalid.");
    }
    return `sub_wd_${trimmed}`;
}
function companySubscriptionWithdrawalLedgerId(withdrawalId) {
    const trimmed = withdrawalId.trim();
    if (!/^[A-Za-z0-9_-]{1,180}$/u.test(trimmed)) {
        throw new Error("Subscription withdrawal identity is invalid.");
    }
    return `sub_wd_ledger_${trimmed}`;
}
function computeNextSubscriptionPeriod(input) {
    if (!Number.isSafeInteger(input.periodDays) ||
        input.periodDays < exports.MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS ||
        input.periodDays > exports.MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS) {
        throw new Error("Subscription period days must be between 1 and 365.");
    }
    const nowMs = input.now.getTime();
    if (!Number.isFinite(nowMs)) {
        throw new Error("Reference date is invalid.");
    }
    let existingEndMs = Number.NaN;
    if (input.currentPeriodEndAt instanceof Date) {
        existingEndMs = input.currentPeriodEndAt.getTime();
    }
    else if (typeof input.currentPeriodEndAt === "string") {
        existingEndMs = Date.parse(input.currentPeriodEndAt);
    }
    const baseMs = Number.isFinite(existingEndMs) && existingEndMs > nowMs
        ? existingEndMs
        : nowMs;
    const durationMs = input.periodDays * 24 * 60 * 60 * 1000;
    return {
        periodStartAt: new Date(baseMs),
        periodEndAt: new Date(baseMs + durationMs),
    };
}
function validateProviderSubscriptionCatalogUpdate(input) {
    const { basicPriceInCentavos, basicMaxPublishedPackages, basicMaxPublishedAddonServices, basicMaxPackageGalleryImages, premiumPriceInCentavos, premiumIntroPriceInCentavos, premiumMaxPackageGalleryImages, premiumDiscoveryBoostWeight, billingPeriodDays, gracePeriodDays, } = input;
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
    if (!Number.isSafeInteger(billingPeriodDays) ||
        billingPeriodDays < exports.MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS ||
        billingPeriodDays > exports.MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS) {
        return "Billing period must be between 1 and 365 days.";
    }
    if (!Number.isSafeInteger(gracePeriodDays) ||
        gracePeriodDays < 0 ||
        gracePeriodDays > 90) {
        return "Grace period must be between 0 and 90 days.";
    }
    return null;
}
//# sourceMappingURL=provider-subscription.cjs.map