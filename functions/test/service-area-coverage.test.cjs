const assert = require("node:assert/strict");
const test = require("node:test");

const {
  validateProviderAvailability,
} = require("../lib/provider-availability/validate-provider-availability.js");
const {
  prepareMultiProviderAvailability,
} = require("../lib/bookings/multi-provider-availability-preparation.js");
const {
  validateProviderBusinessProfileUpdate,
} = require("../lib/providers/provider-business-profile-domain.js");

const baseProvider = {
  ownerId: "owner_coverage_01",
  verificationStatus: "approved",
  isActive: true,
  isSuspended: false,
  isDeleted: false,
  providerServiceType: "catering",
  providerCategory: "catering_service",
  serviceCategories: ["catering_service"],
  operatingDays: [
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  ],
  bookingLeadTimeDays: 0,
  minGuestsPerEvent: 20,
  maxGuestsPerEvent: 300,
  maxEventsPerDay: 2,
  serviceAreas: ["Ormoc City, Leyte", "Albuera, Leyte"],
  serviceAreaKeys: ["ormoc-city|leyte", "albuera|leyte"],
};

const baseRequest = {
  providerRequestId: "req_coverage_01",
  type: "catering",
  eventDate: new Date("2027-06-15T00:00:00+08:00"),
  eventTime: "10:00",
  eventEndTime: "14:00",
  guestCount: 80,
  services: [],
};

test("validateProviderAvailability blocks Kananga event for Ormoc/Albuera-only provider", () => {
  const result = validateProviderAvailability({
    providerData: baseProvider,
    request: {...baseRequest, eventLocation: "Kananga, Leyte"},
    existingBookings: [],
    now: new Date("2027-06-01T00:00:00+08:00"),
  });

  assert.equal(result.available, false);
  const issue = result.issues.find((item) => item.code === "OUT_OF_SERVICE_AREA");
  assert.ok(issue);
  assert.match(issue.message, /Kananga, Leyte/);
  assert.match(issue.message, /Ormoc City, Albuera/);
});

test("validateProviderAvailability accepts Kananga when covered directly or via All of Leyte", () => {
  const direct = validateProviderAvailability({
    providerData: {
      ...baseProvider,
      serviceAreas: ["Ormoc City, Leyte", "Kananga, Leyte"],
      serviceAreaKeys: ["ormoc-city|leyte", "kananga|leyte"],
    },
    request: {...baseRequest, eventLocation: "Kananga"},
    existingBookings: [],
    now: new Date("2027-06-01T00:00:00+08:00"),
  });
  assert.equal(direct.available, true);

  const provinceWide = validateProviderAvailability({
    providerData: {
      ...baseProvider,
      serviceAreas: ["leyte"],
      serviceAreaKeys: undefined,
    },
    request: {...baseRequest, eventLocation: "Kananga, Leyte"},
    existingBookings: [],
    now: new Date("2027-06-01T00:00:00+08:00"),
  });
  assert.equal(provinceWide.available, true);
});

test("validateProviderAvailability blocks outside-Leyte location for Leyte providers", () => {
  const result = validateProviderAvailability({
    providerData: {
      ...baseProvider,
      serviceAreas: ["All of Leyte"],
      serviceAreaKeys: ["province:leyte"],
    },
    request: {...baseRequest, eventLocation: "Cebu City, Cebu"},
    existingBookings: [],
    now: new Date("2027-06-01T00:00:00+08:00"),
  });
  assert.equal(result.available, false);
  assert.ok(result.issues.some((item) => item.code === "OUT_OF_SERVICE_AREA"));
});

test("prepareMultiProviderAvailability rejects multi-provider submission with out-of-coverage reason", () => {
  assert.throws(
    () =>
      prepareMultiProviderAvailability({
        now: new Date("2027-06-01T00:00:00+08:00"),
        candidates: [
          {
            providerId: "provider_serving",
            providerData: {
              ...baseProvider,
              serviceAreas: ["All of Leyte"],
              serviceAreaKeys: ["province:leyte"],
            },
            request: {
              ...baseRequest,
              providerRequestId: "req_1",
              eventLocation: "Kananga, Leyte",
            },
            existingBookings: [],
          },
          {
            providerId: "provider_ormoc_only",
            providerData: baseProvider,
            request: {
              ...baseRequest,
              providerRequestId: "req_2",
              eventLocation: "Kananga, Leyte",
            },
            existingBookings: [],
          },
        ],
      }),
    (error) =>
      error.code === "failed-precondition" &&
      error.details?.reason === "provider-out-of-service-area" &&
      error.details?.providerId === "provider_ormoc_only" &&
      /Kananga, Leyte/.test(error.message),
  );
});

test("business profile update accepts canonical Leyte serviceAreas and rejects unknown places", () => {
  const updated = validateProviderBusinessProfileUpdate({
    serviceAreas: ["Ormoc City", "Kananga"],
  });
  assert.deepEqual(updated.serviceAreas, ["Ormoc City, Leyte", "Kananga, Leyte"]);
  assert.deepEqual(updated.serviceAreaKeys, ["ormoc-city|leyte", "kananga|leyte"]);
  assert.equal(updated.serviceAreaScope, "municipality");

  const provinceUpdate = validateProviderBusinessProfileUpdate({
    serviceAreas: ["leyte"],
  });
  assert.deepEqual(provinceUpdate.serviceAreas, ["All of Leyte"]);
  assert.deepEqual(provinceUpdate.serviceAreaKeys, ["province:leyte"]);
  assert.equal(provinceUpdate.serviceAreaScope, "province");

  assert.throws(
    () => validateProviderBusinessProfileUpdate({serviceAreas: ["Mars"]}),
    (error) => error.code === "invalid-argument",
  );
});
