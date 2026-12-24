const test = require("node:test");
const assert = require("node:assert/strict");
const {initializeApp, getApps} = require("firebase-admin/app");
if (!getApps().length) initializeApp({projectId: "demo-feasta-booking-change"});
const {Timestamp} = require("firebase-admin/firestore");
const {getAuth} = require("firebase-admin/auth");

const {db} = require("../lib/shared/firestore.js");
const {bookingPolicyV3Evidence, frozenBookingPolicyTimingV3} = require("../lib/bookings/booking-policy-v3.js");
const {trustedScheduledEventEnd} = require("../lib/bookings/booking-completion-policy.js");
const {buildCancellationPolicySnapshot} = require("../lib/cancellations/cancellation-policy-domain.js");
const {
  computeProviderDateOccupancy,
  dailyEventCapacity,
  manilaDateFromKey,
  validateProviderAvailability,
} = require("../lib/provider-availability/validate-provider-availability.js");
const {buildCalendarDates} = require("../lib/provider-availability/get-customer-provider-calendar-availability.js");
const {
  buildRescheduledTimingPlan,
  classifyAvailabilityIssuesForChangeRequest,
  evaluateBookingChangeEligibility,
  parseBookingChangeSubmissionInput,
  resolveMergedScheduleDetails,
} = require("../lib/booking-changes/booking-change-domain.js");

const {submitProviderRequestChangeRequest} = require("../lib/booking-changes/submit-booking-change-request.js");
const {withdrawProviderRequestChangeRequest} = require("../lib/booking-changes/withdraw-booking-change-request.js");
const {inspectProviderChangeRequestAvailability} = require("../lib/booking-changes/inspect-provider-change-request-availability.js");
const {
  acceptProviderRequestChangeRequest,
  declineProviderRequestChangeRequest,
} = require("../lib/booking-changes/review-booking-change-request.js");
const {getProviderRequestChangeStatus} = require("../lib/booking-changes/get-booking-change-status.js");
const {setProviderDateCapacityOverride} = require("../lib/providers/update-provider-availability.js");

const originalDb = {
  collection: db.collection,
  runTransaction: db.runTransaction,
};
const authInstance = getAuth();
const originalGetUser = authInstance.getUser.bind(authInstance);

function makeFutureDateKey(daysFromNow) {
  const target = new Date(Date.now() + daysFromNow * 24 * 3_600_000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(target);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function makeStartDate(dateKey, hhmm = "18:00") {
  return new Date(`${dateKey}T${hhmm}:00+08:00`);
}

function makeProvider(overrides = {}) {
  return {
    ownerId: "provider_owner_1",
    businessName: "Casa Fiesta Catering",
    verificationStatus: "approved",
    isActive: true,
    isSuspended: false,
    isDeleted: false,
    isBlocked: false,
    providerServiceType: "catering",
    providerCategory: "catering_service",
    serviceCategories: ["catering_service"],
    serviceAreas: ["Ormoc City", "Tacloban City"],
    operatingDays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
    unavailableDates: [],
    bookingLeadTimeDays: 1,
    acceptsMultipleEventsPerDay: false,
    maxEventsPerDay: 1,
    minGuestsPerEvent: 20,
    maxGuestsPerEvent: 500,
    availabilitySettingsRevision: 3,
    ...overrides,
  };
}

function makeConfirmedBooking(dateKey, overrides = {}) {
  const eventDate = manilaDateFromKey(dateKey);
  const startAt = makeStartDate(dateKey, "18:00");
  const cancelSnapshot = buildCancellationPolicySnapshot({
    effective: {
      sourceKind: "admin_default",
      cutoffHoursBeforeEvent: 72,
      adminPolicyVersion: 1,
      providerPolicyVersion: null,
      guidanceNote: null,
    },
    eventStartAt: startAt,
    submittedAt: new Date(Date.now() - 86_400_000),
    capturedAt: Timestamp.fromDate(new Date(Date.now() - 86_400_000)),
  });

  const providerRequest = {
    providerRequestId: "req_confirmed_001",
    mainEventId: "evt_confirmed_001",
    bookingId: "evt_confirmed_001",
    customerId: "customer_uid_001",
    providerId: "provider_doc_001",
    providerOwnerId: "provider_owner_1",
    providerBusinessName: "Casa Fiesta Catering",
    type: "catering",
    status: "confirmed",
    paymentStatus: "paid",
    settlementStatus: "fully_settled",
    outstandingAmountInCentavos: 0,
    grossSettledAmountInCentavos: 2500000,
    eventType: "birthday",
    eventDate: Timestamp.fromDate(eventDate),
    eventTime: "18:00",
    eventEndTime: "21:00",
    eventLocation: "Ormoc City",
    eventAddress: "123 Real St, Ormoc City",
    specialRequest: "No peanuts please",
    guestCount: 80,
    services: [{id: "svc1", name: "Buffet Package", category: "catering_service"}],
    ...bookingPolicyV3Evidence(startAt, Timestamp.fromDate),
    remainingBalanceStatus: "paid",
    cancellationPolicySnapshot: cancelSnapshot,
    ...overrides,
  };

  const mainEvent = {
    mainEventId: "evt_confirmed_001",
    bookingId: "evt_confirmed_001",
    customerId: "customer_uid_001",
    status: "confirmed",
    providerRequestIds: ["req_confirmed_001"],
    eventType: "birthday",
    eventDate: Timestamp.fromDate(eventDate),
    eventTime: "18:00",
    eventEndTime: "21:00",
    eventLocation: "Ormoc City",
    eventAddress: "123 Real St, Ormoc City",
    province: "Leyte",
    specialRequest: "No peanuts please",
    guestCount: 80,
  };

  return {providerRequest, mainEvent};
}

function createHarness({initialDateKey, otherBookingDateKey, providerOverrides = {}, requestOverrides = {}}) {
  const {providerRequest, mainEvent} = makeConfirmedBooking(initialDateKey, requestOverrides);
  const provider = makeProvider(providerOverrides);
  const records = new Map([
    ["users/customer_uid_001", {uid: "customer_uid_001", role: "customer", accountStatus: "active", isActive: true, isBlocked: false}],
    ["users/provider_owner_1", {uid: "provider_owner_1", role: "provider", providerId: "provider_doc_001", accountStatus: "active", isActive: true, isBlocked: false}],
    ["providers/provider_doc_001", provider],
    ["mainEvents/evt_confirmed_001", mainEvent],
    ["providerRequests/req_confirmed_001", providerRequest],
  ]);

  if (otherBookingDateKey) {
    const otherDate = manilaDateFromKey(otherBookingDateKey);
    records.set("providerRequests/req_other_occupied", {
      providerRequestId: "req_other_occupied",
      mainEventId: "evt_other_occupied",
      bookingId: "evt_other_occupied",
      customerId: "customer_other_999",
      providerId: "provider_doc_001",
      providerOwnerId: "provider_owner_1",
      type: "catering",
      status: "confirmed",
      eventDate: Timestamp.fromDate(otherDate),
      eventTime: "17:00",
      eventEndTime: "20:00",
    });
  }

  let seq = 0;
  let version = 0;

  const snapshot = (ref) => ({
    id: ref.id,
    ref,
    exists: records.has(ref.path),
    data: () => records.get(ref.path),
  });

  function compareField(stored, op, value) {
    const toVal = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : v);
    const left = toVal(stored);
    const right = toVal(value);
    if (op === "==") return left === right;
    if (op === ">=") return left != null && right != null && left >= right;
    if (op === "<") return left != null && right != null && left < right;
    if (op === "<=") return left != null && right != null && left <= right;
    if (op === "in") return Array.isArray(value) && value.includes(stored);
    return false;
  }

  function querySnapshot(query) {
    let docs = [...records.keys()]
      .filter((p) => p.startsWith(query.path + "/") && p.split("/").length === query.path.split("/").length + 1)
      .map(reference)
      .filter((ref) => query.filters.every(([field, op, value]) => compareField(records.get(ref.path)[field], op, value)));

    if (query.orders.length > 0) {
      docs = docs.sort((a, b) => {
        for (const [field, dir] of query.orders) {
          const av = records.get(a.path)[field];
          const bv = records.get(b.path)[field];
          const an = av && typeof av.toMillis === "function" ? av.toMillis() : av ?? 0;
          const bn = bv && typeof bv.toMillis === "function" ? bv.toMillis() : bv ?? 0;
          if (an !== bn) return dir === "desc" ? (bn > an ? 1 : -1) : (an > bn ? 1 : -1);
        }
        return a.id.localeCompare(b.id);
      });
    }

    const sliced = docs.slice(0, query.max).map(snapshot);
    return {docs: sliced, size: sliced.length, empty: sliced.length === 0};
  }

  function collection(path) {
    return {
      path,
      filters: [],
      orders: [],
      max: Infinity,
      doc(id = `auto_${++seq}`) {
        return reference(`${path}/${id}`);
      },
      where(field, op, value) {
        return {...this, filters: [...this.filters, [field, op, value]]};
      },
      orderBy(field, dir = "asc") {
        return {...this, orders: [...this.orders, [field, dir]]};
      },
      limit(max) {
        return {...this, max};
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
      set: async function(data) {
        records.set(path, materializeTimestamps(data));
        version++;
      },
      update: async function(data) {
        records.set(path, {...records.get(path), ...materializeTimestamps(data)});
        version++;
      },
    };
  }

  function materializeTimestamps(obj) {
    if (obj === null || typeof obj !== "object") return obj;
    if (typeof obj.toMillis === "function") return obj;
    if (obj.constructor && obj.constructor.name === "ServerTimestampTransform") {
      return Timestamp.now();
    }
    if (Array.isArray(obj)) return obj.map(materializeTimestamps);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = materializeTimestamps(v);
    }
    return out;
  }

  db.collection = collection;
  authInstance.getUser = async (uid) => ({
    uid,
    disabled: false,
    emailVerified: true,
  });
  db.runTransaction = async (callback) => {
    const writes = [];
    const tx = {
      get: async (ref) => (ref.filters ? querySnapshot(ref) : snapshot(ref)),
      getAll: async (...refs) => refs.map(snapshot),
      create: (ref, data) => {
        if (records.has(ref.path)) {
          const err = new Error(`Document already exists: ${ref.path}`);
          err.code = 6;
          throw err;
        }
        writes.push(["create", ref, data]);
      },
      set: (ref, data) => writes.push(["set", ref, data]),
      update: (ref, data) => writes.push(["update", ref, data]),
    };
    const result = await callback(tx);
    for (const [mode, ref, data] of writes) {
      const materialized = materializeTimestamps(data);
      if (mode === "update") {
        records.set(ref.path, {...records.get(ref.path), ...materialized});
      } else {
        records.set(ref.path, materialized);
      }
    }
    version++;
    return result;
  };

  return {records};
}

function callRequest(uid, data) {
  return {
    auth: {uid, token: {}},
    app: {appId: "test-app"},
    data,
    rawRequest: {headers: {}, ip: "127.0.0.1"},
  };
}

test.afterEach(() => {
  db.collection = originalDb.collection;
  db.runTransaction = originalDb.runTransaction;
  authInstance.getUser = originalGetUser;
});

test("per-date capacity override increases capacity only on that specific date", () => {
  const dateA = makeFutureDateKey(10);
  const dateB = makeFutureDateKey(11);
  const provider = makeProvider({
    maxEventsPerDay: 1,
    acceptsMultipleEventsPerDay: false,
    dailyCapacityOverrides: {[dateA]: 2},
  });

  assert.equal(dailyEventCapacity(provider, dateA), 2);
  assert.equal(dailyEventCapacity(provider, dateB), 1);

  const existing = [{
    providerRequestId: "req_existing",
    mainEventId: "evt_existing",
    status: "confirmed",
    eventTime: "18:00",
    eventEndTime: "21:00",
  }];

  const resA = validateProviderAvailability({
    providerData: provider,
    request: {
      providerRequestId: "req_new",
      type: "catering",
      eventDate: manilaDateFromKey(dateA),
      eventTime: "18:00",
      eventEndTime: "21:00",
      guestCount: 50,
      services: [],
    },
    existingBookings: existing,
    now: new Date(),
  });
  assert.equal(resA.available, true);

  const resB = validateProviderAvailability({
    providerData: provider,
    request: {
      providerRequestId: "req_new",
      type: "catering",
      eventDate: manilaDateFromKey(dateB),
      eventTime: "18:00",
      eventEndTime: "21:00",
      guestCount: 50,
      services: [],
    },
    existingBookings: existing,
    now: new Date(),
  });
  assert.equal(resB.available, false);
  assert.ok(resB.issues.some((i) => i.code === "TIME_CONFLICT" || i.code === "MAX_EVENTS_REACHED"));

  const occupancy = computeProviderDateOccupancy({
    providerData: provider,
    dateKey: dateA,
    occupyingBookings: existing,
    now: new Date(),
  });
  assert.equal(occupancy.dailyCapacity, 2);
  assert.equal(occupancy.defaultDailyCapacity, 1);
  assert.equal(occupancy.dateCapacityOverride, 2);
  assert.equal(occupancy.occupiedSlots, 1);

  const calendar = buildCalendarDates(
    dateA.slice(0, 7),
    provider,
    [{
      providerRequestId: "req_existing",
      mainEventId: "evt_existing",
      status: "confirmed",
      eventDate: Timestamp.fromDate(manilaDateFromKey(dateA)),
    }],
    new Date(),
  );
  assert.equal(calendar.some((d) => d.date === dateA), false);
});

test("domain eligibility enforces confirmed status, cutoffs, locks, and reschedule cap", () => {
  const futureKey = makeFutureDateKey(15);
  const {providerRequest, mainEvent} = makeConfirmedBooking(futureKey);
  const provider = makeProvider();

  assert.equal(
    evaluateBookingChangeEligibility({providerRequest, mainEvent, providerData: provider}).eligible,
    true,
  );

  assert.equal(
    evaluateBookingChangeEligibility({
      providerRequest: {...providerRequest, status: "waiting_for_down_payment"},
      mainEvent,
      providerData: provider,
    }).reason,
    "BOOKING_NOT_CONFIRMED",
  );

  assert.equal(
    evaluateBookingChangeEligibility({
      providerRequest: {...providerRequest, activeCancellationRequestId: "cancel_1"},
      mainEvent,
      providerData: provider,
    }).reason,
    "CANCELLATION_ACTIVE",
  );

  assert.equal(
    evaluateBookingChangeEligibility({
      providerRequest: {...providerRequest, rescheduleCount: 2},
      mainEvent,
      providerData: provider,
    }).reason,
    "MAX_CHANGES_REACHED",
  );

  assert.equal(
    evaluateBookingChangeEligibility({
      providerRequest: {...providerRequest, activeChangeRequestId: "bchg_existing"},
      mainEvent,
      providerData: provider,
    }).reason,
    "PENDING_CHANGE_EXISTS",
  );

  const tooCloseNow = new Date(makeStartDate(futureKey, "18:00").getTime() - 12 * 3_600_000);
  assert.equal(
    evaluateBookingChangeEligibility({
      providerRequest,
      mainEvent,
      providerData: provider,
      now: tooCloseNow,
    }).reason,
    "PREPARATION_CUTOFF_PASSED",
  );
});

test("domain input parser rejects pricing fields, short reasons, and no-op edits", () => {
  assert.throws(
    () => parseBookingChangeSubmissionInput({
      providerRequestId: "req_confirmed_001",
      idempotencyKey: "idem_key_0001",
      reason: "Accidentally clicked wrong date on calendar",
      requestedChanges: {guestCount: 150},
    }),
    /cannot be modified/i,
  );

  assert.throws(
    () => parseBookingChangeSubmissionInput({
      providerRequestId: "req_confirmed_001",
      idempotencyKey: "idem_key_0001",
      reason: "Too short",
      requestedChanges: {eventDate: makeFutureDateKey(10)},
    }),
  );

  const current = {
    eventDate: makeFutureDateKey(10),
    eventTime: "18:00",
    eventEndTime: "21:00",
    eventLocation: "Ormoc City",
    eventAddress: "123 Real St",
    specialRequest: "",
  };
  assert.throws(
    () => resolveMergedScheduleDetails({
      current,
      patch: {eventDate: current.eventDate},
    }),
    /Change at least one/i,
  );
});

test("V3 timing recomputation stays consistent with frozenBookingPolicyTimingV3 and cancellation cutoff", () => {
  const oldKey = makeFutureDateKey(15);
  const newKey = makeFutureDateKey(14);
  const {providerRequest} = makeConfirmedBooking(oldKey);

  const plan = buildRescheduledTimingPlan({
    providerRequest,
    newEventDateKey: newKey,
    newEventTime: "18:00",
    now: new Date(),
  });

  const updated = {
    ...providerRequest,
    eventDate: Timestamp.fromDate(plan.newEventDate),
    eventTime: "18:00",
    ...plan.providerRequestTimingUpdate,
  };

  const verified = frozenBookingPolicyTimingV3(updated);
  assert.equal(verified.eventStartAt.getTime(), makeStartDate(newKey, "18:00").getTime());
  assert.equal(
    updated.cancellationPolicySnapshot.cancellationCutoffAt.toDate().getTime(),
    makeStartDate(newKey, "18:00").getTime() - 72 * 3_600_000,
  );
});

test("trustedScheduledEventEnd allows independently rescheduled providerRequest in multi-provider booking", () => {
  const oldKey = makeFutureDateKey(15);
  const newKey = makeFutureDateKey(14);
  const {providerRequest, mainEvent} = makeConfirmedBooking(oldKey);
  mainEvent.providerRequestIds = ["req_confirmed_001", "req_sibling_002"];

  const plan = buildRescheduledTimingPlan({
    providerRequest,
    newEventDateKey: newKey,
    newEventTime: "18:00",
    now: new Date(),
  });

  const rescheduled = {
    ...providerRequest,
    eventDate: Timestamp.fromDate(plan.newEventDate),
    ...plan.providerRequestTimingUpdate,
    lastRescheduleRequestId: "bchg_approved_01",
  };

  const end = trustedScheduledEventEnd(rescheduled, mainEvent);
  assert.equal(end.getTime(), makeStartDate(newKey, "21:00").getTime());
});

test("issue classification marks lead time as non-blocking warning and capacity/blocked as actionable", () => {
  const result = classifyAvailabilityIssuesForChangeRequest([
    {code: "LEAD_TIME_NOT_MET", message: "lead time"},
  ]);
  assert.equal(result.canAcceptNow, true);
  assert.equal(result.requiresLeadTimeAck, true);

  const blocked = classifyAvailabilityIssuesForChangeRequest([
    {code: "MAX_EVENTS_REACHED", message: "full"},
    {code: "BLOCKED_DATE", message: "blocked"},
  ]);
  assert.equal(blocked.canAcceptNow, false);
  assert.equal(blocked.classified[0].fixType, "increase_capacity");
  assert.equal(blocked.classified[1].fixType, "unblock_date");
});

test("end-to-end callable flow: submit on full date -> inspect conflict -> override capacity -> accept", async () => {
  const dec31 = makeFutureDateKey(20);
  const dec30 = makeFutureDateKey(19);
  const h = createHarness({
    initialDateKey: dec31,
    otherBookingDateKey: dec30,
  });

  // 1. Customer submits change request from dec31 -> dec30 (dec30 is currently 1/1 full)
  const submitted = await submitProviderRequestChangeRequest.run(
    callRequest("customer_uid_001", {
      providerRequestId: "req_confirmed_001",
      idempotencyKey: "submit_idem_0001",
      reason: "Accidentally clicked the wrong day; our event is one day earlier.",
      requestedChanges: {eventDate: dec30},
    }),
  );
  assert.equal(submitted.created, true);
  assert.equal(submitted.changeRequest.status, "pending");
  assert.equal(submitted.advisoryAvailability.status, "conflict_detected");
  // Original date stays intact while pending
  assert.equal(
    h.records.get("providerRequests/req_confirmed_001").eventDate.toDate().getTime(),
    manilaDateFromKey(dec31).getTime(),
  );

  // 2. Provider inspects live availability -> sees 1/1 full and cannot accept yet
  const inspectedBefore = await inspectProviderChangeRequestAvailability.run(
    callRequest("provider_owner_1", {
      providerRequestId: "req_confirmed_001",
      changeRequestId: submitted.changeRequest.id,
    }),
  );
  assert.equal(inspectedBefore.canAcceptNow, false);
  assert.equal(inspectedBefore.occupancy.occupiedSlots, 1);
  assert.equal(inspectedBefore.occupancy.dailyCapacity, 1);
  assert.ok(inspectedBefore.issues.some((i) => i.fixType === "increase_capacity"));

  // 3. Attempting to accept while full fails closed
  await assert.rejects(
    () => acceptProviderRequestChangeRequest.run(
      callRequest("provider_owner_1", {
        providerRequestId: "req_confirmed_001",
        changeRequestId: submitted.changeRequest.id,
        idempotencyKey: "accept_fail_0001",
      }),
    ),
    /capacity|overlap|available/i,
  );

  // 4. Provider increases capacity ONLY for dec30 via setProviderDateCapacityOverride
  const overrideResult = await setProviderDateCapacityOverride.run(
    callRequest("provider_owner_1", {
      date: dec30,
      maxEvents: 2,
    }),
  );
  assert.equal(overrideResult.effectiveCapacity, 2);
  assert.equal(overrideResult.dateCapacityOverride, 2);

  // 5. Re-inspect shows available now
  const inspectedAfter = await inspectProviderChangeRequestAvailability.run(
    callRequest("provider_owner_1", {
      providerRequestId: "req_confirmed_001",
      changeRequestId: submitted.changeRequest.id,
    }),
  );
  assert.equal(inspectedAfter.canAcceptNow, true);
  assert.equal(inspectedAfter.occupancy.dailyCapacity, 2);

  // 6. Provider accepts change request -> atomically moves providerRequest & mainEvent
  const accepted = await acceptProviderRequestChangeRequest.run(
    callRequest("provider_owner_1", {
      providerRequestId: "req_confirmed_001",
      changeRequestId: submitted.changeRequest.id,
      idempotencyKey: "accept_ok_0001",
      providerNote: "Happy to accommodate your event on the new date.",
    }),
  );
  assert.equal(accepted.status, "approved");
  assert.equal(accepted.updatedEventDate, dec30);
  assert.equal(accepted.mainEventSynchronized, true);

  const updatedReq = h.records.get("providerRequests/req_confirmed_001");
  const updatedEvent = h.records.get("mainEvents/evt_confirmed_001");
  assert.equal(updatedReq.eventDate.toDate().getTime(), manilaDateFromKey(dec30).getTime());
  assert.equal(updatedEvent.eventDate.toDate().getTime(), manilaDateFromKey(dec30).getTime());
  assert.equal(updatedReq.rescheduleCount, 1);
  assert.equal(updatedReq.activeChangeRequestId, null);
  assert.equal(updatedReq.latestChangeRequestStatus, "approved");
  assert.equal(updatedReq.originalSchedule.eventDateKey, dec31);
  assert.ok(frozenBookingPolicyTimingV3(updatedReq));
});

test("end-to-end callable flow: decline keeps original booking active and lets customer choose another date", async () => {
  const dec31 = makeFutureDateKey(20);
  const dec30 = makeFutureDateKey(19);
  const jan02 = makeFutureDateKey(22);
  const h = createHarness({
    initialDateKey: dec31,
    otherBookingDateKey: dec30,
  });

  const first = await submitProviderRequestChangeRequest.run(
    callRequest("customer_uid_001", {
      providerRequestId: "req_confirmed_001",
      idempotencyKey: "submit_decl_0001",
      reason: "We need to move one day earlier for family travel.",
      requestedChanges: {eventDate: dec30},
    }),
  );

  const declined = await declineProviderRequestChangeRequest.run(
    callRequest("provider_owner_1", {
      providerRequestId: "req_confirmed_001",
      changeRequestId: first.changeRequest.id,
      declineReason: "Already committed to a full-day wedding on that date.",
      idempotencyKey: "decline_idem_0001",
    }),
  );
  assert.equal(declined.status, "declined");

  // Original confirmed booking stays untouched on dec31
  const req = h.records.get("providerRequests/req_confirmed_001");
  assert.equal(req.status, "confirmed");
  assert.equal(req.eventDate.toDate().getTime(), manilaDateFromKey(dec31).getTime());
  assert.equal(req.activeChangeRequestId, null);
  assert.equal(req.latestChangeRequestStatus, "declined");

  // Customer status reflects declined request AND remains eligible to choose another date
  const status = await getProviderRequestChangeStatus.run(
    callRequest("customer_uid_001", {providerRequestId: "req_confirmed_001"}),
  );
  assert.equal(status.eligible, true);
  assert.equal(status.latestRequest.status, "declined");
  assert.equal(status.latestRequest.declineReason, "Already committed to a full-day wedding on that date.");

  // Customer submits a new request for jan02, then withdraws it
  const second = await submitProviderRequestChangeRequest.run(
    callRequest("customer_uid_001", {
      providerRequestId: "req_confirmed_001",
      idempotencyKey: "submit_second_0001",
      reason: "Trying another open date after the first date was full.",
      requestedChanges: {eventDate: jan02},
    }),
  );
  assert.equal(second.changeRequest.status, "pending");
  assert.equal(second.advisoryAvailability.status, "available");

  const withdrawn = await withdrawProviderRequestChangeRequest.run(
    callRequest("customer_uid_001", {
      providerRequestId: "req_confirmed_001",
      changeRequestId: second.changeRequest.id,
    }),
  );
  assert.equal(withdrawn.status, "withdrawn");
  assert.equal(h.records.get("providerRequests/req_confirmed_001").activeChangeRequestId, null);
});
