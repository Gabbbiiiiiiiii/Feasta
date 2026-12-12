const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const {
  MAX_LINKED_PROVIDER_REQUEST_IDS,
  mergeLinkedProviderRequestIds,
  selectPrimaryParticipantChatRoom,
} = require("../lib/messaging/chat-domain.js");

test("selectPrimaryParticipantChatRoom picks newest room with messages over empty rooms", () => {
  assert.equal(selectPrimaryParticipantChatRoom([]), null);

  const selected = selectPrimaryParticipantChatRoom([
    {id: "room_empty_newest", lastMessage: "   ", lastMessageAtMillis: 9_000},
    {id: "room_msg_older", lastMessage: "Booking 1 hello", lastMessageAtMillis: 2_000},
    {id: "room_msg_newer", lastMessage: "Booking 2 follow-up", lastMessageAtMillis: 5_000},
  ]);

  assert.equal(selected?.id, "room_msg_newer");
});

test("selectPrimaryParticipantChatRoom falls back to newest empty room with deterministic tie-breaking", () => {
  const selected = selectPrimaryParticipantChatRoom([
    {id: "room_a", lastMessage: "", lastMessageAtMillis: 1_000},
    {id: "room_z", lastMessage: "", lastMessageAtMillis: 1_000},
  ]);

  assert.equal(selected?.id, "room_z");
});

test("mergeLinkedProviderRequestIds deduplicates, moves latest request last, and bounds length", () => {
  assert.deepEqual(
    mergeLinkedProviderRequestIds(["req_1", "req_2"], "req_2", "req_3"),
    ["req_1", "req_2", "req_3"],
  );
  assert.deepEqual(
    mergeLinkedProviderRequestIds(["req_1", "req_2"], "req_2", "req_1"),
    ["req_2", "req_1"],
  );

  const many = Array.from(
    {length: MAX_LINKED_PROVIDER_REQUEST_IDS + 5},
    (_, index) => `req_${index}`,
  );
  const bounded = mergeLinkedProviderRequestIds(many, null, "req_latest");
  assert.equal(bounded.length, MAX_LINKED_PROVIDER_REQUEST_IDS);
  assert.equal(bounded.at(-1), "req_latest");
});

test("provider-request-chat reuses same customer-provider rooms while keeping participant isolation", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../src/messaging/provider-request-chat.ts"),
    "utf8",
  );

  assert.match(source, /findExistingPairRoom/u);
  assert.match(source, /rebindRoomToContext/u);
  assert.match(source, /loadSendContext/u);
  assert.match(source, /room\.customerId !== context\.customerId/u);
  assert.match(source, /room\.providerId !== context\.providerId/u);
  assert.doesNotMatch(source, /snapshot\.id !== context\.providerRequestId/u);
});
