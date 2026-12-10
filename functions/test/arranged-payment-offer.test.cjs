const test = require("node:test");
const assert = require("node:assert/strict");
const {getApps, initializeApp} = require("firebase-admin/app");
const {Timestamp} = require("firebase-admin/firestore");
if (!getApps().length) initializeApp({projectId: "demo-arranged-payment-offline"});

const {
  isFlexibleArrangedBalance,
  makeArrangedPaymentOffer,
  makeArrangedPaymentOfferV2,
  parseArrangedPaymentOffer,
  requireArrangedPaymentEligibility,
  resolveRequestArrangedFeeBreakdown,
} = require("../lib/provider-requests/arranged-payment-offer.js");
const {
  bookingPolicyTimingV3,
  bookingPolicyV3Evidence,
  effectiveBookingStageV3,
  frozenBookingPolicyTimingV3,
} = require("../lib/bookings/booking-policy-v3.js");
const {
  buildBookingPaymentPolicySnapshot,
} = require("../lib/bookings/booking-payment-eligibility-policy.js");
const {
  evaluateSubmissionPaymentEligibility,
  enforceInitialPaymentEligibility,
} = require("../lib/payments/initial-payment-eligibility.js");
const {
  calculateInitialPaymentDeadlineV4,
  originalInitialPaymentDeadline,
  INITIAL_PAYMENT_DEADLINE_POLICY_VERSION,
} = require("../lib/payments/initial-payment-deadline.js");
const {
  existingAcceptancePlan,
} = require("../lib/provider-requests/existing-acceptance-plan.js");
const {
  initialExpirationDecision,
} = require("../lib/payments/initial-payment-expiration.js");
const {
  settledDepositRefundEvidence,
} = require("../lib/refunds/system-balance-deadline-refund.js");
const {
  paymentIdForProviderRequestChoice,
} = require("../lib/payments/payment-obligation.js");
const {
  buildProviderRequestFinancialSnapshot,
} = require("../lib/provider-requests/provider-request-financial-snapshot.js");
const {
  buildSuccessfulPaymentFinancialAllocation,
} = require("../lib/payments/financial-ledger-domain.js");
const {
  buildSuccessfulPaymentProviderEarningPlan,
} = require("../lib/provider-finance/provider-earning-domain.js");
const {
  checkoutEligibilityReason,
  webhookLifecycleConflictReason,
} = require("../lib/payments/payment-lifecycle.js");
const {
  balanceEnforcementPaymentOutcomeUpdate,
} = require("../lib/payments/remaining-balance-enforcement-domain.js");
const {
  assertOverdueBalanceActionable,
} = require("../lib/provider-requests/provider-overdue-balance-resolution.js");

const EVENT_START = new Date("2026-10-20T18:00:00+08:00");
const EVENT_DATE = new Date("2026-10-20T00:00:00+08:00");
const SUBMITTED_AT = new Date("2026-10-10T10:00:00+08:00");
const OFFERED_AT = new Date("2026-10-10T12:00:00+08:00");
const ACCEPTED_AT = new Date("2026-10-10T15:00:00+08:00");
const STANDARD_TIMING = bookingPolicyTimingV3(EVENT_START);
const POLICY_ALLOWED = buildBookingPaymentPolicySnapshot({
  platformSettings: null,
  serviceCategoryCode: "catering_service",
  serviceCategory: {},
  packageId: "pkg_catering_1",
  packageData: {},
});

function packageTerms(paymentPolicy = "deposit_then_balance") {
  return {
    schemaVersion: 2,
    source: "canonical_package",
    paymentPolicy,
    depositRateBps: paymentPolicy === "full_payment" ? 10000 : 5000,
    balanceDueDaysBeforeEvent: null,
    balanceDueHoursBeforeEvent: paymentPolicy === "full_payment" ? null : 24,
    usesLegacyPaymentTerms: false,
  };
}

function buildPendingCateringRequest({paymentPolicy = "deposit_then_balance", submittedAt = SUBMITTED_AT} = {}) {
  const terms = packageTerms(paymentPolicy);
  const evaluated = evaluateSubmissionPaymentEligibility({
    eventDate: EVENT_DATE,
    eventTime: "18:00",
    submissionTime: submittedAt,
    packagePaymentTerms: terms,
    bookingPaymentPolicySnapshot: POLICY_ALLOWED,
  });
  return {
    type: "catering",
    packageId: "pkg_catering_1",
    providerOwnerId: "owner_gabriel",
    amount: 30000,
    downPaymentAmount: paymentPolicy === "full_payment" ? 30000 : 15000,
    remainingBalance: paymentPolicy === "full_payment" ? 0 : 15000,
    status: "pending",
    paymentStatus: "unpaid",
    createdAt: Timestamp.fromDate(submittedAt),
    eventDate: Timestamp.fromDate(EVENT_DATE),
    eventTime: "18:00",
    eventEndTime: "22:00",
    packagePaymentTerms: terms,
    bookingPaymentPolicySnapshot: POLICY_ALLOWED,
    initialPaymentEligibilitySchemaVersion: 3,
    initialPaymentEligibility: {
      ...evaluated,
      evaluatedAt: Timestamp.fromDate(submittedAt),
      submittedAt: Timestamp.fromDate(submittedAt),
      eventStartAt: Timestamp.fromDate(EVENT_START),
    },
    ...bookingPolicyV3Evidence(EVENT_START, Timestamp.fromDate),
    initialPaymentWriteProtocolVersion: 1,
  };
}

function buildAcceptedArrangedRequest({paymentPolicy = "deposit_then_balance", balanceDue = "2026-10-17T18:00"} = {}) {
  const base = buildPendingCateringRequest({paymentPolicy});
  const offer = makeArrangedPaymentOffer({
    grossInCentavos: 3_000_000,
    upfrontInCentavos: 500_000,
    initialDueAt: "2026-10-12T17:00",
    balanceDueAt: balanceDue,
    providerOwnerId: "owner_gabriel",
    now: OFFERED_AT,
    standardBalanceDueAt: STANDARD_TIMING.remainingBalanceDueAt,
  });
  const acceptedOffer = {
    ...offer,
    status: "accepted",
    respondedAt: Timestamp.fromDate(ACCEPTED_AT),
  };
  const financialSnapshot = buildProviderRequestFinancialSnapshot({
    providerId: "prov_gabriel",
    providerOwnerId: "owner_gabriel",
    providerRequest: {
      ...base,
      downPaymentAmount: 5000,
      remainingBalance: 25000,
    },
    platformSettings: null,
    providerTaxProfile: null,
  });
  const arrangedDue = acceptedOffer.balanceDueAt.toDate();
  const arrangedHard = new Date(arrangedDue.getTime() + 24 * 3_600_000);
  return {
    ...base,
    status: "waiting_for_down_payment",
    acceptedAt: Timestamp.fromDate(ACCEPTED_AT),
    financialSnapshotCapturedAt: Timestamp.fromDate(ACCEPTED_AT),
    initialPaymentDeadlinePolicyVersion: INITIAL_PAYMENT_DEADLINE_POLICY_VERSION,
    initialPaymentDeadlineAt: acceptedOffer.initialDueAt,
    expiresAt: acceptedOffer.initialDueAt,
    financialSnapshot,
    arrangedPaymentOffer: acceptedOffer,
    remainingBalanceDueAt: acceptedOffer.balanceDueAt,
    hardPaymentDeadlineAt: Timestamp.fromDate(arrangedHard),
    remainingBalanceGraceEndsAt: Timestamp.fromDate(arrangedHard),
    remainingBalanceNextCheckAt: acceptedOffer.balanceDueAt,
  };
}

test("makeArrangedPaymentOffer validates amounts, Manila deadlines, and 48h cutoff", () => {
  const offer = makeArrangedPaymentOffer({
    grossInCentavos: 3_000_000,
    upfrontInCentavos: 500_000,
    initialDueAt: "2026-10-12T17:00",
    balanceDueAt: "2026-10-18T18:00",
    providerOwnerId: "owner_gabriel",
    now: OFFERED_AT,
    standardBalanceDueAt: STANDARD_TIMING.remainingBalanceDueAt,
  });
  assert.equal(offer.status, "offered");
  assert.equal(offer.upfrontInCentavos, 500_000);
  assert.equal(offer.grossInCentavos, 3_000_000);
  assert.equal(parseArrangedPaymentOffer(offer)?.id, offer.id);

  // Under ₱1 upfront or remaining balance rejected
  assert.throws(() => makeArrangedPaymentOffer({
    grossInCentavos: 3_000_000, upfrontInCentavos: 99,
    initialDueAt: "2026-10-12T17:00", balanceDueAt: "2026-10-18T18:00",
    providerOwnerId: "owner_gabriel", now: OFFERED_AT,
    standardBalanceDueAt: STANDARD_TIMING.remainingBalanceDueAt,
  }), {code: "invalid-argument"});

  assert.throws(() => makeArrangedPaymentOffer({
    grossInCentavos: 3_000_000, upfrontInCentavos: 2_999_950,
    initialDueAt: "2026-10-12T17:00", balanceDueAt: "2026-10-18T18:00",
    providerOwnerId: "owner_gabriel", now: OFFERED_AT,
    standardBalanceDueAt: STANDARD_TIMING.remainingBalanceDueAt,
  }), {code: "invalid-argument"});

  // Balance due after standard T-48h cutoff rejected
  assert.throws(() => makeArrangedPaymentOffer({
    grossInCentavos: 3_000_000, upfrontInCentavos: 500_000,
    initialDueAt: "2026-10-12T17:00", balanceDueAt: "2026-10-18T18:01",
    providerOwnerId: "owner_gabriel", now: OFFERED_AT,
    standardBalanceDueAt: STANDARD_TIMING.remainingBalanceDueAt,
  }), {code: "invalid-argument"});

  // Offering after T-48h cutoff already elapsed fails closed
  assert.throws(() => makeArrangedPaymentOffer({
    grossInCentavos: 3_000_000, upfrontInCentavos: 500_000,
    initialDueAt: "2026-10-19T10:00", balanceDueAt: "2026-10-19T12:00",
    providerOwnerId: "owner_gabriel", now: STANDARD_TIMING.remainingBalanceDueAt,
    standardBalanceDueAt: STANDARD_TIMING.remainingBalanceDueAt,
  }), {code: "failed-precondition"});

  // Withdrawn offer after initialDueAt still parses cleanly (e.g. rejected request)
  const withdrawnLate = {
    ...offer,
    status: "withdrawn",
    respondedAt: Timestamp.fromDate(new Date("2026-10-13T09:00:00+08:00")),
  };
  assert.equal(parseArrangedPaymentOffer(withdrawnLate)?.status, "withdrawn");

  // Accepted offer at/after initialDueAt still fails closed
  const acceptedLate = {
    ...offer,
    status: "accepted",
    respondedAt: offer.initialDueAt,
  };
  assert.throws(() => parseArrangedPaymentOffer(acceptedLate), {code: "failed-precondition"});
});

test("requireArrangedPaymentEligibility allows both Full Payment and Down Payment catering packages without a 72h cutoff", () => {
  assert.doesNotThrow(() => requireArrangedPaymentEligibility(buildPendingCateringRequest({paymentPolicy: "deposit_then_balance"}), true));
  assert.doesNotThrow(() => requireArrangedPaymentEligibility(buildPendingCateringRequest({paymentPolicy: "full_payment"}), true));

  // Short-notice submissions (< 72h) are now eligible when down payments are allowed
  const shortNotice = buildPendingCateringRequest({submittedAt: new Date(STANDARD_TIMING.depositEligibilityCutoffAt.getTime() + 1000)});
  assert.doesNotThrow(() => requireArrangedPaymentEligibility(shortNotice, true));

  // Historical schema v2 requests remain eligible too
  const legacyV2 = {...buildPendingCateringRequest(), initialPaymentEligibilitySchemaVersion: 2};
  assert.doesNotThrow(() => requireArrangedPaymentEligibility(legacyV2, true));

  // Disallowed by policy or non-catering addon still fails closed
  assert.throws(() => requireArrangedPaymentEligibility(buildPendingCateringRequest(), false), {code: "failed-precondition"});
  assert.throws(() => requireArrangedPaymentEligibility({...buildPendingCateringRequest(), type: "addon"}, true), {code: "failed-precondition"});
});

test("accepted arranged payment updates frozen v3 timing, initial deadline, and eligibility for Full Payment and Down Payment packages", () => {
  for (const paymentPolicy of ["deposit_then_balance", "full_payment"]) {
    const req = buildAcceptedArrangedRequest({paymentPolicy, balanceDue: "2026-10-17T18:00"});
    const timing = frozenBookingPolicyTimingV3(req);
    assert.equal(timing.remainingBalanceDueAt.toISOString(), new Date("2026-10-17T18:00:00+08:00").toISOString());
    assert.equal(timing.hardPaymentDeadlineAt.toISOString(), new Date("2026-10-18T18:00:00+08:00").toISOString());
    assert.equal(timing.preparationStartsAt.toISOString(), STANDARD_TIMING.preparationStartsAt.toISOString());

    assert.equal(originalInitialPaymentDeadline(req).toMillis(), req.arrangedPaymentOffer.initialDueAt.toMillis());
    assert.doesNotThrow(() => enforceInitialPaymentEligibility(req, "minimum"));
    assert.doesNotThrow(() => enforceInitialPaymentEligibility(req, "full"));
  }
});

test("unpaid expired arranged booking passes existingAcceptancePlan and is eligible for automatic expiration", () => {
  for (const paymentPolicy of ["deposit_then_balance", "full_payment"]) {
    const req = buildAcceptedArrangedRequest({paymentPolicy});
    const beforeExpiry = new Date(req.arrangedPaymentOffer.initialDueAt.toMillis() - 60_000);
    const afterExpiry = new Date(req.arrangedPaymentOffer.initialDueAt.toMillis() + 60_000);

    assert.equal(
      existingAcceptancePlan({...req, status: "accepted"}, beforeExpiry).expiresAt.toMillis(),
      req.arrangedPaymentOffer.initialDueAt.toMillis(),
    );
    assert.deepEqual(initialExpirationDecision(req, beforeExpiry), {kind: "waiting"});
    const decision = initialExpirationDecision(req, afterExpiry);
    assert.equal(decision.kind, "candidate");
    assert.equal(decision.deadline.toMillis(), req.arrangedPaymentOffer.initialDueAt.toMillis());
  }
});

test("settledDepositRefundEvidence supports accepted arranged payment on Full Payment packages while rejecting unarranged full-payment", () => {
  const providerRequestId = "req_arranged_full_1";
  const minPaymentId = paymentIdForProviderRequestChoice(providerRequestId, "minimum");
  const req = buildAcceptedArrangedRequest({paymentPolicy: "full_payment"});
  const confirmed = {
    ...req,
    status: "confirmed",
    paymentStatus: "paid",
    initialPaymentChoice: "minimum",
    initialPaymentId: minPaymentId,
    paymentId: minPaymentId,
    settlementSchemaVersion: 1,
    settlementStatus: "deposit_settled",
    grossSettledAmountInCentavos: 500_000,
    outstandingAmountInCentavos: 2_500_000,
  };
  const paymentSet = {
    mode: "p5",
    settlement: {
      grossSettledAmountInCentavos: 500_000,
      outstandingAmountInCentavos: 2_500_000,
      settledPaymentIds: [minPaymentId],
    },
    payments: [{
      id: minPaymentId,
      data: {
        status: "paid",
        amountInCentavos: 500_000,
        currency: "PHP",
        paymongoResourceId: "pay_test_arranged_1",
        reconciliationRequired: false,
        refundExecutionLock: null,
        refundAccountingSchemaVersion: 1,
        refundedAmountInCentavos: 0,
        refundReservedAmountInCentavos: 0,
      },
    }],
  };

  const evidence = settledDepositRefundEvidence({providerRequestId, providerRequest: confirmed, paymentSet});
  assert.equal(evidence.amountInCentavos, 500_000);
  assert.equal(evidence.paymentId, minPaymentId);

  // Without an accepted arrangement, full_payment package still fails closed
  assert.throws(() => settledDepositRefundEvidence({
    providerRequestId,
    providerRequest: {...confirmed, arrangedPaymentOffer: null},
    paymentSet,
  }));
});

test("FEASTA deducts commission proportionally as arranged payments settle", () => {
  const req = buildAcceptedArrangedRequest({paymentPolicy: "deposit_then_balance"});
  const firstPayment = buildSuccessfulPaymentFinancialAllocation({
    providerRequest: {...req, grossSettledAmountInCentavos: 0},
    paymentAmountInCentavos: 500_000,
  });
  const secondPayment = buildSuccessfulPaymentFinancialAllocation({
    providerRequest: {...req, grossSettledAmountInCentavos: 500_000},
    paymentAmountInCentavos: 2_500_000,
  });

  assert.ok(firstPayment.commissionAccruedForPaymentInCentavos > 0);
  assert.ok(secondPayment.commissionAccruedForPaymentInCentavos > 0);
  assert.equal(
    firstPayment.commissionAccruedForPaymentInCentavos + secondPayment.commissionAccruedForPaymentInCentavos,
    req.financialSnapshot.platformCommissionTotalInCentavos,
  );
  assert.equal(secondPayment.commissionAccruedAfterInCentavos, req.financialSnapshot.platformCommissionTotalInCentavos);
});

function buildCustomerPaidPendingRequest({
  paymentPolicy = "deposit_then_balance",
  serviceSubtotalInCentavos = 500_000,
  platformFeeInCentavos = 10_000,
  platformCommissionRateBps = 200,
  submittedAt = SUBMITTED_AT,
} = {}) {
  const grossInCentavos = serviceSubtotalInCentavos + platformFeeInCentavos;
  const standardDeposit = paymentPolicy === "full_payment"
    ? grossInCentavos
    : Math.round(serviceSubtotalInCentavos / 2) + platformFeeInCentavos;
  const base = buildPendingCateringRequest({paymentPolicy, submittedAt});
  return {
    ...base,
    amount: grossInCentavos / 100,
    downPaymentAmount: standardDeposit / 100,
    remainingBalance: (grossInCentavos - standardDeposit) / 100,
    serviceSubtotalInCentavos,
    platformFeeInCentavos,
    platformCommissionRateBps,
    platformCommissionModel: "customer_paid_flat_v1",
  };
}

function buildAcceptedArrangedV2Request({
  paymentPolicy = "deposit_then_balance",
  serviceSubtotalInCentavos = 500_000,
  platformFeeInCentavos = 10_000,
  serviceDepositInCentavos = 100_000,
  balanceSchedule = "flexible",
} = {}) {
  const base = buildCustomerPaidPendingRequest({
    paymentPolicy,
    serviceSubtotalInCentavos,
    platformFeeInCentavos,
  });
  const grossInCentavos = serviceSubtotalInCentavos + platformFeeInCentavos;
  const breakdown = resolveRequestArrangedFeeBreakdown(base, grossInCentavos);
  const offer = makeArrangedPaymentOfferV2({
    ...breakdown,
    serviceDepositInCentavos,
    balanceSchedule,
    providerOwnerId: "owner_gabriel",
    now: OFFERED_AT,
    hardPaymentDeadlineAt: STANDARD_TIMING.hardPaymentDeadlineAt,
  });
  const acceptedOffer = {
    ...offer,
    status: "accepted",
    respondedAt: Timestamp.fromDate(ACCEPTED_AT),
  };
  const financialSnapshot = buildProviderRequestFinancialSnapshot({
    providerId: "prov_gabriel",
    providerOwnerId: "owner_gabriel",
    providerRequest: {
      ...base,
      downPaymentAmount: acceptedOffer.upfrontInCentavos / 100,
      remainingBalance: acceptedOffer.remainingBalanceInCentavos / 100,
    },
    platformSettings: null,
    providerTaxProfile: null,
  });
  const deadline = Timestamp.fromDate(
    calculateInitialPaymentDeadlineV4({
      acceptedAt: ACCEPTED_AT,
      eventStartAt: EVENT_START,
      hardDeadlines: [STANDARD_TIMING.hardPaymentDeadlineAt],
    }),
  );
  return {
    ...base,
    status: "waiting_for_down_payment",
    acceptedAt: Timestamp.fromDate(ACCEPTED_AT),
    financialSnapshotCapturedAt: Timestamp.fromDate(ACCEPTED_AT),
    initialPaymentDeadlinePolicyVersion: INITIAL_PAYMENT_DEADLINE_POLICY_VERSION,
    initialPaymentDeadlineAt: deadline,
    expiresAt: deadline,
    financialSnapshot,
    arrangedPaymentOffer: acceptedOffer,
    remainingBalanceNextCheckAt: balanceSchedule === "flexible"
      ? null
      : Timestamp.fromDate(STANDARD_TIMING.remainingBalanceDueAt),
    remainingBalanceStatus: "not_due",
  };
}

test("makeArrangedPaymentOfferV2 computes customer-paid service fee consistently and protects provider earnings", () => {
  // ₱5,000 package + ₱100 FEASTA fee = ₱5,100 total; custom deposit ₱1,000 => ₱1,100 upfront, ₱4,000 balance
  const offer = makeArrangedPaymentOfferV2({
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossInCentavos: 510_000,
    serviceDepositInCentavos: 100_000,
    balanceSchedule: "flexible",
    providerOwnerId: "owner_gabriel",
    now: OFFERED_AT,
    hardPaymentDeadlineAt: STANDARD_TIMING.hardPaymentDeadlineAt,
  });
  assert.equal(offer.schemaVersion, 2);
  assert.equal(offer.serviceDepositInCentavos, 100_000);
  assert.equal(offer.platformFeeInCentavos, 10_000);
  assert.equal(offer.upfrontInCentavos, 110_000);
  assert.equal(offer.remainingBalanceInCentavos, 400_000);
  assert.equal(offer.balanceSchedule, "flexible");
  assert.equal(parseArrangedPaymentOffer(offer)?.id, offer.id);

  // Even a ₱1.00 custom deposit on a ₱100,000 package with ₱2,000 FEASTA fee covers 100% of the fee without crashing earnings
  const minDepositReq = buildAcceptedArrangedV2Request({
    serviceSubtotalInCentavos: 10_000_000,
    platformFeeInCentavos: 200_000,
    serviceDepositInCentavos: 100,
    balanceSchedule: "flexible",
  });
  assert.equal(minDepositReq.arrangedPaymentOffer.upfrontInCentavos, 200_100);
  const firstAllocation = buildSuccessfulPaymentFinancialAllocation({
    providerRequest: {...minDepositReq, grossSettledAmountInCentavos: 0},
    paymentAmountInCentavos: 200_100,
  });
  assert.equal(firstAllocation.commissionAccruedForPaymentInCentavos, 200_000);

  const earningPlan = buildSuccessfulPaymentProviderEarningPlan({
    paymentId: "pay_arranged_v2_1",
    mainEventId: "evt_1",
    providerRequestId: "req_1",
    providerId: "prov_gabriel",
    customerId: "cust_ana",
    settlementRoutingMode: "direct_provider_split_v1",
    timestamp: Timestamp.fromDate(ACCEPTED_AT),
    financialLedgerRecord: {
      schemaVersion: 1,
      entryType: "payment_settled",
      ledgerEntryId: "pay_arranged_v2_1",
      paymentId: "pay_arranged_v2_1",
      mainEventId: "evt_1",
      providerRequestId: "req_1",
      providerId: "prov_gabriel",
      customerId: "cust_ana",
      currency: "PHP",
      grossAmountInCentavos: 200_100,
      commissionAccruedInCentavos: firstAllocation.commissionAccruedForPaymentInCentavos,
      withholdingInCentavos: 0,
      providerVatInCentavos: 0,
      platformVatInCentavos: 0,
    },
  });
  assert.equal(earningPlan.earningRecord.earningAmountInCentavos, 100);

  const secondAllocation = buildSuccessfulPaymentFinancialAllocation({
    providerRequest: {...minDepositReq, grossSettledAmountInCentavos: 200_100},
    paymentAmountInCentavos: 9_999_900,
  });
  assert.equal(secondAllocation.commissionAccruedForPaymentInCentavos, 0);

  // Offering between T-48h and T-24h succeeds; offering at/after T-24h fails closed
  const between48And24 = new Date(STANDARD_TIMING.remainingBalanceDueAt.getTime() + 60 * 60_000);
  assert.doesNotThrow(() => makeArrangedPaymentOfferV2({
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossInCentavos: 510_000,
    serviceDepositInCentavos: 100_000,
    balanceSchedule: "flexible",
    providerOwnerId: "owner_gabriel",
    now: between48And24,
    hardPaymentDeadlineAt: STANDARD_TIMING.hardPaymentDeadlineAt,
  }));
  assert.throws(() => makeArrangedPaymentOfferV2({
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossInCentavos: 510_000,
    serviceDepositInCentavos: 100_000,
    balanceSchedule: "flexible",
    providerOwnerId: "owner_gabriel",
    now: STANDARD_TIMING.hardPaymentDeadlineAt,
    hardPaymentDeadlineAt: STANDARD_TIMING.hardPaymentDeadlineAt,
  }), {code: "failed-precondition"});

  // Sub-peso deposit or sub-peso remaining balance rejected
  assert.throws(() => makeArrangedPaymentOfferV2({
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossInCentavos: 510_000,
    serviceDepositInCentavos: 99,
    balanceSchedule: "flexible",
    providerOwnerId: "owner_gabriel",
    now: OFFERED_AT,
    hardPaymentDeadlineAt: STANDARD_TIMING.hardPaymentDeadlineAt,
  }), {code: "invalid-argument"});
  assert.throws(() => makeArrangedPaymentOfferV2({
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossInCentavos: 510_000,
    serviceDepositInCentavos: 499_950,
    balanceSchedule: "flexible",
    providerOwnerId: "owner_gabriel",
    now: OFFERED_AT,
    hardPaymentDeadlineAt: STANDARD_TIMING.hardPaymentDeadlineAt,
  }), {code: "invalid-argument"});
});

test("accepted arranged payment v2 works for both Down Payment and Full Payment packages and uses standard initial deadline", () => {
  for (const paymentPolicy of ["deposit_then_balance", "full_payment"]) {
    const req = buildAcceptedArrangedV2Request({paymentPolicy, balanceSchedule: "flexible"});
    assert.equal(isFlexibleArrangedBalance(req), true);
    const timing = frozenBookingPolicyTimingV3(req);
    assert.equal(timing.remainingBalanceDueAt.getTime(), STANDARD_TIMING.remainingBalanceDueAt.getTime());
    assert.equal(timing.hardPaymentDeadlineAt.getTime(), STANDARD_TIMING.hardPaymentDeadlineAt.getTime());

    assert.equal(originalInitialPaymentDeadline(req).toMillis(), req.initialPaymentDeadlineAt.toMillis());
    assert.doesNotThrow(() => enforceInitialPaymentEligibility(req, "minimum"));
    assert.doesNotThrow(() => enforceInitialPaymentEligibility(req, "full"));

    const beforeExpiry = new Date(req.initialPaymentDeadlineAt.toMillis() - 60_000);
    const afterExpiry = new Date(req.initialPaymentDeadlineAt.toMillis() + 60_000);
    assert.equal(
      existingAcceptancePlan({...req, status: "accepted"}, beforeExpiry).expiresAt.toMillis(),
      req.initialPaymentDeadlineAt.toMillis(),
    );
    assert.deepEqual(initialExpirationDecision(req, beforeExpiry), {kind: "waiting"});
    assert.equal(initialExpirationDecision(req, afterExpiry).kind, "candidate");
  }
});

test("flexible arranged payment progresses without blocking, allows in-progress online payment, and unlocks anytime direct confirmation", () => {
  const providerRequestId = "req_arranged_flex_1";
  const minPaymentId = paymentIdForProviderRequestChoice(providerRequestId, "minimum");
  const base = buildAcceptedArrangedV2Request({
    paymentPolicy: "deposit_then_balance",
    balanceSchedule: "flexible",
  });
  const depositSettled = {
    ...base,
    providerRequestId,
    mainEventId: "evt_flex_1",
    bookingId: "evt_flex_1",
    customerId: "cust_ana",
    providerId: "prov_gabriel",
    status: "confirmed",
    paymentStatus: "paid",
    initialPaymentChoice: "minimum",
    initialPaymentId: minPaymentId,
    paymentId: minPaymentId,
    settlementSchemaVersion: 1,
    settlementStatus: "deposit_settled",
    grossSettledAmountInCentavos: 110_000,
    outstandingAmountInCentavos: 400_000,
  };

  // Enters Preparation Period at T-24h and Service Started at event start even while balance is unpaid
  assert.equal(
    effectiveBookingStageV3({request: depositSettled, now: STANDARD_TIMING.preparationStartsAt}),
    "preparation_started",
  );
  assert.equal(
    effectiveBookingStageV3({request: depositSettled, now: EVENT_START}),
    "service_started",
  );

  // Online remaining-balance checkout & webhook work while in_progress (for both PayMongo and Sandbox Checkout)
  const inProgress = {...depositSettled, status: "in_progress"};
  assert.equal(
    checkoutEligibilityReason({
      providerRequest: inProgress,
      mainEvent: {status: "in_progress"},
      paymentChoice: "remaining_balance",
    }),
    null,
  );
  assert.equal(
    webhookLifecycleConflictReason({
      providerRequestStatus: "in_progress",
      mainEventStatus: "in_progress",
      nextPaymentStatus: "paid",
      paymentChoice: "remaining_balance",
      allowInProgressBalance: true,
    }),
    null,
  );

  // Online balance settlement immediately marks remainingBalanceStatus paid and wakes completion lifecycle
  const nowStamp = Timestamp.fromDate(EVENT_START);
  const webhookOutcome = balanceEnforcementPaymentOutcomeUpdate({
    request: inProgress,
    settlementUpdate: {settlementStatus: "fully_settled", outstandingAmountInCentavos: 0},
    status: "paid",
    timestamp: nowStamp,
    now: new Date(STANDARD_TIMING.hardPaymentDeadlineAt.getTime() - 3_600_000),
  });
  assert.equal(webhookOutcome.remainingBalanceStatus, "paid");
  assert.equal(webhookOutcome.remainingBalanceNextCheckAt, null);
  assert.equal(webhookOutcome.lifecycleNextTransitionAt, nowStamp);

  // Direct balance confirmation is allowed anytime (before deadline, confirmed or in_progress)
  const beforeDeadline = new Date(STANDARD_TIMING.hardPaymentDeadlineAt.getTime() - 48 * 3_600_000);
  const actionableConfirmed = assertOverdueBalanceActionable(depositSettled, beforeDeadline, {
    allowFlexibleDirect: true,
  });
  assert.equal(actionableConfirmed.remainingBalanceInCentavos, 400_000);
  const actionableInProgress = assertOverdueBalanceActionable(inProgress, EVENT_START, {
    allowFlexibleDirect: true,
  });
  assert.equal(actionableInProgress.remainingBalanceInCentavos, 400_000);

  // Overdue cancellation is rejected for flexible arranged bookings
  assert.throws(
    () => assertOverdueBalanceActionable(depositSettled, EVENT_START),
    {code: "failed-precondition"},
  );
});
