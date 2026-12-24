const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  MAX_PUSH_DEVICES_PER_USER,
  buildPersonalPushPayload,
  evaluateRecipientPushEligibility,
  isPermanentInvalidPushTokenError,
  parsePushDevicePlatform,
  parsePushDeviceToken,
  pushDeviceDocumentId,
  resolvePushDeliveryUpdate,
  selectOverflowDeviceIds,
} = require("../lib/notifications/push-notification-domain.js");

test("push token validation and deterministic hashing reject invalid input", () => {
  assert.equal(parsePushDeviceToken(""), null);
  assert.equal(parsePushDeviceToken("too-short"), null);
  assert.equal(parsePushDeviceToken("token with spaces 1234567890"), null);
  assert.equal(parsePushDeviceToken(12345), null);

  const token = "fcm_token_abcdefghijklmnopqrstuvwxyz_0123456789";
  assert.equal(parsePushDeviceToken(`  ${token}  `), token);
  assert.equal(pushDeviceDocumentId(token), pushDeviceDocumentId(` ${token} `));
  assert.match(pushDeviceDocumentId(token), /^[a-f0-9]{64}$/u);
});

test("push platform parsing accepts only supported platforms", () => {
  assert.equal(parsePushDevicePlatform("Android"), "android");
  assert.equal(parsePushDevicePlatform(" ios "), "ios");
  assert.equal(parsePushDevicePlatform("web"), "web");
  assert.equal(parsePushDevicePlatform("windows"), null);
  assert.equal(parsePushDevicePlatform(null), null);
});

test("recipient eligibility enforces active account and pushNotificationsEnabled", () => {
  assert.deepEqual(evaluateRecipientPushEligibility(null), {
    eligible: false,
    reason: "user_missing",
  });
  assert.deepEqual(
    evaluateRecipientPushEligibility({
      accountStatus: "blocked",
      isActive: true,
      isBlocked: false,
      pushNotificationsEnabled: true,
    }),
    {eligible: false, reason: "user_inactive"},
  );
  assert.deepEqual(
    evaluateRecipientPushEligibility({
      accountStatus: "active",
      isActive: true,
      isBlocked: false,
      pushNotificationsEnabled: false,
    }),
    {eligible: false, reason: "opted_out"},
  );
  assert.deepEqual(
    evaluateRecipientPushEligibility({
      accountStatus: "active",
      isActive: true,
      isBlocked: false,
      pushNotificationsEnabled: true,
    }),
    {eligible: true},
  );
  // Existing profiles created before explicit field default to enabled.
  assert.deepEqual(
    evaluateRecipientPushEligibility({
      accountStatus: "active",
      isActive: true,
      isBlocked: false,
    }),
    {eligible: true},
  );
});

test("personal push payload builds safe string metadata and clamps long text", () => {
  assert.equal(buildPersonalPushPayload("n1", {title: "Missing user"}), null);

  const payload = buildPersonalPushPayload("notif_123", {
    userId: "user_1",
    title: "Booking Confirmed",
    message: "Your event has been confirmed.",
    type: "booking",
    relatedCollection: "mainEvents",
    relatedId: "event_456",
  });

  assert.deepEqual(payload, {
    title: "Booking Confirmed",
    body: "Your event has been confirmed.",
    data: {
      notificationId: "notif_123",
      type: "booking",
      relatedCollection: "mainEvents",
      relatedId: "event_456",
    },
  });

  const longPayload = buildPersonalPushPayload("notif_long", {
    userId: "user_1",
    title: "A".repeat(250),
    message: "B".repeat(600),
  });
  assert.equal(longPayload.title.length, 160);
  assert.equal(longPayload.body.length, 400);
  assert.equal(longPayload.data.type, "system");
});

test("device cap pruning keeps the newest tokens and never drops the active registration", () => {
  const devices = Array.from({length: MAX_PUSH_DEVICES_PER_USER + 2}, (_, i) => ({
    id: `dev_${i}`,
    updatedAtMillis: 1000 + i * 10,
  }));

  const toDelete = selectOverflowDeviceIds(devices, "dev_0");
  assert.equal(toDelete.length, 2);
  assert.equal(toDelete.includes("dev_0"), false);
  assert.deepEqual(toDelete, ["dev_2", "dev_1"]);
});

test("invalid token detection and delivery outcome mapping match FCM error codes", () => {
  assert.equal(
    isPermanentInvalidPushTokenError("messaging/registration-token-not-registered"),
    true,
  );
  assert.equal(
    isPermanentInvalidPushTokenError("messaging/invalid-registration-token"),
    true,
  );
  assert.equal(isPermanentInvalidPushTokenError("messaging/internal-error"), false);

  assert.deepEqual(
    resolvePushDeliveryUpdate({attemptedCount: 2, successCount: 2}),
    {deliveryStatus: "sent", pushDeliveryOutcome: "sent"},
  );
  assert.deepEqual(
    resolvePushDeliveryUpdate({attemptedCount: 2, successCount: 1}),
    {deliveryStatus: "sent", pushDeliveryOutcome: "partial"},
  );
  assert.deepEqual(
    resolvePushDeliveryUpdate({attemptedCount: 2, successCount: 0}),
    {deliveryStatus: "failed", pushDeliveryOutcome: "failed"},
  );
});

test("userPushDevices is server-only in Firestore rules and unregister enforces ownership", () => {
  const rules = readFileSync(
    path.resolve(__dirname, "../../firebase/firestore.rules"),
    "utf8",
  );
  assert.match(
    rules,
    /match \/userPushDevices\/\{deviceId\}\s*\{\s*allow read, write: if false;/u,
  );

  const handler = readFileSync(
    path.resolve(__dirname, "../src/notifications/push-notifications.ts"),
    "utf8",
  );
  assert.ok(handler.includes("snapshot.data()?.userId !== actor.uid"));
  assert.ok(handler.includes("selectOverflowDeviceIds"));
});
