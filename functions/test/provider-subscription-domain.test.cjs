const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  mapCatalog,
  mapEntitlement,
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
