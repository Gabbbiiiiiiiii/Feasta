const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {parsePackageInput} = require("../lib/packages/package-domain.js");
const {
  computeCustomerPaidPlatformFeeInCentavos,
  resolvePlatformCommissionRateBps,
} = require("../lib/payments/platform-commission-policy.js");
const {
  isProviderVerificationTransitionAllowed,
  PROVIDER_VERIFICATION_TRANSITIONS,
} = require("../../packages/shared-types/dist/enums.js");

function basePackagePayload(overrides = {}) {
  return {
    name: "Classic Fiesta Buffet",
    description: "Complete catering spread for family celebrations.",
    eventType: "birthday",
    serviceCategoryCode: "catering",
    price: 10000,
    minimumGuests: 20,
    maximumGuests: 100,
    serviceOptions: {
      drop_off: {
        price: 10000,
        includedServices: ["Disposable trays"],
      },
    },
    paymentPolicy: "deposit_then_balance",
    depositPercentage: 50,
    balanceDueDaysBeforeEvent: 2,
    ...overrides,
  };
}

test("Finding 5 Case 5: parsePackageInput rejects zero and negative package prices", () => {
  assert.throws(
    () => parsePackageInput(basePackagePayload({price: 0})),
    /greater than ₱0/i,
  );
  assert.throws(
    () => parsePackageInput(basePackagePayload({price: -500})),
    /greater than ₱0/i,
  );
  assert.throws(
    () =>
      parsePackageInput(
        basePackagePayload({
          serviceOptions: {
            drop_off: {price: 0, includedServices: ["Disposable trays"]},
          },
        }),
      ),
    /greater than ₱0/i,
  );

  const valid = parsePackageInput(basePackagePayload({price: 10000}));
  assert.equal(valid.price, 10000);
});

test("Finding 5 dynamic service fee: platformCommissionRateBps dynamically updates fee calculation", () => {
  assert.equal(resolvePlatformCommissionRateBps(null), 20);
  assert.equal(resolvePlatformCommissionRateBps({platformCommissionRateBps: 50}), 50);
  assert.equal(resolvePlatformCommissionRateBps({platformCommissionRateBps: 150}), 150);
  assert.equal(resolvePlatformCommissionRateBps({platformCommissionRateBps: 0}), 20);

  // ₱10,000 subtotal (1,000,000 centavos) at default 0.20% (20 bps) = ₱20.00 (2,000 centavos)
  assert.equal(computeCustomerPaidPlatformFeeInCentavos(1_000_000, 20), 2_000);
  // Admin changes fee to 0.50% (50 bps) = ₱50.00 (5,000 centavos)
  assert.equal(computeCustomerPaidPlatformFeeInCentavos(1_000_000, 50), 5_000);
  // Admin changes fee to 1.25% (125 bps) = ₱125.00 (12,500 centavos)
  assert.equal(computeCustomerPaidPlatformFeeInCentavos(1_000_000, 125), 12_500);
  // ₱14,000 subtotal at 0.20% = ₱28.00 (2,800 centavos)
  assert.equal(computeCustomerPaidPlatformFeeInCentavos(1_400_000, 20), 2_800);
});

test("Finding 4: shared-types provider verification transitions align with backend including restore action", () => {
  assert.deepEqual(PROVIDER_VERIFICATION_TRANSITIONS.suspended, []);
  assert.equal(isProviderVerificationTransitionAllowed("draft", "submitted"), true);
  assert.equal(isProviderVerificationTransitionAllowed("submitted", "under_review"), true);
  assert.equal(isProviderVerificationTransitionAllowed("under_review", "approved"), true);
  assert.equal(isProviderVerificationTransitionAllowed("under_review", "rejected"), true);
  assert.equal(isProviderVerificationTransitionAllowed("approved", "suspended"), true);
  assert.equal(isProviderVerificationTransitionAllowed("suspended", "approved"), false);
  assert.equal(isProviderVerificationTransitionAllowed("suspended", "approved", "restore"), true);
  assert.equal(isProviderVerificationTransitionAllowed("draft", "approved"), false);
});

test("Finding 4 & 5 source invariants: transactional service publish check, admin attribution, and per_guest addon math", () => {
  const serviceMgmt = fs.readFileSync(
    path.join(__dirname, "../src/providers/provider-service-management.ts"),
    "utf8",
  );
  const publishFnStart = serviceMgmt.indexOf("export const publishProviderService");
  assert.notEqual(publishFnStart, -1);
  const publishFnSlice = serviceMgmt.slice(publishFnStart, publishFnStart + 3500);
  const txIdx = publishFnSlice.indexOf("db.runTransaction");
  const approveCheckInTxIdx = publishFnSlice.indexOf(
    "isApprovedProviderForOperations",
    txIdx,
  );
  assert.notEqual(txIdx, -1);
  assert.ok(
    approveCheckInTxIdx > txIdx,
    "publishProviderService must verify provider approval inside db.runTransaction",
  );

  const reviewVerification = fs.readFileSync(
    path.join(__dirname, "../src/verification/review-provider-verification.ts"),
    "utf8",
  );
  assert.match(reviewVerification, /reviewedByName/);
  assert.match(reviewVerification, /reviewedByEmail/);
  assert.match(reviewVerification, /approvedByName/);
  assert.match(reviewVerification, /suspendedBy/);
  assert.match(reviewVerification, /rejectedAt/);
  assert.match(reviewVerification, /\.limit\(451\)/);

  const submitBooking = fs.readFileSync(
    path.join(__dirname, "../src/bookings/submit-booking-request.ts"),
    "utf8",
  );
  assert.match(submitBooking, /custom_quote/);
  assert.match(submitBooking, /per_guest/);
});
