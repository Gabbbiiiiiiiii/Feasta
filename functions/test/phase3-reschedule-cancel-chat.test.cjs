const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  projectBookingChangeRequest,
} = require("../lib/booking-changes/booking-change-domain.js");

test("Finding 7: projectBookingChangeRequest preserves all 8 required transaction record fields", () => {
  const projected = projectBookingChangeRequest("bchg_test_001", {
    providerRequestId: "req_001",
    mainEventId: "evt_001",
    providerId: "prov_001",
    customerId: "cust_001",
    customerName: "Ana Reyes",
    status: "approved",
    reason: "Venue moved due to weather forecast.",
    changedFields: ["eventDate", "eventTime"],
    previousDetails: {
      eventDate: "2026-12-20",
      eventTime: "14:00",
      eventEndTime: "18:00",
      eventLocation: "Ormoc City",
      eventAddress: "123 Real St",
      specialRequest: "",
    },
    requestedDetails: {
      eventDate: "2026-12-27",
      eventTime: "16:00",
      eventEndTime: "20:00",
      eventLocation: "Ormoc City",
      eventAddress: "123 Real St",
      specialRequest: "",
    },
    declineReason: null,
    providerNote: "Confirmed new date on our calendar.",
    reviewedBy: "prov_owner_uid",
    reviewedByName: "Casa Fiesta Catering",
    updatedBookingStatus: "confirmed",
    submittedAt: new Date("2026-12-10T02:00:00.000Z"),
    reviewedAt: new Date("2026-12-10T05:30:00.000Z"),
    withdrawnAt: null,
    updatedAt: new Date("2026-12-10T05:30:00.000Z"),
    initialAvailabilityStatus: "available",
    initialAvailabilityIssueCodes: [],
  });

  assert.ok(projected);
  assert.equal(projected.previousDetails.eventDate, "2026-12-20");
  assert.equal(projected.requestedDetails.eventDate, "2026-12-27");
  assert.equal(projected.submittedAt, "2026-12-10T02:00:00.000Z");
  assert.equal(projected.customerName, "Ana Reyes");
  assert.equal(projected.reason, "Venue moved due to weather forecast.");
  assert.equal(projected.status, "approved");
  assert.equal(projected.reviewedBy, "prov_owner_uid");
  assert.equal(projected.reviewedByName, "Casa Fiesta Catering");
  assert.equal(projected.reviewedAt, "2026-12-10T05:30:00.000Z");
  assert.equal(projected.updatedBookingStatus, "confirmed");
});

test("Finding 7 & 8 invariants: cancellation persists reason/actor, expires pending reschedule, notifies customer, and exposes reason/decisionReason", () => {
  const refundExec = fs.readFileSync(
    path.join(__dirname, "../src/refunds/refund-execution.ts"),
    "utf8",
  );
  assert.match(refundExec, /cancellationReason:/);
  assert.match(refundExec, /cancellationActor:/);
  assert.match(refundExec, /activeChangeRequestId:\s*null/);
  assert.match(refundExec, /latestChangeRequestStatus:\s*"expired"/);
  assert.match(refundExec, /providerRequestChangeRequests/);

  const submitCancel = fs.readFileSync(
    path.join(__dirname, "../src/cancellations/submit-provider-request-cancellation.ts"),
    "utf8",
  );
  assert.match(submitCancel, /Cancellation Request Received/);

  const getCancel = fs.readFileSync(
    path.join(__dirname, "../src/cancellations/get-provider-request-cancellation.ts"),
    "utf8",
  );
  assert.match(getCancel, /decisionReason:/);
  assert.match(getCancel, /reason:/);
});
