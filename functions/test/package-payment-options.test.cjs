const test = require("node:test");
const assert = require("node:assert/strict");
const {getApps, initializeApp} = require("firebase-admin/app");
if (!getApps().length) initializeApp({projectId: "demo-feasta-test"});
const {Timestamp} = require("firebase-admin/firestore");
const {parseCanonicalPackageWrite, assertStrictPackageGuestRange} = require("../lib/packages/package-domain.js");
const {validatePackageEditorProgress} = require("../lib/packages/package-editor-progress-v2.js");
const {
  buildPackagePaymentTermsSnapshot,
  parsePackagePaymentTermsSnapshot,
} = require("../lib/payments/package-payment-terms.js");
const {buildBookingPaymentPolicySnapshot} = require("../lib/bookings/booking-payment-eligibility-policy.js");
const {
  evaluateSubmissionPaymentEligibility,
  evaluateInitialPaymentEligibility,
  validateInitialPaymentEligibility,
  enforceInitialPaymentEligibility,
} = require("../lib/payments/initial-payment-eligibility.js");
const {
  INITIAL_PAYMENT_DEADLINE_POLICY_VERSION,
  calculateInitialPaymentDeadlineV4,
} = require("../lib/payments/initial-payment-deadline.js");
const {existingAcceptancePlan} = require("../lib/provider-requests/existing-acceptance-plan.js");
const {
  effectiveRemainingBalanceInCentavos,
  parseStoredCustomInitialAmountInCentavos,
  paymentIdForProviderRequestChoice,
  providerPaymentObligationForChoice,
} = require("../lib/payments/payment-obligation.js");
const {
  providerRequestSettlementUpdateForPaymentOutcome,
  resolveProviderRequestSettlement,
} = require("../lib/payments/payment-settlement.js");
const {canonicalPaymentLinkageReason} = require("../lib/payments/payment-lifecycle.js");
const {depositReceivedNotification} = require("../lib/payments/payment-lifecycle-messaging.js");
const {settledDepositRefundEvidence} = require("../lib/refunds/system-balance-deadline-refund.js");
const {isPublishablePackageV2} = require("@feasta/shared-types/customer-package-v2");

function basePackageWrite(overrides = {}) {
  return {
    name: "Fiesta Package",
    description: "Complete fiesta catering package for celebrations.",
    eventType: "birthday",
    serviceCategoryCode: "catering_service",
    price: 500,
    serviceOptions: {
      drop_off: {price: 500, includedServices: ["Delivery"]},
    },
    themeOptions: [],
    paymentPolicy: "full_payment",
    depositPercentage: 100,
    minimumGuests: 20,
    maximumGuests: 100,
    imageUrl: "",
    imageUrls: [],
    foodInclusions: ["Main: Roasted Chicken"],
    decorInclusions: [],
    furnitureInclusions: [],
    serviceInclusions: [],
    ...overrides,
  };
}

function depositPolicy() {
  return buildBookingPaymentPolicySnapshot({
    platformSettings: null,
    serviceCategoryCode: "catering_service",
    serviceCategory: {bookingPolicy: {payment: {depositAllowed: true, depositMinimumNoticeHours: 72}}},
    packageId: "pkg_catering",
    packageData: {},
  });
}

test("parseCanonicalPackageWrite supports Full Payment only, Down Payment only, and Both", () => {
  const fullOnly = parseCanonicalPackageWrite(basePackageWrite({
    paymentPolicy: "full_payment",
    depositPercentage: 100,
  }));
  assert.equal(fullOnly.paymentPolicy, "full_payment");
  assert.equal(fullOnly.fullPaymentAllowed, undefined);
  assert.equal(fullOnly.depositPercentage, 100);

  const downOnly = parseCanonicalPackageWrite(basePackageWrite({
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: false,
    depositPercentage: 30,
  }));
  assert.equal(downOnly.paymentPolicy, "deposit_then_balance");
  assert.equal(downOnly.fullPaymentAllowed, false);
  assert.equal(downOnly.depositPercentage, 30);

  const both = parseCanonicalPackageWrite(basePackageWrite({
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: true,
    depositPercentage: 30,
  }));
  assert.equal(both.paymentPolicy, "deposit_then_balance");
  assert.equal(both.fullPaymentAllowed, true);
  assert.equal(both.depositPercentage, 30);

  // Reject contradictory or malformed fullPaymentAllowed values.
  assert.throws(
    () => parseCanonicalPackageWrite(basePackageWrite({
      paymentPolicy: "full_payment",
      fullPaymentAllowed: false,
      depositPercentage: 100,
    })),
    {code: "invalid-argument"},
  );
  assert.throws(
    () => parseCanonicalPackageWrite(basePackageWrite({
      paymentPolicy: "deposit_then_balance",
      fullPaymentAllowed: "false",
      depositPercentage: 30,
    })),
    {code: "invalid-argument"},
  );
});

test("buildPackagePaymentTermsSnapshot and parsePackagePaymentTermsSnapshot preserve fullPaymentAllowed", () => {
  const downOnlySnap = buildPackagePaymentTermsSnapshot({
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: false,
    depositPercentage: 30,
    downPaymentPercentage: 30,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: 24,
    paymentTermsSchemaVersion: 2,
  });
  assert.equal(downOnlySnap.paymentPolicy, "deposit_then_balance");
  assert.equal(downOnlySnap.fullPaymentAllowed, false);
  assert.deepEqual(parsePackagePaymentTermsSnapshot(downOnlySnap), downOnlySnap);

  const bothSnap = buildPackagePaymentTermsSnapshot({
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: true,
    depositPercentage: 30,
    downPaymentPercentage: 30,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: 24,
    paymentTermsSchemaVersion: 2,
  });
  assert.equal(bothSnap.fullPaymentAllowed, true);

  const fullSnap = buildPackagePaymentTermsSnapshot({
    paymentPolicy: "full_payment",
    depositPercentage: 100,
    downPaymentPercentage: 100,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: null,
    paymentTermsSchemaVersion: 2,
  });
  assert.equal(fullSnap.fullPaymentAllowed, undefined);

  // Reject contradictory snapshot where full_payment claims fullPaymentAllowed: false.
  assert.throws(
    () => parsePackagePaymentTermsSnapshot({...fullSnap, fullPaymentAllowed: false}),
    {code: "failed-precondition"},
  );
});

test("Down Payment only freezes mode minimum_only >= 72h and falls back to full_only under 72h", () => {
  const policy = depositPolicy();
  const downOnlyTerms = {
    schemaVersion: 2,
    source: "canonical_package",
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: false,
    depositRateBps: 3000,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: 24,
    usesLegacyPaymentTerms: false,
  };
  const bothTerms = {...downOnlyTerms, fullPaymentAllowed: true};

  const eventDate = new Date("2027-06-20T00:00:00+08:00");
  const eligible = evaluateSubmissionPaymentEligibility({
    eventDate,
    eventTime: "18:00",
    submissionTime: new Date("2027-06-10T10:00:00+08:00"),
    packagePaymentTerms: downOnlyTerms,
    bookingPaymentPolicySnapshot: policy,
  });
  assert.equal(eligible.mode, "minimum_only");
  assert.equal(eligible.depositEligible, true);
  assert.equal(eligible.reason, "deposit_eligible");

  const shortNotice = evaluateSubmissionPaymentEligibility({
    eventDate,
    eventTime: "18:00",
    submissionTime: new Date("2027-06-18T10:00:00+08:00"),
    packagePaymentTerms: downOnlyTerms,
    bookingPaymentPolicySnapshot: policy,
  });
  assert.equal(shortNotice.mode, "full_only");
  assert.equal(shortNotice.depositEligible, false);
  assert.equal(shortNotice.reason, "short_notice");

  const bothEligible = evaluateSubmissionPaymentEligibility({
    eventDate,
    eventTime: "18:00",
    submissionTime: new Date("2027-06-10T10:00:00+08:00"),
    packagePaymentTerms: bothTerms,
    bookingPaymentPolicySnapshot: policy,
  });
  assert.equal(bothEligible.mode, "minimum_or_full");
  assert.equal(bothEligible.depositEligible, true);

  // Acceptance-time evaluator also respects fullPaymentAllowed: false.
  const acceptanceEligible = evaluateInitialPaymentEligibility({
    eventDate,
    eventTime: "18:00",
    acceptanceTime: new Date("2027-06-10T10:00:00+08:00"),
    packagePaymentTerms: downOnlyTerms,
    bookingPaymentPolicySnapshot: policy,
  });
  assert.equal(acceptanceEligible.mode, "minimum_only");
});

test("enforceInitialPaymentEligibility blocks full choice on minimum_only while validateInitialPaymentEligibility and existingAcceptancePlan pass", () => {
  const policy = depositPolicy();
  const submittedAt = new Date("2027-06-10T10:00:00+08:00");
  const acceptedAt = new Date("2027-06-11T10:00:00+08:00");
  const eventDate = new Date("2027-06-20T00:00:00+08:00");
  const downOnlyTerms = {
    schemaVersion: 2,
    source: "canonical_package",
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: false,
    depositRateBps: 3000,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: 24,
    usesLegacyPaymentTerms: false,
  };
  const eligibility = evaluateSubmissionPaymentEligibility({
    eventDate,
    eventTime: "18:00",
    submissionTime: submittedAt,
    packagePaymentTerms: downOnlyTerms,
    bookingPaymentPolicySnapshot: policy,
  });
  const deadlineAt = calculateInitialPaymentDeadlineV4({
    acceptedAt,
    eventStartAt: eligibility.eventStartAt,
  });
  const storedRequest = {
    status: "accepted",
    providerOwnerId: "owner_1",
    acceptedAt: Timestamp.fromDate(acceptedAt),
    financialSnapshotCapturedAt: Timestamp.fromDate(acceptedAt),
    eventDate: Timestamp.fromDate(eventDate),
    eventTime: "18:00",
    eventStartAt: Timestamp.fromDate(eligibility.eventStartAt),
    amount: 1000,
    downPaymentAmount: 300,
    remainingBalance: 700,
    paymentStatus: "unpaid",
    initialPaymentDeadlinePolicyVersion: INITIAL_PAYMENT_DEADLINE_POLICY_VERSION,
    initialPaymentDeadlineAt: Timestamp.fromDate(deadlineAt),
    expiresAt: Timestamp.fromDate(deadlineAt),
    initialPaymentEligibilitySchemaVersion: 2,
    bookingPaymentPolicySnapshot: policy,
    initialPaymentEligibility: {
      ...eligibility,
      submittedAt: Timestamp.fromDate(eligibility.submittedAt),
      evaluatedAt: Timestamp.fromDate(eligibility.evaluatedAt),
      eventStartAt: Timestamp.fromDate(eligibility.eventStartAt),
    },
    financialSnapshot: {
      schemaVersion: 1,
      currency: "PHP",
      grossAmountInCentavos: 100_000,
      requiredUpfrontAmountInCentavos: 30_000,
      remainingBalanceInCentavos: 70_000,
      packagePaymentTerms: downOnlyTerms,
    },
  };

  const validated = validateInitialPaymentEligibility(storedRequest);
  assert.deepEqual(validated, {
    mode: "minimum_only",
    reason: "deposit_eligible",
    arrangedAccepted: false,
  });

  assert.doesNotThrow(() => enforceInitialPaymentEligibility(storedRequest, "minimum"));
  assert.doesNotThrow(() => enforceInitialPaymentEligibility(storedRequest, "remaining_balance"));
  assert.throws(
    () => enforceInitialPaymentEligibility(storedRequest, "full"),
    (error) => error.code === "failed-precondition" &&
      error.details?.reason === "full_payment_not_available_for_booking",
  );

  // Provider acceptance retry / expiration path must not fail when mode is minimum_only.
  const plan = existingAcceptancePlan(storedRequest, new Date("2027-06-11T12:00:00+08:00"));
  assert.equal(plan.expiresAt.toMillis(), deadlineAt.getTime());
});

test("editor progress and V2 publishability accept valid fullPaymentAllowed combinations and reject contradictions", () => {
  const progress = validatePackageEditorProgress(
    {paymentPolicy: "deposit_then_balance", fullPaymentAllowed: false, depositPercentageText: "30"},
    {maxSpecificOccasions: 10, maxThemeImages: 4},
  );
  assert.equal(progress.paymentPolicy, "deposit_then_balance");
  assert.equal(progress.fullPaymentAllowed, false);

  assert.throws(() => validatePackageEditorProgress(
    {paymentPolicy: "deposit_then_balance", fullPaymentAllowed: "yes"},
    {maxSpecificOccasions: 10, maxThemeImages: 4},
  ));

  const basePublishable = {
    sharedContractVersion: 2,
    offerSchemaVersion: 2,
    occasionSchemaVersion: 2,
    offerStructure: "fixed",
    name: "Fiesta Package",
    description: "Complete fiesta catering package for celebrations.",
    foodInclusions: ["Main: Roasted Chicken"],
    paymentTermsSchemaVersion: 2,
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: false,
    depositPercentage: 30,
    balanceDueHoursBeforeEvent: 24,
    balanceDueDaysBeforeEvent: null,
    imageUrl: "",
    imageUrls: [],
    themeOptions: [],
  };

  assert.equal(isPublishablePackageV2(basePublishable, 4), true);
  assert.equal(isPublishablePackageV2({...basePublishable, fullPaymentAllowed: true}, 4), true);
  assert.equal(isPublishablePackageV2({
    ...basePublishable,
    paymentPolicy: "full_payment",
    fullPaymentAllowed: undefined,
    depositPercentage: 100,
    balanceDueHoursBeforeEvent: null,
  }, 4), true);
  assert.equal(isPublishablePackageV2({
    ...basePublishable,
    paymentPolicy: "full_payment",
    fullPaymentAllowed: false,
    depositPercentage: 100,
    balanceDueHoursBeforeEvent: null,
  }, 4), false);
});

test("assertStrictPackageGuestRange rejects equal or inverted minimum/maximum guests", () => {
  assert.doesNotThrow(() => assertStrictPackageGuestRange({minimumGuests: 20, maximumGuests: 21}));
  assert.doesNotThrow(() => assertStrictPackageGuestRange({minimumGuests: 399, maximumGuests: 400}));
  assert.throws(
    () => assertStrictPackageGuestRange({minimumGuests: 20, maximumGuests: 20}),
    {code: "invalid-argument", message: "Maximum guests must be greater than minimum guests."},
  );
  assert.throws(
    () => assertStrictPackageGuestRange({minimumGuests: 400, maximumGuests: 25}),
    {code: "invalid-argument", message: "Maximum guests must be greater than minimum guests."},
  );
});

test("customAmountAllowed is validated on package writes, snapshots, V2 publishability, and eligibility", () => {
  const withCustom = parseCanonicalPackageWrite(basePackageWrite({
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: true,
    customAmountAllowed: true,
    depositPercentage: 30,
  }));
  assert.equal(withCustom.customAmountAllowed, true);

  assert.throws(
    () => parseCanonicalPackageWrite(basePackageWrite({
      paymentPolicy: "full_payment",
      customAmountAllowed: true,
      depositPercentage: 100,
    })),
    {code: "invalid-argument"},
  );
  assert.throws(
    () => parseCanonicalPackageWrite(basePackageWrite({
      paymentPolicy: "deposit_then_balance",
      customAmountAllowed: "yes",
      depositPercentage: 30,
    })),
    {code: "invalid-argument"},
  );

  const snap = buildPackagePaymentTermsSnapshot({
    paymentPolicy: "deposit_then_balance",
    fullPaymentAllowed: false,
    customAmountAllowed: true,
    depositPercentage: 30,
    downPaymentPercentage: 30,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: 24,
    paymentTermsSchemaVersion: 2,
  });
  assert.equal(snap.customAmountAllowed, true);
  assert.deepEqual(parsePackagePaymentTermsSnapshot(snap), snap);

  assert.throws(
    () => parsePackagePaymentTermsSnapshot({
      schemaVersion: 2,
      source: "canonical_package",
      paymentPolicy: "full_payment",
      customAmountAllowed: true,
      depositRateBps: 10_000,
      balanceDueDaysBeforeEvent: null,
      balanceDueHoursBeforeEvent: null,
      usesLegacyPaymentTerms: false,
    }),
    {code: "failed-precondition"},
  );

  const progress = validatePackageEditorProgress(
    {
      paymentPolicy: "deposit_then_balance",
      fullPaymentAllowed: false,
      customAmountAllowed: true,
      depositPercentageText: "30",
    },
    {maxSpecificOccasions: 10, maxThemeImages: 4},
  );
  assert.equal(progress.customAmountAllowed, true);

  // When customAmountAllowed is true on a minimum_only package, full choice is allowed via custom amount.
  const policy = depositPolicy();
  const submittedAt = new Date("2027-06-10T10:00:00+08:00");
  const eventDate = new Date("2027-06-20T00:00:00+08:00");
  const eligibility = evaluateSubmissionPaymentEligibility({
    eventDate,
    eventTime: "18:00",
    submissionTime: submittedAt,
    packagePaymentTerms: snap,
    bookingPaymentPolicySnapshot: policy,
  });
  const storedRequest = {
    initialPaymentEligibilitySchemaVersion: 3,
    bookingPaymentPolicySnapshot: policy,
    initialPaymentEligibility: {
      ...eligibility,
      submittedAt: Timestamp.fromDate(eligibility.submittedAt),
      evaluatedAt: Timestamp.fromDate(eligibility.evaluatedAt),
      eventStartAt: Timestamp.fromDate(eligibility.eventStartAt),
    },
    financialSnapshot: {
      schemaVersion: 1,
      currency: "PHP",
      grossAmountInCentavos: 100_000,
      requiredUpfrontAmountInCentavos: 30_000,
      remainingBalanceInCentavos: 70_000,
      packagePaymentTerms: snap,
    },
  };
  assert.throws(
    () => enforceInitialPaymentEligibility(storedRequest, "full"),
    {code: "failed-precondition"},
  );
  assert.doesNotThrow(
    () => enforceInitialPaymentEligibility(storedRequest, "full", {viaCustomAmount: true}),
  );
});

test("custom initial payment between deposit and full reconciles obligations, linkage, settlement, notifications, and refunds", () => {
  const providerRequestId = "req_custom_pay_001";
  const mainEventId = "evt_custom_pay_001";
  const customerId = "cust_001";
  const providerId = "prov_001";
  const initialPaymentId = paymentIdForProviderRequestChoice(providerRequestId, "minimum");
  const balancePaymentId = paymentIdForProviderRequestChoice(providerRequestId, "remaining_balance");
  const now = Timestamp.fromDate(new Date("2027-06-11T10:00:00Z"));
  const dueAt = Timestamp.fromDate(new Date("2027-06-19T10:00:00Z"));

  const financialSnapshot = {
    schemaVersion: 1,
    currency: "PHP",
    grossAmountInCentavos: 100_000,
    requiredUpfrontAmountInCentavos: 30_000,
    remainingBalanceInCentavos: 70_000,
    packagePaymentTerms: {
      schemaVersion: 2,
      source: "canonical_package",
      paymentPolicy: "deposit_then_balance",
      fullPaymentAllowed: true,
      customAmountAllowed: true,
      depositRateBps: 3000,
      balanceDueDaysBeforeEvent: null,
      balanceDueHoursBeforeEvent: 24,
      usesLegacyPaymentTerms: false,
    },
  };

  // Bounds enforcement on obligation/stored custom amount
  assert.throws(
    () => providerPaymentObligationForChoice({
      financialSnapshot,
      paymentChoice: "minimum",
      customInitialAmountInCentavos: 29_999,
    }),
    {code: "failed-precondition"},
  );
  assert.throws(
    () => providerPaymentObligationForChoice({
      financialSnapshot,
      paymentChoice: "minimum",
      customInitialAmountInCentavos: 100_000,
    }),
    {code: "failed-precondition"},
  );

  const customInitial = 60_000;
  const initialObligation = providerPaymentObligationForChoice({
    financialSnapshot,
    paymentChoice: "minimum",
    customInitialAmountInCentavos: customInitial,
  });
  const balanceObligation = providerPaymentObligationForChoice({
    financialSnapshot,
    paymentChoice: "remaining_balance",
    customInitialAmountInCentavos: customInitial,
  });
  assert.equal(initialObligation.amountInCentavos, 60_000);
  assert.equal(balanceObligation.amountInCentavos, 40_000);

  const mainEvent = {
    mainEventId,
    bookingId: mainEventId,
    customerId,
    providerId,
    providerRequestIds: [providerRequestId],
    status: "confirmed",
  };
  const baseRequest = {
    providerRequestId,
    mainEventId,
    bookingId: mainEventId,
    customerId,
    providerId,
    amount: 1000,
    downPaymentAmount: 300,
    remainingBalance: 700,
    status: "confirmed",
    paymentStatus: "paid",
    paymentId: initialPaymentId,
    initialPaymentChoice: "minimum",
    initialPaymentId,
    customInitialAmountInCentavos: customInitial,
    remainingBalancePaymentId: null,
    remainingBalanceDueAt: dueAt,
    settlementSchemaVersion: 1,
    settlementStatus: "deposit_settled",
    grossSettledAmountInCentavos: 60_000,
    outstandingAmountInCentavos: 40_000,
    financialSnapshot,
  };

  assert.equal(parseStoredCustomInitialAmountInCentavos(baseRequest), 60_000);
  assert.equal(effectiveRemainingBalanceInCentavos(baseRequest), 40_000);

  const initialPayment = {
    paymentId: initialPaymentId,
    providerRequestId,
    mainEventId,
    bookingId: mainEventId,
    customerId,
    providerId,
    amount: 600,
    amountInCentavos: 60_000,
    currency: "PHP",
    obligationSchemaVersion: 1,
    paymentChoice: "minimum",
    obligationKey: "initial_minimum",
    obligationKind: "initial",
    paymentType: "provider_down_payment",
    gateway: "paymongo",
    status: "paid",
    paidAt: now,
    paymongoResourceId: "pay_custom_001",
  };

  assert.equal(
    canonicalPaymentLinkageReason({
      paymentId: initialPaymentId,
      providerRequestId,
      mainEventId,
      customerId,
      providerId,
      payment: initialPayment,
      providerRequest: baseRequest,
      mainEvent,
    }),
    null,
  );

  // Settlement update on initial paid -> 60_000 settled, 40_000 outstanding
  const initialUpdate = providerRequestSettlementUpdateForPaymentOutcome({
    providerRequestId,
    providerRequest: baseRequest,
    paymentId: initialPaymentId,
    paymentStatus: "paid",
    timestamp: now,
  });
  assert.equal(initialUpdate.settlementStatus, "deposit_settled");
  assert.equal(initialUpdate.grossSettledAmountInCentavos, 60_000);
  assert.equal(initialUpdate.outstandingAmountInCentavos, 40_000);

  // Deposit received notification uses the adjusted 40_000 remaining balance
  const notif = depositReceivedNotification({
    status: "paid",
    paymentChoice: "minimum",
    providerRequest: baseRequest,
    settlementUpdate: initialUpdate,
  });
  assert.ok(notif);
  assert.match(notif.message, /400\.00/u);

  const depositSettlement = resolveProviderRequestSettlement({
    providerRequestId,
    providerRequest: baseRequest,
    payments: [{id: initialPaymentId, data: initialPayment}],
  });
  assert.equal(depositSettlement.status, "deposit_settled");
  assert.equal(depositSettlement.grossSettledAmountInCentavos, 60_000);
  assert.equal(depositSettlement.outstandingAmountInCentavos, 40_000);

  // System balance-deadline refund evidence reflects the actual 60_000 paid deposit
  const refundEvidence = settledDepositRefundEvidence({
    providerRequestId,
    providerRequest: baseRequest,
    paymentSet: {
      mode: "p5",
      plan: {
        mode: "p5",
        paymentIds: [initialPaymentId],
        initialPaymentId,
        remainingBalancePaymentId: null,
        currentPaymentId: initialPaymentId,
      },
      currentPaymentId: initialPaymentId,
      payments: [{id: initialPaymentId, data: initialPayment}],
      settlement: depositSettlement,
    },
  });
  assert.equal(refundEvidence.amountInCentavos, 60_000);

  // Remaining balance payment of 40_000 completes settlement to 100_000
  const balancePayment = {
    paymentId: balancePaymentId,
    providerRequestId,
    mainEventId,
    bookingId: mainEventId,
    customerId,
    providerId,
    amount: 400,
    amountInCentavos: 40_000,
    currency: "PHP",
    obligationSchemaVersion: 1,
    paymentChoice: "remaining_balance",
    obligationKey: "remaining_balance",
    obligationKind: "balance",
    paymentType: "provider_balance",
    gateway: "paymongo",
    status: "paid",
    paidAt: now,
  };
  const withBalanceRequest = {
    ...baseRequest,
    remainingBalancePaymentId: balancePaymentId,
    paymentId: balancePaymentId,
  };
  assert.equal(
    canonicalPaymentLinkageReason({
      paymentId: balancePaymentId,
      providerRequestId,
      mainEventId,
      customerId,
      providerId,
      payment: balancePayment,
      providerRequest: withBalanceRequest,
      mainEvent,
    }),
    null,
  );
  const finalSettlement = resolveProviderRequestSettlement({
    providerRequestId,
    providerRequest: withBalanceRequest,
    payments: [
      {id: initialPaymentId, data: initialPayment},
      {id: balancePaymentId, data: balancePayment},
    ],
  });
  assert.equal(finalSettlement.status, "fully_settled");
  assert.equal(finalSettlement.grossSettledAmountInCentavos, 100_000);
  assert.equal(finalSettlement.outstandingAmountInCentavos, 0);

  // Direct off-platform balance settlement of 40_000 also fully settles
  const directSettlement = resolveProviderRequestSettlement({
    providerRequestId,
    providerRequest: {
      ...baseRequest,
      directRemainingBalanceSettlement: {
        schemaVersion: 1,
        amountInCentavos: 40_000,
        currency: "PHP",
        paymentMethod: "cash",
        note: "Paid at venue",
        recordedByUid: "owner_1",
        recordedByRole: "provider",
        recordedAt: now,
        offPlatform: true,
      },
    },
    payments: [{id: initialPaymentId, data: initialPayment}],
  });
  assert.equal(directSettlement.status, "fully_settled");
  assert.equal(directSettlement.grossSettledAmountInCentavos, 100_000);
  assert.equal(directSettlement.outstandingAmountInCentavos, 0);
});
