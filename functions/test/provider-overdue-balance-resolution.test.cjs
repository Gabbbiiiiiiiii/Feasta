const test = require("node:test");
const assert = require("node:assert/strict");
const {initializeApp, getApps} = require("firebase-admin/app");
if (!getApps().length) initializeApp({projectId: "demo-feasta-overdue-resolution"});
const {Timestamp} = require("firebase-admin/firestore");
const {db} = require("../lib/shared/firestore.js");
const {bookingPolicyV3Evidence} = require("../lib/bookings/booking-policy-v3.js");
const {paymentIdForProviderRequestChoice} = require("../lib/payments/payment-obligation.js");
const {
  resolveProviderRequestSettlement,
  parseDirectRemainingBalanceSettlement,
} = require("../lib/payments/payment-settlement.js");
const {fullySettledPaymentIds} = require("../lib/provider-finance/provider-settlement-management.js");
const {
  assertOverdueBalanceActionable,
  assertNoActiveOnlineBalanceCheckout,
  executeCancelOverdueProviderBooking,
  executeConfirmDirectRemainingBalancePayment,
  PROVIDER_CANCELLED_UNPAID_BALANCE_REASON,
} = require("../lib/provider-requests/provider-overdue-balance-resolution.js");
const {executeProviderBookingLifecycle} = require("../lib/provider-requests/update-provider-booking-lifecycle.js");
const {materializeBookingLifecycleV3} = require("../lib/bookings/booking-lifecycle-v3.js");

const originalDb = {collection: db.collection, runTransaction: db.runTransaction};
const requestId = "req_overdue_1";
const mainEventId = "event_overdue_1";
const providerId = "provider_overdue_1";
const ownerId = "owner_overdue_1";
const customerId = "customer_overdue_1";
const initialPaymentId = paymentIdForProviderRequestChoice(requestId, "minimum");
const balancePaymentId = paymentIdForProviderRequestChoice(requestId, "remaining_balance");

const eventStart = new Date("2026-11-20T10:00:00Z"); // 18:00 Manila
const eventEnd = new Date("2026-11-20T14:00:00Z"); // 22:00 Manila
const overdueAt = new Date(eventStart.getTime() - 24 * 3_600_000);
const beforeOverdue = new Date(overdueAt.getTime() - 1000);

function createHarness() {
  const schedule = {
    eventDate: Timestamp.fromDate(eventStart),
    eventTime: "18:00",
    eventEndTime: "22:00",
  };
  const financialSnapshot = {
    schemaVersion: 1,
    currency: "PHP",
    grossAmountInCentavos: 1_000_000,
    requiredUpfrontAmountInCentavos: 500_000,
    remainingBalanceInCentavos: 500_000,
    providerDisbursementPolicyVersion: 1,
    settlementRoutingMode: "direct_provider_split_v1",
  };
  const providerRequest = {
    ...bookingPolicyV3Evidence(eventStart, Timestamp.fromDate),
    ...schedule,
    providerRequestId: requestId,
    mainEventId,
    bookingId: mainEventId,
    customerId,
    providerId,
    providerOwnerId: ownerId,
    providerBusinessName: "Fiesta Catering",
    type: "catering",
    guestCount: 50,
    status: "confirmed",
    amount: 10000,
    downPaymentAmount: 5000,
    remainingBalance: 5000,
    paymentStatus: "paid",
    paymentId: initialPaymentId,
    initialPaymentChoice: "minimum",
    initialPaymentId,
    remainingBalancePaymentId: null,
    settlementSchemaVersion: 1,
    settlementStatus: "deposit_settled",
    grossSettledAmountInCentavos: 500_000,
    outstandingAmountInCentavos: 500_000,
    remainingBalanceStatus: "overdue",
    financialSnapshot,
    refundPolicySnapshot: {
      schemaVersion: 1,
      policyKey: `provider_default:${providerId}:v1`,
      source: {kind: "provider_default", sourceId: providerId, policyVersion: 1},
      rules: [
        {stage: "preparation_not_started", refundBasisPoints: 10000},
        {stage: "preparation_started", refundBasisPoints: 5000},
        {stage: "service_started", refundBasisPoints: 0},
      ],
      terms: null,
      capturedAt: Timestamp.fromDate(beforeOverdue),
    },
    refundPolicyAgreement: {
      schemaVersion: 1,
      policyKey: `provider_default:${providerId}:v1`,
      agreedAt: Timestamp.fromDate(beforeOverdue),
      channel: "booking_submission",
    },
    refundEligibilityState: {
      schemaVersion: 1,
      currentStage: "preparation_not_started",
      stageSequence: 0,
      enteredAt: Timestamp.fromDate(beforeOverdue),
      activeCancellationRequestId: null,
    },
  };

  const records = new Map([
    [`providerRequests/${requestId}`, providerRequest],
    [`mainEvents/${mainEventId}`, {
      ...schedule,
      mainEventId,
      bookingId: mainEventId,
      customerId,
      status: "confirmed",
      providerRequestIds: [requestId],
    }],
    [`providers/${providerId}`, {
      ownerId,
      businessName: "Fiesta Catering",
      verificationStatus: "approved",
      isActive: true,
    }],
    [`users/${ownerId}`, {role: "provider", providerId, accountStatus: "active"}],
    ["appSettings/platform", {}],
    [`payments/${initialPaymentId}`, {
      paymentId: initialPaymentId,
      providerRequestId: requestId,
      mainEventId,
      bookingId: mainEventId,
      customerId,
      providerId,
      obligationSchemaVersion: 1,
      paymentChoice: "minimum",
      obligationKey: "initial_minimum",
      obligationKind: "initial",
      paymentType: "provider_down_payment",
      gateway: "paymongo",
      status: "paid",
      paidAt: Timestamp.fromDate(beforeOverdue),
      amount: 5000,
      amountInCentavos: 500_000,
      currency: "PHP",
      paymongoResourceId: "pay_deposit_direct_1",
      reconciliationRequired: false,
      refundExecutionLock: null,
    }],
    [`providerEarnings/${initialPaymentId}`, {
      schemaVersion: 1,
      earningId: initialPaymentId,
      paymentId: initialPaymentId,
      providerRequestId: requestId,
      mainEventId,
      providerId,
      customerId,
      currency: "PHP",
      earningAmountInCentavos: 480_000,
      pendingAmountInCentavos: 0,
      availableAmountInCentavos: 0,
      paidAmountInCentavos: 480_000,
      reversedAmountInCentavos: 0,
      status: "paid",
      settlementRoutingMode: "direct_provider_split_v1",
    }],
  ]);

  let seq = 0;
  const snapshot = (ref) => ({
    id: ref.id,
    ref,
    exists: records.has(ref.path),
    data: () => records.get(ref.path),
  });
  function collection(path) {
    return {
      path,
      filters: [],
      max: null,
      doc(id = `auto_${++seq}`) {
        return reference(`${path}/${id}`);
      },
      where(field, op, value) {
        return {...this, filters: [...this.filters, [field, op, value]]};
      },
      limit(count) {
        return {...this, max: count};
      },
      orderBy() {
        return {...this};
      },
      async get() {
        return querySnapshot(this);
      },
    };
  }
  function reference(path) {
    return {
      path,
      id: path.split("/").at(-1),
      collection: (name) => collection(`${path}/${name}`),
      get: async function() {
        return snapshot(this);
      },
    };
  }
  function querySnapshot(query) {
    const matched = [...records.keys()]
      .filter((key) =>
        key.startsWith(`${query.path}/`) &&
        key.split("/").length === query.path.split("/").length + 1)
      .map(reference)
      .filter((ref) =>
        query.filters.every(([field, op, value]) =>
          op === "==" ? records.get(ref.path)?.[field] === value : false))
      .map(snapshot);
    const docs = typeof query.max === "number" ? matched.slice(0, query.max) : matched;
    return {docs, size: docs.length};
  }

  db.collection = collection;
  db.runTransaction = async (callback) => {
    const writes = [];
    let wrote = false;
    const tx = {
      get: async (ref) => {
        assert.equal(wrote, false, "all transaction reads must precede writes");
        return ref.filters ? querySnapshot(ref) : snapshot(ref);
      },
      getAll: async (...refs) => {
        assert.equal(wrote, false, "all transaction reads must precede writes");
        return refs.map(snapshot);
      },
      update: (ref, data) => {
        wrote = true;
        writes.push(["update", ref, data]);
      },
      create: (ref, data) => {
        wrote = true;
        writes.push(["create", ref, data]);
      },
      set: (ref, data) => {
        wrote = true;
        writes.push(["set", ref, data]);
      },
    };
    const result = await callback(tx);
    for (const [mode, ref] of writes) {
      if (mode === "create") assert.equal(records.has(ref.path), false, `duplicate create: ${ref.path}`);
    }
    for (const [mode, ref, data] of writes) {
      records.set(ref.path, mode === "update" ? {...records.get(ref.path), ...data} : data);
    }
    return result;
  };

  return {records, request: () => records.get(`providerRequests/${requestId}`)};
}

test.afterEach(() => {
  db.collection = originalDb.collection;
  db.runTransaction = originalDb.runTransaction;
});

test("overdue actionability rejects before T-24h and on active locks, and accepts at/after T-24h", () => {
  const h = createHarness();
  assert.throws(
    () => assertOverdueBalanceActionable(h.request(), beforeOverdue),
    (error) => error.details?.reason === "remaining_balance_not_overdue",
  );
  assert.doesNotThrow(() => assertOverdueBalanceActionable(h.request(), overdueAt));
  assert.throws(
    () => assertOverdueBalanceActionable({...h.request(), settlementStatus: "balance_payment_processing"}, overdueAt),
    (error) => error.details?.reason === "online_balance_payment_active",
  );
  assert.throws(
    () => assertOverdueBalanceActionable({...h.request(), activeCancellationRequestId: "cancel_1"}, overdueAt),
    (error) => error.details?.reason === "booking_action_locked",
  );
  assert.throws(
    () => assertOverdueBalanceActionable({...h.request(), remainingBalanceEnforcement: {status: "on_hold"}}, overdueAt),
    (error) => error.details?.reason === "booking_action_locked",
  );
});

test("active online checkout blocks manual overdue resolution while expired attempts allow it", () => {
  assert.throws(() => assertNoActiveOnlineBalanceCheckout({status: "processing"}, []), {code: "failed-precondition"});
  assert.throws(() => assertNoActiveOnlineBalanceCheckout({status: "paid"}, []), {code: "failed-precondition"});
  assert.throws(() => assertNoActiveOnlineBalanceCheckout({status: "failed"}, [{resolution: "outstanding"}]), {code: "failed-precondition"});
  assert.doesNotThrow(() => assertNoActiveOnlineBalanceCheckout(null, []));
  assert.doesNotThrow(() => assertNoActiveOnlineBalanceCheckout({status: "expired"}, [{resolution: "expired"}]));
});

test("direct settlement resolves fully_settled without creating fake balance payment IDs and rejects tampering", () => {
  const h = createHarness();
  const direct = {
    schemaVersion: 1,
    amountInCentavos: 500_000,
    currency: "PHP",
    paymentMethod: "cash",
    note: "Paid on setup",
    recordedByUid: ownerId,
    recordedByRole: "provider",
    recordedAt: Timestamp.fromDate(overdueAt),
    offPlatform: true,
  };
  const updated = {
    ...h.request(),
    directRemainingBalanceSettlement: direct,
    settlementStatus: "fully_settled",
    grossSettledAmountInCentavos: 1_000_000,
    outstandingAmountInCentavos: 0,
  };
  const settlement = resolveProviderRequestSettlement({
    providerRequestId: requestId,
    providerRequest: updated,
    payments: [{id: initialPaymentId, data: h.records.get(`payments/${initialPaymentId}`)}],
  });
  assert.equal(settlement.status, "fully_settled");
  assert.equal(settlement.fullySettled, true);
  assert.equal(settlement.outstandingAmountInCentavos, 0);
  assert.equal(settlement.directRemainingBalanceSettled, true);
  assert.deepEqual(fullySettledPaymentIds(updated), [initialPaymentId]);

  // Tampered direct settlement fails closed
  assert.throws(() => parseDirectRemainingBalanceSettlement({...direct, amountInCentavos: 499_999}, 500_000));
  assert.throws(() => parseDirectRemainingBalanceSettlement({...direct, offPlatform: false}, 500_000));
  assert.throws(() => parseDirectRemainingBalanceSettlement({...direct, paymentMethod: "crypto"}, 500_000));
});

test("cancelOverdueProviderBooking cancels cleanly, frees availability, issues no refund, and is idempotent", async () => {
  const h = createHarness();
  const result = await executeCancelOverdueProviderBooking({
    providerRequestId: requestId,
    actorUid: ownerId,
    note: "Customer did not reply",
    now: overdueAt,
  });
  assert.equal(result.changed, true);
  assert.equal(result.status, "cancelled");
  assert.equal(result.mainEventStatus, "cancelled");
  assert.equal(h.request().status, "cancelled");
  assert.equal(h.request().cancellationActor, "provider");
  assert.equal(h.request().cancellationReason, PROVIDER_CANCELLED_UNPAID_BALANCE_REASON);
  assert.equal(h.request().remainingBalanceNextCheckAt, null);
  assert.equal(h.request().lifecycleNextTransitionAt, null);
  assert.equal(h.records.get(`mainEvents/${mainEventId}`).status, "cancelled");
  assert.ok(h.records.get(`providers/${providerId}`).availabilityReservationUpdatedAt != null);
  assert.equal([...h.records.keys()].filter((k) => k.includes("refund")).length, 0);
  assert.ok(h.records.has(`notifications/provider_unpaid_cancel_${requestId}_${customerId}`));

  // Idempotent replay
  const replay = await executeCancelOverdueProviderBooking({
    providerRequestId: requestId,
    actorUid: ownerId,
    now: overdueAt,
  });
  assert.equal(replay.changed, false);
});

test("cancelOverdueProviderBooking rejects when customer has an active online checkout attempt", async () => {
  const h = createHarness();
  h.records.set(`payments/${balancePaymentId}`, {status: "pending", paymentChoice: "remaining_balance"});
  h.records.set(`payments/${balancePaymentId}/checkoutAttempts/att_1`, {resolution: "outstanding"});
  await assert.rejects(
    executeCancelOverdueProviderBooking({providerRequestId: requestId, actorUid: ownerId, now: overdueAt}),
    (error) => error.details?.reason === "online_balance_payment_active",
  );
  assert.equal(h.request().status, "confirmed");
});

test("confirmDirectRemainingBalancePayment marks settled off-platform and enables clean progression to completion", async () => {
  const h = createHarness();
  // Simulate an earlier expired online balance attempt — must NOT block direct settlement or completion!
  h.request().remainingBalancePaymentId = balancePaymentId;
  h.records.set(`payments/${balancePaymentId}`, {
    paymentId: balancePaymentId,
    providerRequestId: requestId,
    mainEventId,
    bookingId: mainEventId,
    customerId,
    providerId,
    obligationSchemaVersion: 1,
    paymentChoice: "remaining_balance",
    obligationKey: "remaining_balance",
    obligationKind: "balance",
    paymentType: "provider_balance",
    gateway: "paymongo",
    status: "expired",
    amount: 5000,
    amountInCentavos: 500_000,
    currency: "PHP",
  });
  h.records.set(`payments/${balancePaymentId}/checkoutAttempts/att_expired`, {resolution: "expired"});

  const result = await executeConfirmDirectRemainingBalancePayment({
    providerRequestId: requestId,
    actorUid: ownerId,
    paymentMethod: "cash",
    note: "Cash received on setup",
    now: eventStart,
  });
  assert.equal(result.changed, true);
  assert.equal(result.settlementStatus, "fully_settled");
  assert.equal(h.request().settlementStatus, "fully_settled");
  assert.equal(h.request().outstandingAmountInCentavos, 0);
  assert.equal(h.request().remainingBalanceStatus, "paid");
  assert.equal(h.request().paymentStatus, "paid");
  assert.equal(h.request().directRemainingBalanceSettlement.paymentMethod, "cash");
  assert.equal(h.request().directRemainingBalanceSettlement.offPlatform, true);
  // Zero fake PayMongo earnings created for the cash balance!
  assert.equal(h.records.has(`providerEarnings/${balancePaymentId}`), false);
  assert.ok(h.records.has(`notifications/provider_direct_balance_${requestId}_${customerId}`));

  // Idempotent replay
  const replay = await executeConfirmDirectRemainingBalancePayment({
    providerRequestId: requestId,
    actorUid: ownerId,
    paymentMethod: "cash",
    now: eventStart,
  });
  assert.equal(replay.changed, false);

  // Lifecycle advances cleanly to In Progress, then Completed after event end!
  const started = await materializeBookingLifecycleV3(requestId, eventStart);
  assert.equal(started, true);
  assert.equal(h.request().status, "in_progress");

  const completed = await executeProviderBookingLifecycle(
    requestId,
    "completed",
    {kind: "provider", uid: ownerId},
    eventEnd,
  );
  assert.equal(completed.changed, true);
  assert.equal(completed.status, "completed");
  assert.equal(h.request().status, "completed");
  assert.equal(h.records.get(`mainEvents/${mainEventId}`).status, "completed");
});

test("overdue unpaid booking does not loop into Completion on hold after event end", async () => {
  const h = createHarness();
  const afterAutoCompletion = new Date(eventEnd.getTime() + 25 * 3_600_000);
  const changed = await materializeBookingLifecycleV3(requestId, afterAutoCompletion);
  assert.equal(changed, false);
  assert.equal(h.request().status, "confirmed");
  assert.equal(h.request().lifecycleReconciliationRequired, undefined);
  assert.equal(h.request().lifecycleNextTransitionAt, null);
});
