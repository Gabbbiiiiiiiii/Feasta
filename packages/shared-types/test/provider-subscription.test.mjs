import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES,
  DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS,
  DEFAULT_PREMIUM_PRICE_IN_CENTAVOS,
  buildDefaultBasicSubscriptionPlan,
  buildDefaultPremiumSubscriptionPlan,
  canAddPackageGalleryImage,
  canPublishAnotherAddonService,
  canPublishAnotherPackage,
  companySubscriptionCreditLedgerId,
  companySubscriptionWithdrawalId,
  companySubscriptionWithdrawalLedgerId,
  computeNextSubscriptionPeriod,
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  getActivePaidSubscriptionPlans,
  getCatalogPlans,
  isPendingSubscriptionCheckoutExpired,
  normalizeProviderSubscriptionCatalog,
  resolveEffectiveSubscriptionFeatures,
  resolveEffectiveSubscriptionPaymentStatus,
  resolveEffectiveSubscriptionStatus,
  resolvePlanCheckoutPriceInCentavos,
  resolvePremiumCheckoutPriceInCentavos,
  resolvePublishedPackageLimit,
  validateProviderSubscriptionCatalogUpdate,
  validateSubscriptionBillingDefaults,
  validateSubscriptionPlanInput,
} from "../dist/index.js";

test("default catalog matches Basic free / Premium intro pricing and feature defaults", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  assert.equal(catalog.basic.priceInCentavos, 0);
  assert.equal(
    catalog.basic.maxPublishedPackages,
    DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES,
  );
  assert.equal(catalog.basic.maxPublishedAddonServices, 5);
  assert.equal(catalog.basic.maxPackageGalleryImages, 8);
  assert.equal(catalog.basic.discoveryBoostWeight, 0);
  assert.equal(catalog.basic.analyticsLevel, "basic");
  assert.equal(catalog.premium.priceInCentavos, DEFAULT_PREMIUM_PRICE_IN_CENTAVOS);
  assert.equal(
    catalog.premium.introPriceInCentavos,
    DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS,
  );
  assert.equal(catalog.premium.maxPublishedPackages, null);
  assert.equal(catalog.premium.maxPackageGalleryImages, 30);
  assert.equal(catalog.premium.discoveryBoostWeight, 100);
  assert.equal(catalog.premium.analyticsLevel, "detailed");
  assert.equal(catalog.gracePeriodDays, 7);
});

test("Basic plan gates publish capacity at the catalog limit", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  const entitlement = defaultProviderSubscriptionEntitlement("prov_1");

  assert.equal(resolvePublishedPackageLimit(catalog, entitlement), 5);
  assert.equal(
    canPublishAnotherPackage({
      catalog,
      entitlement,
      publishedPackageCount: 4,
    }),
    true,
  );
  assert.equal(
    canPublishAnotherPackage({
      catalog,
      entitlement,
      publishedPackageCount: 5,
    }),
    false,
  );
});

test("active Premium entitlement unlocks unlimited publishes and detailed features", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  const now = Date.parse("2026-06-01T00:00:00.000Z");
  const entitlement = {
    ...defaultProviderSubscriptionEntitlement("prov_1"),
    tier: "premium",
    status: "active",
    currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
    introUsed: true,
  };

  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement, now);
  assert.equal(features.premiumFeaturesActive, true);
  assert.equal(features.showPremiumBadge, true);
  assert.equal(features.maxPublishedPackages, null);
  assert.equal(features.discoveryBoostWeight, 100);
  assert.equal(features.analyticsLevel, "detailed");
  assert.equal(
    canPublishAnotherPackage({
      catalog,
      entitlement,
      publishedPackageCount: 50,
      nowMs: now,
    }),
    true,
  );
});

test("expired Premium enters grace then lapses to Basic limits", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  const entitlement = {
    ...defaultProviderSubscriptionEntitlement("prov_1"),
    tier: "premium",
    status: "active",
    currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
  };

  const inGrace = Date.parse("2026-07-03T00:00:00.000Z");
  assert.equal(resolveEffectiveSubscriptionStatus(catalog, entitlement, inGrace), "grace");
  const graceFeatures = resolveEffectiveSubscriptionFeatures(catalog, entitlement, inGrace);
  assert.equal(graceFeatures.premiumFeaturesActive, true);
  assert.equal(graceFeatures.maxPublishedPackages, null);

  const afterGrace = Date.parse("2026-07-10T00:00:00.000Z");
  assert.equal(resolveEffectiveSubscriptionStatus(catalog, entitlement, afterGrace), "lapsed");
  assert.equal(resolvePublishedPackageLimit(catalog, entitlement, afterGrace), 5);
});

test("canceled-at-period-end Premium stays active until period end then lapses without grace", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  const entitlement = {
    ...defaultProviderSubscriptionEntitlement("prov_1"),
    tier: "premium",
    status: "active",
    currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
    cancelAtPeriodEnd: true,
    canceledAt: "2026-06-15T00:00:00.000Z",
  };

  const beforeEnd = Date.parse("2026-06-25T00:00:00.000Z");
  assert.equal(resolveEffectiveSubscriptionStatus(catalog, entitlement, beforeEnd), "active");
  assert.equal(
    resolveEffectiveSubscriptionFeatures(catalog, entitlement, beforeEnd).premiumFeaturesActive,
    true,
  );

  const rightAfterEnd = Date.parse("2026-07-01T00:01:00.000Z");
  assert.equal(resolveEffectiveSubscriptionStatus(catalog, entitlement, rightAfterEnd), "lapsed");
  assert.equal(
    resolveEffectiveSubscriptionFeatures(catalog, entitlement, rightAfterEnd).premiumFeaturesActive,
    false,
  );
});

test("intro checkout price is used until intro is consumed", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  assert.equal(
    resolvePremiumCheckoutPriceInCentavos({catalog, introUsed: false}),
    DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS,
  );
  assert.equal(
    resolvePremiumCheckoutPriceInCentavos({catalog, introUsed: true}),
    DEFAULT_PREMIUM_PRICE_IN_CENTAVOS,
  );
});

test("addon publish and gallery growth respect resolved limits", () => {
  const catalog = defaultProviderSubscriptionCatalog();
  const basic = defaultProviderSubscriptionEntitlement("prov_1");
  assert.equal(
    canPublishAnotherAddonService({
      catalog,
      entitlement: basic,
      publishedAddonServiceCount: 5,
    }),
    false,
  );
  assert.equal(
    canAddPackageGalleryImage({
      catalog,
      entitlement: basic,
      currentImageCount: 8,
      addingCount: 1,
    }),
    false,
  );
  assert.equal(
    canAddPackageGalleryImage({
      catalog,
      entitlement: basic,
      currentImageCount: 8,
      addingCount: 0,
    }),
    true,
  );
});

test("catalog update validation rejects invalid prices, limits, and billing period", () => {
  assert.equal(
    validateProviderSubscriptionCatalogUpdate({
      basicPriceInCentavos: 0,
      basicMaxPublishedPackages: 5,
      basicMaxPublishedAddonServices: 5,
      basicMaxPackageGalleryImages: 8,
      premiumPriceInCentavos: 99_900,
      premiumIntroPriceInCentavos: 49_900,
      premiumMaxPackageGalleryImages: 30,
      premiumDiscoveryBoostWeight: 100,
      billingPeriodDays: 30,
      gracePeriodDays: 7,
    }),
    null,
  );
  assert.match(
    validateProviderSubscriptionCatalogUpdate({
      basicPriceInCentavos: 0,
      basicMaxPublishedPackages: 0,
      basicMaxPublishedAddonServices: 5,
      basicMaxPackageGalleryImages: 8,
      premiumPriceInCentavos: 99_900,
      premiumIntroPriceInCentavos: 49_900,
      premiumMaxPackageGalleryImages: 30,
      premiumDiscoveryBoostWeight: 100,
      billingPeriodDays: 30,
      gracePeriodDays: 7,
    }) ?? "",
    /Basic package limit/u,
  );
  assert.match(
    validateProviderSubscriptionCatalogUpdate({
      basicPriceInCentavos: 0,
      basicMaxPublishedPackages: 5,
      basicMaxPublishedAddonServices: 5,
      basicMaxPackageGalleryImages: 8,
      premiumPriceInCentavos: 49_900,
      premiumIntroPriceInCentavos: 99_900,
      premiumMaxPackageGalleryImages: 30,
      premiumDiscoveryBoostWeight: 100,
      billingPeriodDays: 30,
      gracePeriodDays: 7,
    }) ?? "",
    /cannot exceed/u,
  );
  assert.match(
    validateProviderSubscriptionCatalogUpdate({
      basicPriceInCentavos: 0,
      basicMaxPublishedPackages: 5,
      basicMaxPublishedAddonServices: 5,
      basicMaxPackageGalleryImages: 8,
      premiumPriceInCentavos: 99_900,
      premiumIntroPriceInCentavos: 49_900,
      premiumMaxPackageGalleryImages: 30,
      premiumDiscoveryBoostWeight: 100,
      billingPeriodDays: 0,
      gracePeriodDays: 7,
    }) ?? "",
    /Billing period/u,
  );
  assert.match(
    validateProviderSubscriptionCatalogUpdate({
      basicPriceInCentavos: 0,
      basicMaxPublishedPackages: 5,
      basicMaxPublishedAddonServices: 5,
      basicMaxPackageGalleryImages: 8,
      premiumPriceInCentavos: 99_900,
      premiumIntroPriceInCentavos: 49_900,
      premiumMaxPackageGalleryImages: 30,
      premiumDiscoveryBoostWeight: 100,
      billingPeriodDays: 400,
      gracePeriodDays: 7,
    }) ?? "",
    /Billing period/u,
  );
});

test("computeNextSubscriptionPeriod extends active future periods and restarts expired periods", () => {
  const now = new Date("2026-06-10T00:00:00.000Z");

  // Fresh purchase starts from now
  const fresh = computeNextSubscriptionPeriod({
    now,
    currentPeriodEndAt: null,
    periodDays: 30,
  });
  assert.equal(fresh.periodStartAt.toISOString(), "2026-06-10T00:00:00.000Z");
  assert.equal(fresh.periodEndAt.toISOString(), "2026-07-10T00:00:00.000Z");

  // Early renewal extends from existing future period end
  const renewed = computeNextSubscriptionPeriod({
    now,
    currentPeriodEndAt: "2026-06-25T00:00:00.000Z",
    periodDays: 30,
  });
  assert.equal(renewed.periodStartAt.toISOString(), "2026-06-25T00:00:00.000Z");
  assert.equal(renewed.periodEndAt.toISOString(), "2026-07-25T00:00:00.000Z");

  // Expired period restarts from now
  const restarted = computeNextSubscriptionPeriod({
    now,
    currentPeriodEndAt: "2026-05-20T00:00:00.000Z",
    periodDays: 14,
  });
  assert.equal(restarted.periodStartAt.toISOString(), "2026-06-10T00:00:00.000Z");
  assert.equal(restarted.periodEndAt.toISOString(), "2026-06-24T00:00:00.000Z");
});

test("deterministic subscription treasury IDs format and reject invalid inputs", () => {
  assert.equal(
    companySubscriptionCreditLedgerId("subpay_abc123"),
    "sub_credit_subpay_abc123",
  );
  assert.equal(
    companySubscriptionWithdrawalId("req_12345678"),
    "sub_wd_req_12345678",
  );
  assert.equal(
    companySubscriptionWithdrawalLedgerId("sub_wd_req_12345678"),
    "sub_wd_ledger_sub_wd_req_12345678",
  );
  assert.throws(() => companySubscriptionCreditLedgerId("bad/id"));
  assert.throws(() => companySubscriptionWithdrawalId("short"));
});

test("pending subscription checkouts expire after TTL while paid/failed/recent pending stay unchanged", () => {
  const nowMs = Date.parse("2026-12-07T12:00:00.000Z");

  // 30 minutes old -> still pending
  assert.equal(
    isPendingSubscriptionCheckoutExpired({
      createdAt: "2026-12-07T11:30:00.000Z",
      nowMs,
    }),
    false,
  );
  assert.equal(
    resolveEffectiveSubscriptionPaymentStatus({
      status: "pending",
      createdAt: "2026-12-07T11:30:00.000Z",
      nowMs,
    }),
    "pending",
  );

  // 61 minutes old -> expired
  assert.equal(
    isPendingSubscriptionCheckoutExpired({
      createdAt: "2026-12-07T10:59:00.000Z",
      nowMs,
    }),
    true,
  );
  assert.equal(
    resolveEffectiveSubscriptionPaymentStatus({
      status: "pending",
      createdAt: "2026-12-07T10:59:00.000Z",
      nowMs,
    }),
    "expired",
  );

  // Paid records never become expired regardless of age
  assert.equal(
    resolveEffectiveSubscriptionPaymentStatus({
      status: "paid",
      createdAt: "2026-01-01T00:00:00.000Z",
      nowMs,
    }),
    "paid",
  );
});

test("normalizeProviderSubscriptionCatalog upgrades legacy v1 docs and resolves custom multi-tier plans including archived grandfathering", () => {
  const legacyNormalized = normalizeProviderSubscriptionCatalog({
    schemaVersion: 1,
    billingPeriodDays: 30,
    gracePeriodDays: 7,
    basic: {maxPublishedPackages: 4, maxPackageGalleryImages: 6},
    premium: {priceInCentavos: 89_900, introPriceInCentavos: 39_900, discoveryBoostWeight: 120},
  });
  assert.equal(legacyNormalized.schemaVersion, 2);
  assert.equal(getCatalogPlans(legacyNormalized).length, 2);
  assert.equal(legacyNormalized.plans[0].planId, "basic");
  assert.equal(legacyNormalized.plans[0].maxPublishedPackages, 4);
  assert.equal(legacyNormalized.plans[1].planId, "premium");
  assert.equal(legacyNormalized.plans[1].priceInCentavos, 89_900);

  const v2 = normalizeProviderSubscriptionCatalog({
    schemaVersion: 2,
    billingPeriodDays: 30,
    gracePeriodDays: 7,
    plans: [
      buildDefaultBasicSubscriptionPlan(),
      buildDefaultPremiumSubscriptionPlan(),
      {
        planId: "exclusive",
        name: "Exclusive",
        tagline: "Maximum visibility & showcase",
        description: "Priority placement across every event search.",
        kind: "paid",
        status: "active",
        displayOrder: 2,
        isFeatured: false,
        priceInCentavos: 199_900,
        introPriceInCentavos: 99_900,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 50,
        discoveryBoostWeight: 250,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
        badgeLabel: "Exclusive",
        customHighlights: ["Dedicated account check-in"],
      },
      {
        planId: "legacy_growth",
        name: "Growth",
        tagline: "More room to grow",
        description: null,
        kind: "paid",
        status: "archived",
        displayOrder: 3,
        isFeatured: false,
        priceInCentavos: 59_900,
        introPriceInCentavos: null,
        maxPublishedPackages: 15,
        maxPublishedAddonServices: 15,
        maxPackageGalleryImages: 12,
        discoveryBoostWeight: 50,
        analyticsLevel: "basic",
        showVerifiedBadge: false,
        badgeLabel: null,
        customHighlights: [],
      },
    ],
  });

  // Active paid plans exclude Basic and archived Growth
  const activePaid = getActivePaidSubscriptionPlans(v2);
  assert.deepEqual(
    activePaid.map((p) => p.planId),
    ["premium", "exclusive"],
  );

  // Exclusive entitlement resolves exact custom limits & boost
  const now = Date.parse("2026-06-01T00:00:00.000Z");
  const exclusiveFeatures = resolveEffectiveSubscriptionFeatures(
    v2,
    {
      ...defaultProviderSubscriptionEntitlement("prov_ex"),
      tier: "premium",
      planId: "exclusive",
      status: "active",
      currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
    },
    now,
  );
  assert.equal(exclusiveFeatures.effectivePlanId, "exclusive");
  assert.equal(exclusiveFeatures.effectivePlanName, "Exclusive");
  assert.equal(exclusiveFeatures.discoveryBoostWeight, 250);
  assert.equal(exclusiveFeatures.maxPackageGalleryImages, 50);
  assert.equal(exclusiveFeatures.badgeLabel, "Exclusive");

  // Archived plan subscriber stays grandfathered until period ends
  const growthFeatures = resolveEffectiveSubscriptionFeatures(
    v2,
    {
      ...defaultProviderSubscriptionEntitlement("prov_gr"),
      tier: "premium",
      planId: "legacy_growth",
      status: "active",
      currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
    },
    now,
  );
  assert.equal(growthFeatures.effectivePlanId, "legacy_growth");
  assert.equal(growthFeatures.maxPublishedPackages, 15);
  assert.equal(growthFeatures.analyticsLevel, "basic");
  assert.equal(growthFeatures.showPremiumBadge, false);

  // Once-per-provider intro checkout price per plan
  assert.equal(
    resolvePlanCheckoutPriceInCentavos({
      plan: activePaid[1],
      introUsed: false,
    }),
    99_900,
  );
  assert.equal(
    resolvePlanCheckoutPriceInCentavos({
      plan: activePaid[1],
      introUsed: true,
    }),
    199_900,
  );
});

test("validateSubscriptionPlanInput and validateSubscriptionBillingDefaults enforce invariants", () => {
  const existing = [
    buildDefaultBasicSubscriptionPlan(),
    buildDefaultPremiumSubscriptionPlan(),
  ];

  assert.equal(
    validateSubscriptionPlanInput(
      {
        planId: "exclusive",
        name: "Exclusive",
        tagline: "Top marketplace spotlight",
        displayOrder: 2,
        isFeatured: false,
        priceInCentavos: 199_900,
        introPriceInCentavos: 99_900,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 50,
        discoveryBoostWeight: 250,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
      },
      existing,
      "create",
    ),
    null,
  );

  assert.match(
    validateSubscriptionPlanInput(
      {
        planId: "basic",
        name: "Basic Copy",
        tagline: "Invalid duplicate id",
        displayOrder: 2,
        isFeatured: false,
        priceInCentavos: 50_000,
        introPriceInCentavos: null,
        maxPublishedPackages: 10,
        maxPublishedAddonServices: 10,
        maxPackageGalleryImages: 10,
        discoveryBoostWeight: 20,
        analyticsLevel: "basic",
        showVerifiedBadge: false,
      },
      existing,
      "create",
    ) ?? "",
    /reserved/u,
  );

  assert.match(
    validateSubscriptionPlanInput(
      {
        planId: "exclusive",
        name: "Premium",
        tagline: "Duplicate name",
        displayOrder: 2,
        isFeatured: false,
        priceInCentavos: 199_900,
        introPriceInCentavos: null,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 30,
        discoveryBoostWeight: 200,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
      },
      existing,
      "create",
    ) ?? "",
    /already exists/u,
  );

  // Free base plan must remain ₱0
  assert.match(
    validateSubscriptionPlanInput(
      {
        planId: "basic",
        name: "Basic",
        tagline: "Free starter tier",
        kind: "free_base",
        displayOrder: 0,
        isFeatured: false,
        priceInCentavos: 50_000,
        introPriceInCentavos: null,
        maxPublishedPackages: 5,
        maxPublishedAddonServices: 5,
        maxPackageGalleryImages: 6,
        discoveryBoostWeight: 0,
        analyticsLevel: "basic",
        showVerifiedBadge: false,
      },
      existing,
      "update",
    ) ?? "",
    /must be ₱0/u,
  );

  // Paid plan intro price cannot be ₱0 (would fail checkout)
  assert.match(
    validateSubscriptionPlanInput(
      {
        planId: "exclusive",
        name: "Exclusive",
        tagline: "Top tier",
        displayOrder: 2,
        isFeatured: false,
        priceInCentavos: 199_900,
        introPriceInCentavos: 0,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 30,
        discoveryBoostWeight: 200,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
      },
      existing,
      "create",
    ) ?? "",
    /greater than ₱0/u,
  );

  // Invalid HTML characters, symbol spam, numbers-only, gibberish, and singular/plural duplicates rejected
  for (const [planId, badName, pattern] of [
    ["bad_html", "<script>Gold</script>", /angle brackets/u],
    ["bad_symbols", "dsadada!!!!!*****", /can only contain/u],
    ["bad_digits", "1111111111111111", /recognizable words/u],
    ["bad_repeats", "saddddddddddddddd", /three or more repeated letters/u],
    ["bad_mash", "dsadada", /recognizable/u],
    ["bad_plural", "Premiums", /already exists/u],
  ]) {
    assert.match(
      validateSubscriptionPlanInput(
        {
          planId,
          name: badName,
          tagline: "Top tier",
          displayOrder: 2,
          isFeatured: false,
          priceInCentavos: 199_900,
          introPriceInCentavos: null,
          maxPublishedPackages: null,
          maxPublishedAddonServices: null,
          maxPackageGalleryImages: 30,
          discoveryBoostWeight: 200,
          analyticsLevel: "detailed",
          showVerifiedBadge: true,
        },
        existing,
        "create",
      ) ?? "",
      pattern,
      `Expected subscription plan name "${badName}" to fail validation`,
    );
  }

  assert.equal(
    validateSubscriptionBillingDefaults({billingPeriodDays: 30, gracePeriodDays: 7}),
    null,
  );
  assert.match(
    validateSubscriptionBillingDefaults({billingPeriodDays: 0, gracePeriodDays: 7}) ?? "",
    /Billing period/u,
  );
});
