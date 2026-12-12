const test = require("node:test");
const assert = require("node:assert/strict");
const {initializeApp, getApps} = require("firebase-admin/app");
const {HttpsError} = require("firebase-functions/v2/https");

if (!getApps().length) {
  initializeApp({projectId: "demo-feasta-favorites"});
}

const {db} = require("../lib/shared/firestore.js");
const authorization = require("../lib/shared/authorization.js");
const rateLimit = require("../lib/shared/rate-limit.js");
const {
  setCustomerProviderFavorite,
  favoriteDocumentId,
  isPubliclyFavoritableProvider,
} = require("../lib/favorites/set-customer-provider-favorite.js");

const original = {
  collection: db.collection,
  transaction: db.runTransaction,
  role: authorization.requireRole,
  rate: rateLimit.enforceCallableRateLimit,
};

function createHarness({
  role = "customer",
  providerOverrides = {},
  ownerOverrides = {},
  initialFavorite = null,
} = {}) {
  const providerData = {
    ownerId: "owner_1",
    businessName: "bagong business",
    providerServiceType: "catering",
    verificationStatus: "approved",
    publiclyVisible: true,
    isActive: true,
    isSuspended: false,
    isDeleted: false,
    favoriteCount: 2,
    ...providerOverrides,
  };
  const ownerData = {
    role: "provider",
    providerId: "prov_1",
    accountStatus: "active",
    isActive: true,
    isBlocked: false,
    ...ownerOverrides,
  };
  const records = new Map([
    ["providers/prov_1", providerData],
    ["users/owner_1", ownerData],
  ]);
  if (initialFavorite) {
    records.set(initialFavorite.path, initialFavorite.data);
  }

  let version = 0;
  const snapshot = (ref) => ({
    id: ref.id,
    exists: records.has(ref.path),
    data: () => (records.has(ref.path) ? {...records.get(ref.path)} : undefined),
  });

  function reference(path) {
    return {
      path,
      id: path.split("/").at(-1),
    };
  }

  db.collection = (name) => ({
    doc: (id) => reference(`${name}/${id}`),
  });

  db.runTransaction = async (callback) => {
    const observed = version;
    const writes = [];
    const result = await callback({
      get: async (ref) => {
        assert.equal(writes.length, 0, "transaction reads must precede writes");
        return snapshot(ref);
      },
      create: (ref, data) => writes.push({type: "create", ref, data}),
      update: (ref, data) => writes.push({type: "update", ref, data}),
      delete: (ref) => writes.push({type: "delete", ref}),
    });
    assert.equal(observed, version);
    for (const write of writes) {
      if (write.type === "create") {
        assert.equal(records.has(write.ref.path), false, "duplicate create");
        records.set(write.ref.path, write.data);
      } else if (write.type === "update") {
        assert.equal(records.has(write.ref.path), true, "missing update target");
        records.set(write.ref.path, {
          ...records.get(write.ref.path),
          ...write.data,
        });
      } else if (write.type === "delete") {
        records.delete(write.ref.path);
      }
    }
    if (writes.length > 0) {
      version++;
    }
    return result;
  };

  authorization.requireRole = async (_uid, allowedRoles) => {
    if (!allowedRoles.includes(role)) {
      throw new HttpsError(
        "permission-denied",
        "You are not authorized to perform this action.",
      );
    }
    return role;
  };
  rateLimit.enforceCallableRateLimit = async () => {};

  return {records};
}

function invoke(data, uid = "customer_1") {
  return setCustomerProviderFavorite.run({
    data,
    auth: uid ? {uid, token: {}} : null,
    rawRequest: {headers: {}},
  });
}

test.afterEach(() => {
  db.collection = original.collection;
  db.runTransaction = original.transaction;
  authorization.requireRole = original.role;
  rateLimit.enforceCallableRateLimit = original.rate;
});

test("adds favorite and atomically increments provider favoriteCount (Web parity)", async () => {
  const {records} = createHarness();
  const result = await invoke({providerId: "prov_1", favorite: true});

  assert.deepEqual(result, {favorited: true, favoriteCount: 3});
  const fav = records.get("favorites/customer_1_prov_1");
  assert.ok(fav);
  assert.equal(fav.customerId, "customer_1");
  assert.equal(fav.providerId, "prov_1");
  assert.ok(fav.createdAt);
  assert.ok(fav.updatedAt);
  assert.equal(records.get("providers/prov_1").favoriteCount, 3);
});

test("re-adding an existing favorite is idempotent without double-incrementing", async () => {
  const {records} = createHarness({
    initialFavorite: {
      path: "favorites/customer_1_prov_1",
      data: {customerId: "customer_1", providerId: "prov_1"},
    },
  });

  const result = await invoke({providerId: "prov_1", favorite: true});
  assert.deepEqual(result, {favorited: true, favoriteCount: 2});
  assert.equal(records.get("providers/prov_1").favoriteCount, 2);
});

test("removes favorite and atomically decrements favoriteCount floored at 0", async () => {
  const {records} = createHarness({
    providerOverrides: {favoriteCount: 0},
    initialFavorite: {
      path: "favorites/customer_1_prov_1",
      data: {customerId: "customer_1", providerId: "prov_1"},
    },
  });

  const result = await invoke({providerId: "prov_1", favorite: false});
  assert.deepEqual(result, {favorited: false, favoriteCount: 0});
  assert.equal(records.has("favorites/customer_1_prov_1"), false);
  assert.equal(records.get("providers/prov_1").favoriteCount, 0);
});

test("removing a non-existent favorite is idempotent", async () => {
  const {records} = createHarness();
  const result = await invoke({providerId: "prov_1", favorite: false});
  assert.deepEqual(result, {favorited: false, favoriteCount: 2});
  assert.equal(records.get("providers/prov_1").favoriteCount, 2);
});

test("allows removing a favorite even if provider is no longer publicly discoverable", async () => {
  const {records} = createHarness({
    providerOverrides: {isSuspended: true, publiclyVisible: false, favoriteCount: 1},
    initialFavorite: {
      path: "favorites/customer_1_prov_1",
      data: {customerId: "customer_1", providerId: "prov_1"},
    },
  });

  const result = await invoke({providerId: "prov_1", favorite: false});
  assert.deepEqual(result, {favorited: false, favoriteCount: 0});
  assert.equal(records.has("favorites/customer_1_prov_1"), false);
});

test("rejects adding non-public, suspended, or inactive-owner providers", async () => {
  for (const scenario of [
    {providerOverrides: {publiclyVisible: false}},
    {providerOverrides: {verificationStatus: "under_review"}},
    {providerOverrides: {isSuspended: true}},
    {providerOverrides: {isDeleted: true}},
    {ownerOverrides: {accountStatus: "blocked", isBlocked: true}},
  ]) {
    const {records} = createHarness(scenario);
    await assert.rejects(
      invoke({providerId: "prov_1", favorite: true}),
      (error) => error.code === "failed-precondition",
    );
    assert.equal(records.has("favorites/customer_1_prov_1"), false);
  }
});

test("rejects unauthenticated, non-customer, and malformed inputs", async () => {
  createHarness();
  await assert.rejects(
    invoke({providerId: "prov_1", favorite: true}, null),
    (error) => error.code === "unauthenticated",
  );

  createHarness({role: "provider"});
  await assert.rejects(
    invoke({providerId: "prov_1", favorite: true}),
    (error) => error.code === "permission-denied",
  );

  createHarness();
  for (const bad of [
    null,
    {providerId: "prov_1", favorite: "true"},
    {providerId: "../bad", favorite: true},
    {providerId: "prov_1", favorite: true, extraField: 1},
  ]) {
    await assert.rejects(
      invoke(bad),
      (error) => error.code === "invalid-argument",
    );
  }
});

test("helper contract matches Web favoriteDocumentId and discoverability rules", () => {
  assert.equal(favoriteDocumentId("cust_1", "prov_1"), "cust_1_prov_1");
  assert.equal(
    isPubliclyFavoritableProvider(
      "prov_1",
      {
        ownerId: "owner_1",
        businessName: "bagong business",
        providerServiceType: "catering",
        verificationStatus: "approved",
        publiclyVisible: true,
        isActive: true,
        isSuspended: false,
        isDeleted: false,
      },
      {
        role: "provider",
        providerId: "prov_1",
        accountStatus: "active",
        isActive: true,
        isBlocked: false,
      },
    ),
    true,
  );
});
