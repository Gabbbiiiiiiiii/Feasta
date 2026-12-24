import test from "node:test";
import assert from "node:assert/strict";

import {
  LEYTE_PROVINCE_SERVICE_AREA,
  PROVIDER_MUNICIPALITY_SERVICE_AREAS,
  PROVIDER_SERVICE_AREAS,
  canonicalizeProviderServiceAreas,
  evaluateProviderServiceAreaCoverage,
  formatProviderServiceAreasSummary,
  normalizeEventServiceArea,
  normalizeProviderServiceArea,
  providerQueryAreaKeysForEventArea,
} from "../dist/index.js";

test("Leyte service area catalog contains all 43 official cities and municipalities plus All of Leyte", () => {
  assert.equal(PROVIDER_MUNICIPALITY_SERVICE_AREAS.length, 43);
  const cities = PROVIDER_MUNICIPALITY_SERVICE_AREAS.filter((a) => a.kind === "city");
  const municipalities = PROVIDER_MUNICIPALITY_SERVICE_AREAS.filter((a) => a.kind === "municipality");
  assert.equal(cities.length, 3);
  assert.equal(municipalities.length, 40);
  assert.equal(PROVIDER_SERVICE_AREAS.length, 44);
  assert.equal(LEYTE_PROVINCE_SERVICE_AREA.key, "province:leyte");
});

test("disambiguates province-wide Leyte vs Municipality of Leyte and rejects conflicting provinces", () => {
  assert.equal(normalizeProviderServiceArea("leyte")?.key, "province:leyte");
  assert.equal(normalizeProviderServiceArea("All of Leyte")?.key, "province:leyte");
  assert.equal(normalizeProviderServiceArea("Leyte", "Leyte")?.key, "leyte-municipality|leyte");
  assert.equal(normalizeProviderServiceArea("Leyte, Leyte")?.key, "leyte-municipality|leyte");
  assert.equal(normalizeProviderServiceArea("Municipality of Leyte")?.key, "leyte-municipality|leyte");
  assert.equal(normalizeProviderServiceArea("City of Ormoc")?.key, "ormoc-city|leyte");
  assert.equal(normalizeProviderServiceArea("Ormoc City, Eastern Visayas")?.key, "ormoc-city|leyte");
  assert.equal(normalizeProviderServiceArea("Kananga, Leyte, Philippines")?.key, "kananga|leyte");
  assert.equal(normalizeProviderServiceArea("Sta. Fe")?.key, "santa-fe|leyte");
  assert.equal(normalizeProviderServiceArea("Ormoc City, Cebu"), null);
  assert.equal(normalizeProviderServiceArea("Ormoc City", "Cebu"), null);
  assert.equal(normalizeProviderServiceArea("near Ormoc City"), null);
});

test("normalizeEventServiceArea accepts only concrete Leyte cities/municipalities", () => {
  assert.equal(normalizeEventServiceArea("Kananga")?.key, "kananga|leyte");
  assert.equal(normalizeEventServiceArea("Kananga", "Eastern Visayas")?.key, "kananga|leyte");
  assert.equal(normalizeEventServiceArea("Leyte", "Leyte")?.key, "leyte-municipality|leyte");
  assert.equal(normalizeEventServiceArea("All of Leyte"), null);
  assert.equal(normalizeEventServiceArea("leyte"), null);
  assert.equal(normalizeEventServiceArea("Cebu City"), null);
});

test("canonicalizeProviderServiceAreas simplifies province-wide selection and deduplicates municipalities", () => {
  const provinceResult = canonicalizeProviderServiceAreas(["Ormoc City", "leyte"]);
  assert.equal(provinceResult.valid, true);
  assert.equal(provinceResult.scope, "province");
  assert.deepEqual(provinceResult.serviceAreas, ["All of Leyte"]);
  assert.deepEqual(provinceResult.serviceAreaKeys, ["province:leyte"]);

  const muniResult = canonicalizeProviderServiceAreas(["Ormoc City", "City of Ormoc", "Albuera"]);
  assert.equal(muniResult.valid, true);
  assert.equal(muniResult.scope, "municipality");
  assert.deepEqual(muniResult.serviceAreas, ["Ormoc City, Leyte", "Albuera, Leyte"]);
  assert.deepEqual(muniResult.serviceAreaKeys, ["ormoc-city|leyte", "albuera|leyte"]);

  const invalid = canonicalizeProviderServiceAreas(["Ormoc City", "Unknown Place"]);
  assert.equal(invalid.valid, false);
  assert.deepEqual(invalid.unsupported, ["Unknown Place"]);
});

test("evaluateProviderServiceAreaCoverage blocks out-of-coverage Kananga bookings and allows province-wide providers", () => {
  const blocked = evaluateProviderServiceAreaCoverage(
    ["Ormoc City, Leyte", "Albuera, Leyte"],
    "Kananga, Leyte",
  );
  assert.equal(blocked.status, "out_of_coverage");
  assert.equal(blocked.eventArea?.key, "kananga|leyte");

  const coveredByMuni = evaluateProviderServiceAreaCoverage(
    ["Ormoc City, Leyte", "Kananga, Leyte"],
    "Kananga",
  );
  assert.equal(coveredByMuni.status, "covered");
  assert.equal(coveredByMuni.matchedBy, "municipality");

  const coveredByProvince = evaluateProviderServiceAreaCoverage(
    ["leyte"],
    "Kananga, Leyte",
  );
  assert.equal(coveredByProvince.status, "covered");
  assert.equal(coveredByProvince.matchedBy, "province");

  const outsideLeyte = evaluateProviderServiceAreaCoverage(
    ["All of Leyte"],
    "Cebu City, Cebu",
  );
  assert.equal(outsideLeyte.status, "unrecognized_event_area");
});

test("formatProviderServiceAreasSummary and query keys are deterministic", () => {
  assert.equal(formatProviderServiceAreasSummary(["All of Leyte"]), "All of Leyte");
  assert.equal(
    formatProviderServiceAreasSummary(["Ormoc City, Leyte", "Albuera, Leyte", "Kananga, Leyte", "Isabel, Leyte"]),
    "Ormoc City, Albuera, Kananga +1 more",
  );
  const kananga = normalizeEventServiceArea("Kananga");
  assert.ok(kananga);
  assert.deepEqual(providerQueryAreaKeysForEventArea(kananga), [
    "kananga|leyte",
    "province:leyte",
  ]);
});
