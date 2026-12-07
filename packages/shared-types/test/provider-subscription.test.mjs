import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_BASIC_MAX_PUBLISHED_PACKAGES,
  DEFAULT_PREMIUM_INTRO_PRICE_IN_CENTAVOS,
  DEFAULT_PREMIUM_PRICE_IN_CENTAVOS,
  canAddPackageGalleryImage,
  canPublishAnotherAddonService,
  canPublishAnotherPackage,
  companySubscriptionCreditLedgerId,
  companySubscriptionWithdrawalId,
  companySubscriptionWithdrawalLedgerId,
  computeNextSubscriptionPeriod,
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  isPendingSubscriptionCheckoutExpired,
  resolveEffectiveSubscriptionFeatures,
  resolveEffectiveSubscriptionPaymentStatus,
  resolveEffectiveSubscriptionStatus,
  resolvePremiumCheckoutPriceInCentavos,
  resolvePublishedPackageLimit,
  validateProviderSubscriptionCatalogUpdate,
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
