const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  mapCatalog,
  mapEntitlement,
  planSubscriptionReconciliationTransition,
  resolveCheckoutQuote,
} = require(path.join(
  __dirname,
  "../lib/provider-subscription/provider-subscription-domain.js",
));

test("mapCatalog falls back to defaults when Firestore doc is missing", () => {
  const catalog = mapCatalog(undefined);
  assert.equal(catalog.basic.maxPublishedPackages, 5);
  assert.equal(catalog.basic.maxPublishedAddonServices, 5);
  assert.equal(catalog.basic.maxPackageGalleryImages, 8);
  assert.equal(catalog.premium.priceInCentavos, 99_900);
  assert.equal(catalog.premium.introPriceInCentavos, 49_900);
  assert.equal(catalog.premium.maxPackageGalleryImages, 30);
  assert.equal(catalog.premium.discoveryBoostWeight, 100);
  assert.equal(catalog.gracePeriodDays, 7);
});

test("resolveCheckoutQuote prefers intro until used", () => {
  const catalog = mapCatalog(undefined);
  const entitlement = mapEntitlement("prov_1", undefined);
  const quote = resolveCheckoutQuote({catalog, entitlement});
  assert.equal(quote.usingIntro, true);
  assert.equal(quote.amountInCentavos, 49_900);
  assert.equal(quote.alreadyPremium, false);
  assert.equal(quote.planId, "premium");
  assert.equal(quote.isPlanSwitch, false);
});

test("resolveCheckoutQuote uses regular price after intro", () => {
  const catalog = mapCatalog(undefined);
  const entitlement = mapEntitlement("prov_1", {
    tier: "basic",
    status: "active",
    introUsed: true,
  });
  const quote = resolveCheckoutQuote({catalog, entitlement});
  assert.equal(quote.usingIntro, false);
  assert.equal(quote.amountInCentavos, 99_900);
});

test("resolveCheckoutQuote quotes custom paid plan, flags immediate switch, and rejects archived or basic plans", () => {
  const catalog = mapCatalog({
    schemaVersion: 2,
    billingPeriodDays: 30,
    gracePeriodDays: 7,
    plans: [
      {
        planId: "basic",
        name: "Basic",
        tagline: "Essential storefront",
        kind: "free_base",
        status: "active",
        displayOrder: 0,
        isFeatured: false,
        priceInCentavos: 0,
        introPriceInCentavos: null,
        maxPublishedPackages: 5,
        maxPublishedAddonServices: 5,
        maxPackageGalleryImages: 8,
        discoveryBoostWeight: 0,
        analyticsLevel: "basic",
        showVerifiedBadge: false,
      },
      {
        planId: "premium",
        name: "Premium",
        tagline: "Unlimited growth",
        kind: "paid",
        status: "active",
        displayOrder: 1,
        isFeatured: true,
        priceInCentavos: 99_900,
        introPriceInCentavos: 49_900,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 30,
        discoveryBoostWeight: 100,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
      },
      {
        planId: "exclusive",
        name: "Exclusive",
        tagline: "Priority marketplace spotlight",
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
      },
      {
        planId: "old_tier",
        name: "Legacy Tier",
        tagline: "Retired",
        kind: "paid",
        status: "archived",
        displayOrder: 3,
        isFeatured: false,
        priceInCentavos: 69_900,
        introPriceInCentavos: null,
        maxPublishedPackages: 10,
        maxPublishedAddonServices: 10,
        maxPackageGalleryImages: 12,
        discoveryBoostWeight: 40,
        analyticsLevel: "basic",
        showVerifiedBadge: false,
      },
    ],
  });

  // Basic provider selecting Exclusive gets Exclusive's intro price (once per provider)
  const freshEntitlement = mapEntitlement("prov_1", undefined);
  const freshQuote = resolveCheckoutQuote({
    catalog,
    entitlement: freshEntitlement,
    planId: "exclusive",
  });
  assert.equal(freshQuote.planId, "exclusive");
  assert.equal(freshQuote.planName, "Exclusive");
  assert.equal(freshQuote.amountInCentavos, 99_900);
  assert.equal(freshQuote.usingIntro, true);
  assert.equal(freshQuote.isPlanSwitch, false);

  // Active Premium provider switching immediately to Exclusive gets regular price & isPlanSwitch = true
  const premiumEntitlement = mapEntitlement("prov_2", {
    tier: "premium",
    planId: "premium",
    status: "active",
    introUsed: true,
    currentPeriodEndAt: "2099-01-01T00:00:00.000Z",
  });
  const switchQuote = resolveCheckoutQuote({
    catalog,
    entitlement: premiumEntitlement,
    planId: "exclusive",
  });
  assert.equal(switchQuote.planId, "exclusive");
  assert.equal(switchQuote.amountInCentavos, 199_900);
  assert.equal(switchQuote.usingIntro, false);
  assert.equal(switchQuote.isPlanSwitch, true);

  // Archived plan and basic plan cannot be checked out
  assert.throws(
    () =>
      resolveCheckoutQuote({
        catalog,
        entitlement: freshEntitlement,
        planId: "old_tier",
      }),
    /no longer available/u,
  );
  assert.throws(
    () =>
      resolveCheckoutQuote({
        catalog,
        entitlement: freshEntitlement,
        planId: "basic",
      }),
    /valid paid subscription plan/u,
  );

  // Grace transition preserves custom planId; lapse resets to basic
  const expiredExclusive = mapEntitlement("prov_3", {
    tier: "premium",
    planId: "exclusive",
    status: "active",
    currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
  });
  const gracePlan = planSubscriptionReconciliationTransition({
    catalog,
    entitlement: expiredExclusive,
    nowMs: Date.parse("2026-07-03T00:00:00.000Z"),
  });
  assert.equal(gracePlan.transitionKind, "entered_grace");
  assert.equal(gracePlan.nextPlanId, "exclusive");
  assert.equal(gracePlan.features.discoveryBoostWeight, 250);

  const lapsePlan = planSubscriptionReconciliationTransition({
    catalog,
    entitlement: expiredExclusive,
    nowMs: Date.parse("2026-07-12T00:00:00.000Z"),
  });
  assert.equal(lapsePlan.transitionKind, "lapsed");
  assert.equal(lapsePlan.nextPlanId, "basic");
  assert.equal(lapsePlan.nextTier, "basic");
});
