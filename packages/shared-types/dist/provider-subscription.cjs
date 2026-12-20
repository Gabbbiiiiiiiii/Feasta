"use strict";
/**
 * Provider subscription catalog and entitlement primitives.
 *
 * Money uses integer centavos. Catalog is Admin-maintained;
 * entitlements are server-written only.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS = exports.DEFAULT_PREMIUM_PRICE_IN_CENTAVOS = exports.DEFAULT_BASIC_PRICE_IN_CENTAVOS = exports.DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS = exports.DEFAULT_PREMIUM_DISCOVERY_BOOST_WEIGHT = exports.DEFAULT_BASIC_DISCOVERY_BOOST_WEIGHT = exports.DEFAULT_PREMIUM_MAX_PACKAGE_GALLERY_IMAGES = exports.DEFAULT_BASIC_MAX_PACKAGE_GALLERY_IMAGES = exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES = exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES = exports.PROVIDER_SUBSCRIPTION_PENDING_CHECKOUT_TTL_MS = exports.MAX_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = exports.MIN_PROVIDER_SUBSCRIPTION_COMPLIMENTARY_DAYS = exports.MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS = exports.COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION = exports.COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION = exports.COMPANY_SUBSCRIPTIONS_DOC_ID = exports.PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID = exports.PROVIDER_SUBSCRIPTION_ADMIN_OVERRIDE_ACTIONS = exports.PROVIDER_SUBSCRIPTION_PAYMENT_STATUSES = exports.PROVIDER_SUBSCRIPTION_ANALYTICS_LEVELS = exports.PROVIDER_SUBSCRIPTION_STATUSES = exports.SUBSCRIPTION_PLAN_ID_PATTERN = exports.MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS = exports.MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS = exports.MAX_PROVIDER_SUBSCRIPTION_PLANS = exports.DEFAULT_PREMIUM_PLAN_ID = exports.DEFAULT_BASIC_PLAN_ID = exports.PROVIDER_SUBSCRIPTION_PLAN_KINDS = exports.PROVIDER_SUBSCRIPTION_PLAN_STATUSES = exports.PROVIDER_SUBSCRIPTION_TIERS = void 0;
exports.isPendingSubscriptionCheckoutExpired = isPendingSubscriptionCheckoutExpired;
exports.resolveEffectiveSubscriptionPaymentStatus = resolveEffectiveSubscriptionPaymentStatus;
exports.buildDefaultBasicSubscriptionPlan = buildDefaultBasicSubscriptionPlan;
exports.buildDefaultPremiumSubscriptionPlan = buildDefaultPremiumSubscriptionPlan;
exports.slugifySubscriptionPlanId = slugifySubscriptionPlanId;
exports.sortSubscriptionPlans = sortSubscriptionPlans;
exports.getCatalogPlans = getCatalogPlans;
exports.getActivePaidSubscriptionPlans = getActivePaidSubscriptionPlans;
exports.findSubscriptionPlanById = findSubscriptionPlanById;
exports.resolveFeaturedPaidPlan = resolveFeaturedPaidPlan;
exports.buildMirroredLegacyPlans = buildMirroredLegacyPlans;
exports.normalizeProviderSubscriptionCatalog = normalizeProviderSubscriptionCatalog;
exports.defaultProviderSubscriptionCatalog = defaultProviderSubscriptionCatalog;
exports.defaultProviderSubscriptionEntitlement = defaultProviderSubscriptionEntitlement;
exports.resolveEntitlementPlanId = resolveEntitlementPlanId;
exports.parseProviderSubscriptionTier = parseProviderSubscriptionTier;
exports.isPremiumSubscriptionActive = isPremiumSubscriptionActive;
exports.resolveEffectiveSubscriptionStatus = resolveEffectiveSubscriptionStatus;
exports.resolveEffectiveSubscriptionFeatures = resolveEffectiveSubscriptionFeatures;
exports.resolvePublishedPackageLimit = resolvePublishedPackageLimit;
exports.resolvePublishedAddonServiceLimit = resolvePublishedAddonServiceLimit;
exports.canPublishAnotherPackage = canPublishAnotherPackage;
exports.canPublishAnotherAddonService = canPublishAnotherAddonService;
exports.canAddPackageGalleryImage = canAddPackageGalleryImage;
exports.resolvePlanCheckoutPriceInCentavos = resolvePlanCheckoutPriceInCentavos;
exports.resolvePremiumCheckoutPriceInCentavos = resolvePremiumCheckoutPriceInCentavos;
exports.companySubscriptionCreditLedgerId = companySubscriptionCreditLedgerId;
exports.companySubscriptionWithdrawalId = companySubscriptionWithdrawalId;
exports.companySubscriptionWithdrawalLedgerId = companySubscriptionWithdrawalLedgerId;
exports.computeNextSubscriptionPeriod = computeNextSubscriptionPeriod;
exports.validateProviderSubscriptionCatalogUpdate = validateProviderSubscriptionCatalogUpdate;
exports.validateSubscriptionBillingDefaults = validateSubscriptionBillingDefaults;
exports.validateSubscriptionPlanInput = validateSubscriptionPlanInput;
exports.PROVIDER_SUBSCRIPTION_TIERS = [
    "basic",
    "premium",
];
exports.PROVIDER_SUBSCRIPTION_PLAN_STATUSES = [
    "active",
    "archived",
];
exports.PROVIDER_SUBSCRIPTION_PLAN_KINDS = [
    "free_base",
    "paid",
];
exports.DEFAULT_BASIC_PLAN_ID = "basic";
exports.DEFAULT_PREMIUM_PLAN_ID = "premium";
exports.MAX_PROVIDER_SUBSCRIPTION_PLANS = 12;
exports.MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS = 6;
exports.MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS = 4;
exports.SUBSCRIPTION_PLAN_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,39}$/u;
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
function buildDefaultBasicSubscriptionPlan(legacy) {
    const base = planDefaults("basic");
    return {
        planId: exports.DEFAULT_BASIC_PLAN_ID,
        name: "Basic",
        tagline: "Essential storefront",
        description: "Everything you need to start accepting bookings.",
        kind: "free_base",
        status: "active",
        displayOrder: 0,
        isFeatured: false,
        priceInCentavos: legacy?.priceInCentavos ?? base.priceInCentavos,
        introPriceInCentavos: null,
        maxPublishedPackages: legacy?.maxPublishedPackages !== undefined
            ? legacy.maxPublishedPackages
            : base.maxPublishedPackages,
        maxPublishedAddonServices: legacy?.maxPublishedAddonServices !== undefined
            ? legacy.maxPublishedAddonServices
            : base.maxPublishedAddonServices,
        maxPackageGalleryImages: legacy?.maxPackageGalleryImages ?? base.maxPackageGalleryImages,
        discoveryBoostWeight: 0,
        analyticsLevel: "basic",
        showVerifiedBadge: false,
        badgeLabel: null,
        customHighlights: [],
    };
}
function buildDefaultPremiumSubscriptionPlan(legacy) {
    const base = planDefaults("premium");
    return {
        planId: exports.DEFAULT_PREMIUM_PLAN_ID,
        name: "Premium",
        tagline: "Grow your storefront",
        description: "Higher package capacity, larger galleries, priority discovery, and detailed analytics.",
        kind: "paid",
        status: "active",
        displayOrder: 1,
        isFeatured: true,
        priceInCentavos: legacy?.priceInCentavos ?? base.priceInCentavos,
        introPriceInCentavos: legacy?.introPriceInCentavos !== undefined
            ? legacy.introPriceInCentavos
            : base.introPriceInCentavos,
        maxPublishedPackages: legacy?.maxPublishedPackages !== undefined
            ? legacy.maxPublishedPackages
            : base.maxPublishedPackages,
        maxPublishedAddonServices: legacy?.maxPublishedAddonServices !== undefined
            ? legacy.maxPublishedAddonServices
            : base.maxPublishedAddonServices,
        maxPackageGalleryImages: legacy?.maxPackageGalleryImages ?? base.maxPackageGalleryImages,
        discoveryBoostWeight: legacy?.discoveryBoostWeight ?? base.discoveryBoostWeight,
        analyticsLevel: legacy?.analyticsLevel ?? base.analyticsLevel,
        showVerifiedBadge: true,
        badgeLabel: "Premium",
        customHighlights: [],
    };
}
function slugifySubscriptionPlanId(value) {
    const slug = value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/gu, "-")
        .replace(/^-+|-+$/gu, "")
        .slice(0, 40);
    return slug;
}
function sortSubscriptionPlans(plans) {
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
function getCatalogPlans(catalog) {
    if (catalog.schemaVersion === 2 &&
        Array.isArray(catalog.plans) &&
        catalog.plans.length > 0) {
        return sortSubscriptionPlans(catalog.plans);
    }
    return [
        buildDefaultBasicSubscriptionPlan(catalog.basic),
        buildDefaultPremiumSubscriptionPlan(catalog.premium),
    ];
}
function getActivePaidSubscriptionPlans(catalog) {
    return getCatalogPlans(catalog).filter((plan) => plan.kind === "paid" && plan.status === "active");
}
function findSubscriptionPlanById(catalog, planId) {
    if (typeof planId !== "string" || planId.trim().length === 0)
        return null;
    const normalized = planId.trim();
    return (getCatalogPlans(catalog).find((plan) => plan.planId === normalized) ?? null);
}
function resolveFeaturedPaidPlan(catalog) {
    const activePaid = getActivePaidSubscriptionPlans(catalog);
    if (activePaid.length === 0)
        return null;
    return (activePaid.find((plan) => plan.isFeatured) ??
        activePaid.find((plan) => plan.planId === exports.DEFAULT_PREMIUM_PLAN_ID) ??
        activePaid[0] ??
        null);
}
function buildMirroredLegacyPlans(plans) {
    const ordered = sortSubscriptionPlans(plans);
    const basicPlan = ordered.find((plan) => plan.kind === "free_base") ??
        buildDefaultBasicSubscriptionPlan();
    const paidCandidates = ordered.filter((plan) => plan.kind === "paid");
    const activePaid = paidCandidates.filter((plan) => plan.status === "active");
    const primaryPaid = activePaid.find((plan) => plan.isFeatured) ??
        activePaid.find((plan) => plan.planId === exports.DEFAULT_PREMIUM_PLAN_ID) ??
        activePaid[0] ??
        paidCandidates.find((plan) => plan.planId === exports.DEFAULT_PREMIUM_PLAN_ID) ??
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
function readCatalogNonNegativeInt(value, fallback) {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
        ? value
        : fallback;
}
function readCatalogPositiveIntOrNull(value, fallback) {
    if (value === null)
        return null;
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
        return value;
    }
    return fallback;
}
function readCatalogIso(value) {
    if (value &&
        typeof value === "object" &&
        "toDate" in value &&
        typeof value.toDate === "function") {
        return value.toDate().toISOString();
    }
    if (value instanceof Date && Number.isFinite(value.getTime())) {
        return value.toISOString();
    }
    return typeof value === "string" && value.trim().length > 0
        ? value.trim()
        : null;
}
function mapNormalizedPlan(raw, index) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
        return null;
    const data = raw;
    const rawId = typeof data.planId === "string" ? data.planId.trim() : "";
    if (!exports.SUBSCRIPTION_PLAN_ID_PATTERN.test(rawId))
        return null;
    const isFreeBase = data.kind === "free_base" || rawId === exports.DEFAULT_BASIC_PLAN_ID;
    const fallback = isFreeBase
        ? buildDefaultBasicSubscriptionPlan()
        : buildDefaultPremiumSubscriptionPlan();
    const name = typeof data.name === "string" && data.name.trim().length > 0
        ? data.name.trim().slice(0, 40)
        : isFreeBase
            ? "Basic"
            : rawId;
    const tagline = typeof data.tagline === "string" && data.tagline.trim().length > 0
        ? data.tagline.trim().slice(0, 80)
        : fallback.tagline;
    const description = typeof data.description === "string" && data.description.trim().length > 0
        ? data.description.trim().slice(0, 180)
        : null;
    const status = !isFreeBase && data.status === "archived" ? "archived" : "active";
    const priceInCentavos = readCatalogNonNegativeInt(data.priceInCentavos, fallback.priceInCentavos);
    const introPriceInCentavos = isFreeBase
        ? null
        : data.introPriceInCentavos === null ||
            data.introPriceInCentavos === undefined
            ? null
            : readCatalogNonNegativeInt(data.introPriceInCentavos, 0);
    const customHighlights = Array.isArray(data.customHighlights)
        ? data.customHighlights
            .filter((item) => typeof item === "string")
            .map((item) => item.trim().slice(0, 80))
            .filter((item) => item.length > 0)
            .slice(0, exports.MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS)
        : [];
    return {
        planId: isFreeBase ? exports.DEFAULT_BASIC_PLAN_ID : rawId,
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
            ? (readCatalogPositiveIntOrNull(data.maxPublishedPackages, exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES) ?? exports.DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES)
            : readCatalogPositiveIntOrNull(data.maxPublishedPackages, null),
        maxPublishedAddonServices: isFreeBase
            ? (readCatalogPositiveIntOrNull(data.maxPublishedAddonServices, exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES) ?? exports.DEFAULT_BASIC_MAX_PUBLISHED_ADDON_SERVICES)
            : readCatalogPositiveIntOrNull(data.maxPublishedAddonServices, null),
        maxPackageGalleryImages: readCatalogPositiveIntOrNull(data.maxPackageGalleryImages, fallback.maxPackageGalleryImages) ?? fallback.maxPackageGalleryImages,
        discoveryBoostWeight: isFreeBase
            ? 0
            : readCatalogNonNegativeInt(data.discoveryBoostWeight, fallback.discoveryBoostWeight),
        analyticsLevel: isFreeBase
            ? "basic"
            : data.analyticsLevel === "detailed"
                ? "detailed"
                : "basic",
        showVerifiedBadge: !isFreeBase && data.showVerifiedBadge !== false,
        badgeLabel: !isFreeBase &&
            typeof data.badgeLabel === "string" &&
            data.badgeLabel.trim().length > 0
            ? data.badgeLabel.trim().slice(0, 32)
            : !isFreeBase
                ? name
                : null,
        customHighlights,
    };
}
function normalizeProviderSubscriptionCatalog(data) {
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
    const billingPeriodDays = typeof data.billingPeriodDays === "number" &&
        Number.isSafeInteger(data.billingPeriodDays) &&
        data.billingPeriodDays > 0
        ? data.billingPeriodDays
        : defaults.billingPeriodDays;
    const gracePeriodDays = readCatalogNonNegativeInt(data.gracePeriodDays, defaults.gracePeriodDays);
    const catalogVersion = typeof data.catalogVersion === "number" &&
        Number.isSafeInteger(data.catalogVersion) &&
        data.catalogVersion > 0
        ? data.catalogVersion
        : 1;
    const rawBasic = (data.basic ?? {});
    const rawPremium = (data.premium ?? {});
    const legacyBasic = {
        tier: "basic",
        priceInCentavos: readCatalogNonNegativeInt(rawBasic.priceInCentavos, defaults.basic.priceInCentavos),
        introPriceInCentavos: null,
        maxPublishedPackages: readCatalogPositiveIntOrNull(rawBasic.maxPublishedPackages, defaults.basic.maxPublishedPackages),
        maxPublishedAddonServices: readCatalogPositiveIntOrNull(rawBasic.maxPublishedAddonServices, defaults.basic.maxPublishedAddonServices),
        maxPackageGalleryImages: readCatalogPositiveIntOrNull(rawBasic.maxPackageGalleryImages, defaults.basic.maxPackageGalleryImages) ?? defaults.basic.maxPackageGalleryImages,
        discoveryBoostWeight: 0,
        analyticsLevel: "basic",
    };
    const legacyPremium = {
        tier: "premium",
        priceInCentavos: readCatalogNonNegativeInt(rawPremium.priceInCentavos, defaults.premium.priceInCentavos),
        introPriceInCentavos: readCatalogNonNegativeInt(rawPremium.introPriceInCentavos, defaults.premium.introPriceInCentavos ?? 0),
        maxPublishedPackages: readCatalogPositiveIntOrNull(rawPremium.maxPublishedPackages, null),
        maxPublishedAddonServices: readCatalogPositiveIntOrNull(rawPremium.maxPublishedAddonServices, null),
        maxPackageGalleryImages: readCatalogPositiveIntOrNull(rawPremium.maxPackageGalleryImages, defaults.premium.maxPackageGalleryImages) ?? defaults.premium.maxPackageGalleryImages,
        discoveryBoostWeight: readCatalogNonNegativeInt(rawPremium.discoveryBoostWeight, defaults.premium.discoveryBoostWeight),
        analyticsLevel: rawPremium.analyticsLevel === "basic" ? "basic" : "detailed",
    };
    let plans;
    if (Array.isArray(data.plans) && data.plans.length > 0) {
        const byId = new Map();
        data.plans.forEach((entry, index) => {
            const mapped = mapNormalizedPlan(entry, index);
            if (mapped && !byId.has(mapped.planId)) {
                byId.set(mapped.planId, mapped);
            }
        });
        if (!byId.has(exports.DEFAULT_BASIC_PLAN_ID)) {
            byId.set(exports.DEFAULT_BASIC_PLAN_ID, buildDefaultBasicSubscriptionPlan(legacyBasic));
        }
        plans = sortSubscriptionPlans([...byId.values()]);
    }
    else {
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
        updatedBy: typeof data.updatedBy === "string" && data.updatedBy.trim().length > 0
            ? data.updatedBy.trim()
            : null,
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
        planId: exports.DEFAULT_BASIC_PLAN_ID,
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
function resolveEntitlementPlanId(entitlement) {
    const raw = typeof entitlement.planId === "string" ? entitlement.planId.trim() : "";
    if (raw.length > 0 && exports.SUBSCRIPTION_PLAN_ID_PATTERN.test(raw)) {
        if (entitlement.tier === "basic" && raw !== exports.DEFAULT_BASIC_PLAN_ID) {
            return exports.DEFAULT_BASIC_PLAN_ID;
        }
        return raw;
    }
    return entitlement.tier === "premium"
        ? exports.DEFAULT_PREMIUM_PLAN_ID
        : exports.DEFAULT_BASIC_PLAN_ID;
}
function isPaidEntitlement(entitlement) {
    if (entitlement.tier === "premium")
        return true;
    const raw = typeof entitlement.planId === "string" ? entitlement.planId.trim() : "";
    return raw.length > 0 && raw !== exports.DEFAULT_BASIC_PLAN_ID && entitlement.tier !== "basic";
}
function parseProviderSubscriptionTier(value) {
    return exports.PROVIDER_SUBSCRIPTION_TIERS.includes(value)
        ? value
        : null;
}
/**
 * Paid plan features apply while status is active within the paid period,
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
    if (!isPaidEntitlement(entitlement)) {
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
    const plans = getCatalogPlans(catalog);
    const basicPlan = plans.find((plan) => plan.kind === "free_base") ??
        buildDefaultBasicSubscriptionPlan(catalog.basic);
    const effectiveStatus = resolveEffectiveSubscriptionStatus(catalog, entitlement, nowMs);
    const entitlementPlanId = resolveEntitlementPlanId(entitlement);
    const paidEntitlement = isPaidEntitlement(entitlement);
    const paidFeaturesActive = paidEntitlement &&
        (effectiveStatus === "active" || effectiveStatus === "grace");
    let resolvedPlan = basicPlan;
    if (paidFeaturesActive) {
        resolvedPlan =
            plans.find((plan) => plan.planId === entitlementPlanId && plan.kind === "paid") ??
                plans.find((plan) => plan.planId === exports.DEFAULT_PREMIUM_PLAN_ID && plan.kind === "paid") ??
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
        badgeLabel: paidFeaturesActive && resolvedPlan.showVerifiedBadge
            ? (resolvedPlan.badgeLabel ?? resolvedPlan.name)
            : null,
        maxPublishedPackages: resolvedPlan.maxPublishedPackages,
        maxPublishedAddonServices: resolvedPlan.maxPublishedAddonServices,
        maxPackageGalleryImages: resolvedPlan.maxPackageGalleryImages,
        discoveryBoostWeight: resolvedPlan.discoveryBoostWeight,
        analyticsLevel: resolvedPlan.analyticsLevel,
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
function resolvePlanCheckoutPriceInCentavos(input) {
    const intro = input.plan.introPriceInCentavos;
    if (!input.introUsed &&
        intro !== null &&
        intro >= 0 &&
        intro < input.plan.priceInCentavos) {
        return intro;
    }
    return input.plan.priceInCentavos;
}
function resolvePremiumCheckoutPriceInCentavos(input) {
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
function validateSubscriptionBillingDefaults(input) {
    if (!Number.isSafeInteger(input.billingPeriodDays) ||
        input.billingPeriodDays < exports.MIN_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS ||
        input.billingPeriodDays > exports.MAX_PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS) {
        return "Billing period must be between 1 and 365 days.";
    }
    if (!Number.isSafeInteger(input.gracePeriodDays) ||
        input.gracePeriodDays < 0 ||
        input.gracePeriodDays > 90) {
        return "Grace period must be between 0 and 90 days.";
    }
    return null;
}
const SUBSCRIPTION_UNSAFE_CONTROL_PATTERN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\uFFFD]/u;
const SUBSCRIPTION_ANGLE_BRACKET_PATTERN = /[<>]/u;
const SUBSCRIPTION_HTML_TAG_PATTERN = /(?:<\/?[a-zA-Z!/?][^>]*>|javascript\s*:)/iu;
const SUBSCRIPTION_ALPHANUMERIC_PATTERN = /[\p{L}\p{N}]/u;
const MAX_SUBSCRIPTION_PRICE_IN_CENTAVOS = 1_000_000_000;
function normalizeSubscriptionLookupName(value) {
    return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}
function validateSubscriptionPlanInput(input, existingPlans, mode) {
    const planId = typeof input.planId === "string" ? input.planId.trim() : "";
    if (!exports.SUBSCRIPTION_PLAN_ID_PATTERN.test(planId)) {
        return "Plan ID must be 2–40 lowercase letters, numbers, hyphens, or underscores.";
    }
    const rawName = typeof input.name === "string" ? input.name : "";
    if (SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(rawName)) {
        return "Plan name contains invalid control or invisible characters.";
    }
    const name = rawName.trim().replace(/\s+/gu, " ");
    if (name.length < 2 || name.length > 40) {
        return "Plan name must be between 2 and 40 characters.";
    }
    if (SUBSCRIPTION_ANGLE_BRACKET_PATTERN.test(name)) {
        return "Plan name cannot contain angle brackets (< or >).";
    }
    if (!SUBSCRIPTION_ALPHANUMERIC_PATTERN.test(name)) {
        return "Plan name must include at least one letter or number.";
    }
    const rawTagline = typeof input.tagline === "string" ? input.tagline : "";
    if (SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(rawTagline)) {
        return "Plan tagline contains invalid control or invisible characters.";
    }
    const tagline = rawTagline.trim().replace(/\s+/gu, " ");
    if (tagline.length < 2 || tagline.length > 80) {
        return "Plan tagline must be between 2 and 80 characters.";
    }
    if (SUBSCRIPTION_ANGLE_BRACKET_PATTERN.test(tagline)) {
        return "Plan tagline cannot contain angle brackets (< or >).";
    }
    if (!SUBSCRIPTION_ALPHANUMERIC_PATTERN.test(tagline)) {
        return "Plan tagline must include at least one letter or number.";
    }
    const rawDescription = typeof input.description === "string" ? input.description : "";
    if (SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(rawDescription.replace(/\r\n|\n/gu, ""))) {
        return "Plan description contains invalid control or invisible characters.";
    }
    const description = rawDescription.trim();
    if (description.length > 180) {
        return "Plan description must be 180 characters or fewer.";
    }
    if (SUBSCRIPTION_HTML_TAG_PATTERN.test(description)) {
        return "Plan description cannot contain HTML tags or script content.";
    }
    const existingTarget = existingPlans.find((plan) => plan.planId === planId);
    if (mode === "create") {
        if (planId === exports.DEFAULT_BASIC_PLAN_ID) {
            return "The 'basic' plan ID is reserved for the base free plan.";
        }
        if (existingTarget) {
            return `A subscription plan with ID "${planId}" already exists.`;
        }
        if (existingPlans.length >= exports.MAX_PROVIDER_SUBSCRIPTION_PLANS) {
            return `You can maintain at most ${exports.MAX_PROVIDER_SUBSCRIPTION_PLANS} subscription plans.`;
        }
        const activePaidCount = existingPlans.filter((plan) => plan.kind === "paid" && plan.status === "active").length;
        if (activePaidCount >= exports.MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS) {
            return `You can have at most ${exports.MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS} active paid plans at once. Archive an existing plan first.`;
        }
    }
    else if (!existingTarget) {
        return `Subscription plan "${planId}" was not found.`;
    }
    const normalizedName = normalizeSubscriptionLookupName(name);
    const duplicateName = existingPlans.find((plan) => plan.planId !== planId &&
        normalizeSubscriptionLookupName(plan.name) === normalizedName);
    if (duplicateName) {
        return `A subscription plan named "${name}" already exists.`;
    }
    const isFreeBase = mode === "update"
        ? existingTarget?.kind === "free_base"
        : input.kind === "free_base";
    if (mode === "create" && isFreeBase) {
        return "Additional plans must be paid plans. Edit the existing Basic plan for the free tier.";
    }
    if (isFreeBase) {
        if (!Number.isSafeInteger(input.priceInCentavos) ||
            input.priceInCentavos !== 0) {
            return "Basic free plan price must be ₱0.";
        }
        if (input.maxPublishedPackages === null ||
            !Number.isSafeInteger(input.maxPublishedPackages) ||
            input.maxPublishedPackages < 1 ||
            input.maxPublishedPackages > 10_000) {
            return "Basic published package limit must be between 1 and 10,000.";
        }
        if (input.maxPublishedAddonServices === null ||
            !Number.isSafeInteger(input.maxPublishedAddonServices) ||
            input.maxPublishedAddonServices < 1 ||
            input.maxPublishedAddonServices > 10_000) {
            return "Basic published service limit must be between 1 and 10,000.";
        }
    }
    else {
        if (!Number.isSafeInteger(input.priceInCentavos) ||
            input.priceInCentavos <= 0 ||
            input.priceInCentavos > MAX_SUBSCRIPTION_PRICE_IN_CENTAVOS) {
            return "Paid plan monthly price must be between ₱0.01 and ₱10,000,000.";
        }
        if (input.introPriceInCentavos !== null) {
            if (!Number.isSafeInteger(input.introPriceInCentavos) ||
                input.introPriceInCentavos <= 0) {
                return "First-month intro price must be greater than ₱0, or left blank.";
            }
            if (input.introPriceInCentavos > input.priceInCentavos) {
                return "First-month intro price cannot exceed the regular monthly price.";
            }
        }
        if (input.maxPublishedPackages !== null &&
            (!Number.isSafeInteger(input.maxPublishedPackages) ||
                input.maxPublishedPackages < 1 ||
                input.maxPublishedPackages > 10_000)) {
            return "Published package limit must be unlimited or between 1 and 10,000.";
        }
        if (input.maxPublishedAddonServices !== null &&
            (!Number.isSafeInteger(input.maxPublishedAddonServices) ||
                input.maxPublishedAddonServices < 1 ||
                input.maxPublishedAddonServices > 10_000)) {
            return "Published service limit must be unlimited or between 1 and 10,000.";
        }
    }
    if (!Number.isSafeInteger(input.maxPackageGalleryImages) ||
        input.maxPackageGalleryImages < 1 ||
        input.maxPackageGalleryImages > 100) {
        return "Gallery image limit must be between 1 and 100.";
    }
    if (!Number.isSafeInteger(input.discoveryBoostWeight) ||
        input.discoveryBoostWeight < 0 ||
        input.discoveryBoostWeight > 10_000) {
        return "Discovery boost weight must be between 0 and 10,000.";
    }
    if (input.analyticsLevel !== "basic" &&
        input.analyticsLevel !== "detailed") {
        return "Analytics level must be basic or detailed.";
    }
    if (!Number.isSafeInteger(input.displayOrder) ||
        input.displayOrder < 0 ||
        input.displayOrder > 999) {
        return "Display order must be a whole number between 0 and 999.";
    }
    if (typeof input.badgeLabel === "string") {
        if (SUBSCRIPTION_UNSAFE_CONTROL_PATTERN.test(input.badgeLabel)) {
            return "Badge label contains invalid control or invisible characters.";
        }
        const cleanBadge = input.badgeLabel.trim();
        if (cleanBadge.length > 32) {
            return "Badge label must be 32 characters or fewer.";
        }
        if (cleanBadge.length > 0 && SUBSCRIPTION_ANGLE_BRACKET_PATTERN.test(cleanBadge)) {
            return "Badge label cannot contain angle brackets (< or >).";
        }
    }
    if (input.customHighlights !== undefined) {
        if (!Array.isArray(input.customHighlights)) {
            return "Custom highlights must be a list of short text lines.";
        }
        if (input.customHighlights.length > exports.MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS) {
            return `You can add at most ${exports.MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS} custom highlights per plan.`;
        }
        for (const item of input.customHighlights) {
            if (typeof item !== "string" || item.trim().length > 80) {
                return "Each custom highlight must be 80 characters or fewer.";
            }
        }
    }
    return null;
}
//# sourceMappingURL=provider-subscription.cjs.map