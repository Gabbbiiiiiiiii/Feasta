const test = require("node:test");
const assert = require("node:assert/strict");
require("../lib/shared/firebase-admin.js");
const {Timestamp} = require("firebase-admin/firestore");

const {
  computeOfferingDiscountCentavos,
  deriveProviderDiscountDisplayStatus,
  formatOfferingDiscountBadge,
  isOfferingDiscountCurrentlyActive,
  parseActiveOfferingDiscount,
  parseBookingDiscountSnapshot,
} = require("@feasta/shared-types/provider-discount");

const {
  assertFixedDiscountFitsOffering,
  buildActiveOfferingDiscountMirror,
  buildBookingDiscountSnapshot,
  evaluateAuthoritativeDiscountForOffering,
  hasConflictingActiveOfferingDiscount,
  minimumOfferingSubtotalInCentavos,
  validateProviderDiscountPayload,
} = require("../lib/discounts/provider-discount-domain.js");

const {
  executeCreateProviderDiscount,
  executeDeleteProviderDiscount,
  executeSetProviderDiscountStatus,
  executeUpdateProviderDiscount,
} = require("../lib/discounts/provider-discount-management.js");

const {
  applyDiscountReservationWritesInTransaction,
  applyDiscountSlotReleaseInTransaction,
  loadDiscountSlotReleaseContext,
} = require("../lib/discounts/provider-discount-slot-release.js");

const {
  rejectClientBookingFinancialAuthority,
} = require("../lib/bookings/booking-package-offer.js");

const {
  computeCustomerPaidDepositUpfrontInCentavos,
  computeCustomerPaidPlatformFeeInCentavos,
} = require("../lib/payments/platform-commission-policy.js");

function createMockFirestore(initialCollections = {}) {
  const store = new Map();
  let autoIdCounter = 1;

  for (const [col, docs] of Object.entries(initialCollections)) {
    const colMap = new Map();
    for (const [id, data] of Object.entries(docs)) {
      colMap.set(id, structuredClone(data));
    }
    store.set(col, colMap);
  }

  function ensureCol(name) {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  }

  function applyDotUpdate(target, patch) {
    const next = structuredClone(target);
    for (const [key, value] of Object.entries(patch)) {
      if (key.includes(".")) {
        const parts = key.split(".");
        let cursor = next;
        for (let i = 0; i < parts.length - 1; i += 1) {
          if (!cursor[parts[i]] || typeof cursor[parts[i]] !== "object") {
            cursor[parts[i]] = {};
          }
          cursor = cursor[parts[i]];
        }
        cursor[parts[parts.length - 1]] = value;
      } else {
        next[key] = value;
      }
    }
    return next;
  }

  function makeRef(colName, docId) {
    return {
      id: docId,
      path: `${colName}/${docId}`,
      _colName: colName,
    };
  }

  const firestore = {
    collection(colName) {
      return {
        doc(docId) {
          const id = docId ?? `auto_disc_${autoIdCounter++}`;
          return makeRef(colName, id);
        },
      };
    },
    getRaw(colName, docId) {
      return ensureCol(colName).get(docId);
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) {
          const raw = ensureCol(ref._colName).get(ref.id);
          return {
            id: ref.id,
            ref,
            exists: raw !== undefined,
            data: () => (raw !== undefined ? structuredClone(raw) : undefined),
          };
        },
        set(ref, data) {
          ensureCol(ref._colName).set(ref.id, structuredClone(data));
        },
        create(ref, data) {
          ensureCol(ref._colName).set(ref.id, structuredClone(data));
        },
        update(ref, patch) {
          const col = ensureCol(ref._colName);
          const existing = col.get(ref.id) ?? {};
          col.set(ref.id, applyDotUpdate(existing, patch));
        },
        delete(ref) {
          ensureCol(ref._colName).delete(ref.id);
        },
      };
      return fn(tx);
    },
  };

  return firestore;
}

test("computes percentage and fixed centavo discounts with ₱1.00 floor protection and consistent FEASTA fee", () => {
  // 10% off ₱20,000.00 -> ₱18,000.00
  const pct = computeOfferingDiscountCentavos({
    originalSubtotalInCentavos: 2_000_000,
    discount: {
      discountType: "percentage",
      discountPercentage: 10,
      discountAmountInCentavos: null,
    },
  });
  assert.equal(pct.discountAmountInCentavos, 200_000);
  assert.equal(pct.discountedSubtotalInCentavos, 1_800_000);

  // FEASTA service fee (20 bps = 0.2%) & 30% deposit computed on discounted subtotal
  const fee = computeCustomerPaidPlatformFeeInCentavos(
    pct.discountedSubtotalInCentavos,
    20,
  );
  assert.equal(fee, 3_600); // ₱36.00 (not ₱40.00)
  const upfront = computeCustomerPaidDepositUpfrontInCentavos({
    serviceSubtotalInCentavos: pct.discountedSubtotalInCentavos,
    platformFeeInCentavos: fee,
    serviceDepositInCentavos: 540_000, // 30% of ₱18,000
  });
  assert.equal(upfront, 543_600);

  // Half-up integer rounding: 15% of ₱100.33 (10,033c) -> 1504.95 -> 1,505c
  const halfUp = computeOfferingDiscountCentavos({
    originalSubtotalInCentavos: 10_033,
    discount: {
      discountType: "percentage",
      discountPercentage: 15,
      discountAmountInCentavos: null,
    },
  });
  assert.equal(halfUp.discountAmountInCentavos, 1_505);
  assert.equal(halfUp.discountedSubtotalInCentavos, 8_528);

  // Fixed peso discount clamps safely to leave ₱1.00 (100c) floor
  const clamped = computeOfferingDiscountCentavos({
    originalSubtotalInCentavos: 50_000,
    discount: {
      discountType: "fixed_amount",
      discountPercentage: null,
      discountAmountInCentavos: 90_000,
    },
  });
  assert.equal(clamped.discountAmountInCentavos, 49_900);
  assert.equal(clamped.discountedSubtotalInCentavos, 100);
});

test("derives scheduled, active, paused, limit_reached, expired, and ended display statuses", () => {
  const now = Date.parse("2026-12-15T12:00:00.000Z");
  const base = {
    startsAt: "2026-12-10T00:00:00.000Z",
    endsAt: "2026-12-26T15:59:00.000Z",
    maxBookings: 5,
    usedBookings: 2,
  };
  assert.equal(
    deriveProviderDiscountDisplayStatus({...base, status: "active"}, now),
    "active",
  );
  assert.equal(
    deriveProviderDiscountDisplayStatus(
      {...base, status: "active", startsAt: "2026-12-20T00:00:00.000Z"},
      now,
    ),
    "scheduled",
  );
  assert.equal(
    deriveProviderDiscountDisplayStatus({...base, status: "paused"}, now),
    "paused",
  );
  assert.equal(
    deriveProviderDiscountDisplayStatus(
      {...base, status: "active", usedBookings: 5},
      now,
    ),
    "limit_reached",
  );
  assert.equal(
    deriveProviderDiscountDisplayStatus(
      {...base, status: "active", endsAt: "2026-12-14T23:59:00.000Z"},
      now,
    ),
    "expired",
  );
  assert.equal(
    deriveProviderDiscountDisplayStatus({...base, status: "ended"}, now),
    "ended",
  );

  assert.equal(
    formatOfferingDiscountBadge({
      discountType: "percentage",
      discountPercentage: 15,
      discountAmountInCentavos: null,
    }),
    "15% OFF",
  );
});

test("validates discount payloads, minimum per_pax/addon subtotals, overlaps, and rejects client discount spoofing", () => {
  const now = new Date("2026-12-10T10:00:00.000Z");

  assert.throws(
    () =>
      validateProviderDiscountPayload(
        {
          title: "Christmas Promo",
          discountType: "percentage",
          discountPercentage: 85,
          discountAmountInCentavos: null,
          startsAt: "2026-12-10T00:00:00.000Z",
          endsAt: "2026-12-26T00:00:00.000Z",
          maxBookings: null,
          targetPackageIds: ["pkg_0001"],
          targetAddonIds: [],
        },
        now,
      ),
    /1% and 80%/u,
  );

  // Minimum subtotal for per_pax package (₱400 * min 25 guests = ₱10,000)
  const minPerPax = minimumOfferingSubtotalInCentavos("package", {
    pricingModel: "per_pax",
    minimumGuests: 25,
    serviceOptions: {
      buffet_setup: {price: 400},
      full_service: {price: 550},
    },
  });
  assert.equal(minPerPax, 1_000_000);

  // Custom quote addon cannot receive discount
  assert.equal(
    minimumOfferingSubtotalInCentavos("addon", {
      pricingType: "custom_quote",
      price: null,
    }),
    null,
  );

  assert.throws(
    () =>
      assertFixedDiscountFitsOffering({
        targetName: "Budget Bundle",
        minSubtotalInCentavos: 100_000,
        discountAmountInCentavos: 100_000,
      }),
    /Fixed discount is too high/u,
  );

  // Client spoofing rejection
  for (const field of [
    "discountAmount",
    "discountPercentage",
    "discountId",
    "discountSnapshot",
    "activeDiscount",
    "discountedSubtotal",
  ]) {
    assert.throws(
      () => rejectClientBookingFinancialAuthority({[field]: 100}),
      /calculated by FEASTA/u,
    );
  }

  // Overlap detection ignores expired or limit_reached mirrors
  const liveMirror = buildActiveOfferingDiscountMirror({
    discountId: "disc_1",
    title: "Christmas Sale",
    discountType: "percentage",
    discountPercentage: 10,
    discountAmountInCentavos: null,
    startsAt: new Date("2026-12-10T00:00:00.000Z"),
    endsAt: new Date("2026-12-26T00:00:00.000Z"),
    maxBookings: 5,
    usedBookings: 2,
  });
  assert.equal(
    hasConflictingActiveOfferingDiscount(
      {activeDiscount: liveMirror},
      null,
      now.getTime(),
    ).conflict,
    true,
  );
  assert.equal(
    hasConflictingActiveOfferingDiscount(
      {activeDiscount: {...liveMirror, usedBookings: 5}},
      null,
      now.getTime(),
    ).conflict,
    false,
  );
});

test("evaluates authoritative booking discount and builds immutable discountSnapshot", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const discountDoc = {
    providerId: "prov_1",
    status: "active",
    title: "Christmas Feast Promo",
    discountType: "fixed_amount",
    discountPercentage: null,
    discountAmountInCentavos: 150_000, // ₱1,500 off total
    startsAt: Timestamp.fromDate(new Date("2026-12-10T00:00:00.000Z")),
    endsAt: Timestamp.fromDate(new Date("2026-12-26T00:00:00.000Z")),
    targetPackageIds: ["pkg_1"],
    targetAddonIds: [],
    maxBookings: 10,
    usedBookings: 3,
  };

  const applied = evaluateAuthoritativeDiscountForOffering({
    offeringData: {providerId: "prov_1"},
    discountId: "disc_xmas",
    discountDocData: discountDoc,
    targetType: "package",
    targetId: "pkg_1",
    targetName: "Holiday Buffet",
    originalSubtotalInCentavos: 2_000_000,
    now,
  });
  assert.equal(applied.applied, true);
  assert.equal(applied.discountAmountInCentavos, 150_000);
  assert.equal(applied.discountedSubtotalInCentavos, 1_850_000);

  const snapshot = buildBookingDiscountSnapshot({
    items: [applied.item],
    originalServiceSubtotalInCentavos: 2_000_000,
    discountedServiceSubtotalInCentavos: 1_850_000,
    appliedAt: Timestamp.fromDate(now),
  });
  const parsed = parseBookingDiscountSnapshot(snapshot);
  assert.ok(parsed);
  assert.equal(parsed.totalDiscountInCentavos, 150_000);
  assert.deepEqual(parsed.reservedDiscountIds, ["disc_xmas"]);
  assert.equal(parsed.reservationState, "reserved");

  // Full cap rejects further discounts
  const cappedOut = evaluateAuthoritativeDiscountForOffering({
    offeringData: {providerId: "prov_1"},
    discountId: "disc_xmas",
    discountDocData: {...discountDoc, usedBookings: 10},
    targetType: "package",
    targetId: "pkg_1",
    targetName: "Holiday Buffet",
    originalSubtotalInCentavos: 2_000_000,
    now,
  });
  assert.equal(cappedOut.applied, false);
});

test("executes full provider discount lifecycle, atomic maxBookings exhaustion, and idempotent slot release", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const firestore = createMockFirestore({
    users: {
      owner_1: {role: "provider", providerId: "prov_1"},
    },
    providers: {
      prov_1: {
        ownerId: "owner_1",
        verificationStatus: "approved",
        isActive: true,
        isSuspended: false,
        isDeleted: false,
        providerServiceType: "both",
      },
    },
    packages: {
      pkg_1: {
        providerId: "prov_1",
        name: "Grand Catering",
        status: "published",
        isActive: true,
        isPublished: true,
        isDeleted: false,
        pricingModel: "per_bundle",
        price: 15000,
      },
    },
    addons: {
      addon_1: {
        providerId: "prov_1",
        name: "Event Photography",
        status: "published",
        isActive: true,
        isPublished: true,
        isAvailable: true,
        isDeleted: false,
        pricingType: "fixed",
        price: 8000,
      },
    },
    providerRequests: {},
    providerDiscounts: {},
    adminLogs: {},
  });

  // 1. Create promo targeting both a catering package and an event service (maxBookings: 1)
  const created = await executeCreateProviderDiscount(
    firestore,
    "owner_1",
    {
      title: "Christmas Flash Promo",
      discountType: "percentage",
      discountPercentage: 10,
      discountAmountInCentavos: null,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-26T00:00:00.000Z",
      maxBookings: 1,
      targetPackageIds: ["pkg_1"],
      targetAddonIds: ["addon_1"],
    },
    now,
  );
  assert.equal(created.status, "active");

  const pkgMirror = parseActiveOfferingDiscount(
    firestore.getRaw("packages", "pkg_1").activeDiscount,
  );
  const addonMirror = parseActiveOfferingDiscount(
    firestore.getRaw("addons", "addon_1").activeDiscount,
  );
  assert.equal(pkgMirror?.discountId, created.discountId);
  assert.equal(addonMirror?.discountId, created.discountId);
  assert.equal(isOfferingDiscountCurrentlyActive(pkgMirror, now.getTime()), true);

  // 2. Overlapping promo on pkg_1 is rejected
  await assert.rejects(
    () =>
      executeCreateProviderDiscount(
        firestore,
        "owner_1",
        {
          title: "Duplicate Promo",
          discountType: "percentage",
          discountPercentage: 20,
          discountAmountInCentavos: null,
          startsAt: "2026-12-12T00:00:00.000Z",
          endsAt: "2026-12-28T00:00:00.000Z",
          maxBookings: null,
          targetPackageIds: ["pkg_1"],
          targetAddonIds: [],
        },
        now,
      ),
    /already has an active or scheduled promo/u,
  );

  // 3. Reserve the single slot via booking write -> usedBookings=1 -> mirrors cleared
  await firestore.runTransaction(async (tx) => {
    const discSnap = await tx.get(
      firestore.collection("providerDiscounts").doc(created.discountId),
    );
    const pSnap = await tx.get(firestore.collection("packages").doc("pkg_1"));
    const aSnap = await tx.get(firestore.collection("addons").doc("addon_1"));
    applyDiscountReservationWritesInTransaction(tx, {
      appliedDiscountIds: [created.discountId],
      discountSnapshots: new Map([[created.discountId, discSnap]]),
      targetSnapshots: new Map([
        ["package:pkg_1", pSnap],
        ["addon:addon_1", aSnap],
      ]),
    });
  });

  assert.equal(
    firestore.getRaw("providerDiscounts", created.discountId).usedBookings,
    1,
  );
  assert.equal(firestore.getRaw("packages", "pkg_1").activeDiscount, null);
  assert.equal(firestore.getRaw("addons", "addon_1").activeDiscount, null);

  // 4. Cannot delete promo with usedBookings > 0 while active
  await assert.rejects(
    () =>
      executeDeleteProviderDiscount(
        firestore,
        "owner_1",
        {discountId: created.discountId},
        now,
      ),
    /cannot be deleted/u,
  );

  // 5. Release slot on unpaid rejection -> usedBookings=0 -> mirrors restored
  const reqData = {
    discountSnapshot: {
      schemaVersion: 1,
      appliedAt: Timestamp.fromDate(now),
      originalServiceSubtotalInCentavos: 1_500_000,
      totalDiscountInCentavos: 150_000,
      discountedServiceSubtotalInCentavos: 1_350_000,
      items: [
        {
          targetType: "package",
          targetId: "pkg_1",
          targetName: "Grand Catering",
          discountId: created.discountId,
          title: "Christmas Flash Promo",
          discountType: "percentage",
          discountPercentage: 10,
          discountAmountInCentavos: 150_000,
          originalSubtotalInCentavos: 1_500_000,
          discountedSubtotalInCentavos: 1_350_000,
        },
      ],
      reservedDiscountIds: [created.discountId],
      reservationState: "reserved",
      releasedAt: null,
      releaseReason: null,
    },
  };

  let releaseFields = {};
  await firestore.runTransaction(async (tx) => {
    const ctx = await loadDiscountSlotReleaseContext(tx, firestore, reqData);
    releaseFields = applyDiscountSlotReleaseInTransaction(tx, {
      context: ctx,
      reason: "provider_request_rejected",
      now,
    });
  });

  assert.equal(releaseFields["discountSnapshot.reservationState"], "released");
  assert.equal(
    firestore.getRaw("providerDiscounts", created.discountId).usedBookings,
    0,
  );
  assert.equal(
    parseActiveOfferingDiscount(firestore.getRaw("packages", "pkg_1").activeDiscount)?.usedBookings,
    0,
  );

  // Second release attempt on already-released request is strictly a no-op
  const releasedReqData = {
    discountSnapshot: {
      ...reqData.discountSnapshot,
      reservationState: "released",
    },
  };
  await firestore.runTransaction(async (tx) => {
    const ctx = await loadDiscountSlotReleaseContext(tx, firestore, releasedReqData);
    assert.equal(ctx, null);
  });

  // 6. Update removes addon_1 -> clears addon_1 mirror, keeps pkg_1
  await executeUpdateProviderDiscount(
    firestore,
    "owner_1",
    {
      discountId: created.discountId,
      title: "Christmas Flash Promo v2",
      discountType: "percentage",
      discountPercentage: 15,
      discountAmountInCentavos: null,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-26T00:00:00.000Z",
      maxBookings: 5,
      targetPackageIds: ["pkg_1"],
      targetAddonIds: [],
    },
    now,
  );
  assert.equal(firestore.getRaw("addons", "addon_1").activeDiscount, null);
  assert.equal(
    parseActiveOfferingDiscount(firestore.getRaw("packages", "pkg_1").activeDiscount)
      ?.discountPercentage,
    15,
  );

  // 7. Pause clears mirror; resume restores it; delete succeeds while usedBookings === 0
  await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: created.discountId, action: "pause"},
    now,
  );
  assert.equal(firestore.getRaw("packages", "pkg_1").activeDiscount, null);

  await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: created.discountId, action: "resume"},
    now,
  );
  assert.equal(
    parseActiveOfferingDiscount(firestore.getRaw("packages", "pkg_1").activeDiscount)?.discountId,
    created.discountId,
  );

  await executeDeleteProviderDiscount(
    firestore,
    "owner_1",
    {
      discountId: created.discountId,
    },
    now,
  );
  assert.equal(
    firestore.getRaw("providerDiscounts", created.discountId),
    undefined,
  );
  assert.equal(firestore.getRaw("packages", "pkg_1").activeDiscount, null);
});

test("reactivates ended discounts directly when eligible and via update when dates, cap, or targets change", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const firestore = createMockFirestore({
    users: {
      owner_1: {role: "provider", providerId: "prov_1"},
    },
    providers: {
      prov_1: {
        ownerId: "owner_1",
        verificationStatus: "approved",
        isActive: true,
        isSuspended: false,
        isDeleted: false,
        providerServiceType: "both",
      },
    },
    packages: {
      pkg_1: {
        providerId: "prov_1",
        name: "Grand Catering",
        status: "published",
        isActive: true,
        isPublished: true,
        isDeleted: false,
        pricingModel: "per_bundle",
        price: 15000,
      },
      pkg_2: {
        providerId: "prov_1",
        name: "Family Feast",
        status: "published",
        isActive: true,
        isPublished: true,
        isDeleted: false,
        pricingModel: "per_bundle",
        price: 12000,
      },
    },
    addons: {
      addon_1: {
        providerId: "prov_1",
        name: "Event Photography",
        status: "published",
        isActive: true,
        isPublished: true,
        isAvailable: true,
        isDeleted: false,
        pricingType: "fixed",
        price: 8000,
      },
    },
    providerRequests: {},
    providerDiscounts: {},
    adminLogs: {},
  });

  const created = await executeCreateProviderDiscount(
    firestore,
    "owner_1",
    {
      title: "Holiday Special",
      discountType: "percentage",
      discountPercentage: 15,
      discountAmountInCentavos: null,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-26T00:00:00.000Z",
      maxBookings: 3,
      targetPackageIds: ["pkg_1"],
      targetAddonIds: [],
    },
    now,
  );

  // Reserve 1 slot so usedBookings = 1
  await firestore.runTransaction(async (tx) => {
    const discSnap = await tx.get(
      firestore.collection("providerDiscounts").doc(created.discountId),
    );
    const pSnap = await tx.get(firestore.collection("packages").doc("pkg_1"));
    applyDiscountReservationWritesInTransaction(tx, {
      appliedDiscountIds: [created.discountId],
      discountSnapshots: new Map([[created.discountId, discSnap]]),
      targetSnapshots: new Map([["package:pkg_1", pSnap]]),
    });
  });

  // End the promo -> clears activeDiscount mirror and records endedAt
  const ended = await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: created.discountId, action: "end"},
    now,
  );
  assert.equal(ended.status, "ended");
  assert.equal(firestore.getRaw("packages", "pkg_1").activeDiscount, null);
  assert.ok(firestore.getRaw("providerDiscounts", created.discountId).endedAt);

  // Resume and plain update (without reactivate: true) are rejected while ended
  await assert.rejects(
    () =>
      executeSetProviderDiscountStatus(
        firestore,
        "owner_1",
        {discountId: created.discountId, action: "resume"},
        now,
      ),
    /must be reactivated/u,
  );
  await assert.rejects(
    () =>
      executeUpdateProviderDiscount(
        firestore,
        "owner_1",
        {
          discountId: created.discountId,
          title: "Holiday Special",
          discountType: "percentage",
          discountPercentage: 15,
          discountAmountInCentavos: null,
          startsAt: "2026-12-10T00:00:00.000Z",
          endsAt: "2026-12-26T00:00:00.000Z",
          maxBookings: 3,
          targetPackageIds: ["pkg_1"],
          targetAddonIds: [],
        },
        now,
      ),
    /Ended discounts must be reactivated/u,
  );

  // Direct reactivate succeeds while still in-window and without conflicts
  const reactivated = await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: created.discountId, action: "reactivate"},
    now,
  );
  assert.equal(reactivated.status, "active");
  assert.equal(
    firestore.getRaw("providerDiscounts", created.discountId).endedAt,
    null,
  );
  assert.equal(
    parseActiveOfferingDiscount(firestore.getRaw("packages", "pkg_1").activeDiscount)
      ?.discountId,
    created.discountId,
  );
  assert.equal(
    parseActiveOfferingDiscount(firestore.getRaw("packages", "pkg_1").activeDiscount)
      ?.usedBookings,
    1,
  );

  // End again, then claim pkg_1 with another promo -> direct reactivate blocked by overlap
  await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: created.discountId, action: "end"},
    now,
  );
  await executeCreateProviderDiscount(
    firestore,
    "owner_1",
    {
      title: "New Year Replacement",
      discountType: "percentage",
      discountPercentage: 10,
      discountAmountInCentavos: null,
      startsAt: "2026-12-14T00:00:00.000Z",
      endsAt: "2027-01-05T00:00:00.000Z",
      maxBookings: null,
      targetPackageIds: ["pkg_1"],
      targetAddonIds: [],
    },
    now,
  );
  await assert.rejects(
    () =>
      executeSetProviderDiscountStatus(
        firestore,
        "owner_1",
        {discountId: created.discountId, action: "reactivate"},
        now,
      ),
    /now belongs to another promo/u,
  );

  // Direct reactivate after expiry is blocked
  const afterEnd = new Date("2026-12-28T00:00:00.000Z");
  await assert.rejects(
    () =>
      executeSetProviderDiscountStatus(
        firestore,
        "owner_1",
        {discountId: created.discountId, action: "reactivate"},
        afterEnd,
      ),
    /already expired/u,
  );

  // Reactivating via update rejects maxBookings <= usedBookings (1 <= 1)
  await assert.rejects(
    () =>
      executeUpdateProviderDiscount(
        firestore,
        "owner_1",
        {
          discountId: created.discountId,
          title: "Holiday Special Extended",
          discountType: "percentage",
          discountPercentage: 15,
          discountAmountInCentavos: null,
          startsAt: "2026-12-27T00:00:00.000Z",
          endsAt: "2027-01-15T00:00:00.000Z",
          maxBookings: 1,
          targetPackageIds: ["pkg_2"],
          targetAddonIds: [],
          reactivate: true,
        },
        afterEnd,
      ),
    /must be greater than the 1 booking/u,
  );

  // Reactivating via update with new future window, higher cap, and non-conflicting target succeeds
  const reactivatedViaUpdate = await executeUpdateProviderDiscount(
    firestore,
    "owner_1",
    {
      discountId: created.discountId,
      title: "Holiday Special Extended",
      discountType: "percentage",
      discountPercentage: 15,
      discountAmountInCentavos: null,
      startsAt: "2026-12-27T00:00:00.000Z",
      endsAt: "2027-01-15T00:00:00.000Z",
      maxBookings: 5,
      targetPackageIds: ["pkg_2"],
      targetAddonIds: [],
      reactivate: true,
    },
    afterEnd,
  );
  assert.equal(reactivatedViaUpdate.status, "active");
  assert.equal(
    firestore.getRaw("providerDiscounts", created.discountId).endedAt,
    null,
  );
  assert.equal(
    parseActiveOfferingDiscount(firestore.getRaw("packages", "pkg_2").activeDiscount)
      ?.discountId,
    created.discountId,
  );

  // Fixed discount direct reactivation rejects if offering price dropped below floor while ended
  const fixedPromo = await executeCreateProviderDiscount(
    firestore,
    "owner_1",
    {
      title: "Photo ₱5k Off",
      discountType: "fixed_amount",
      discountPercentage: null,
      discountAmountInCentavos: 500_000,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-26T00:00:00.000Z",
      maxBookings: null,
      targetPackageIds: [],
      targetAddonIds: ["addon_1"],
    },
    now,
  );
  await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: fixedPromo.discountId, action: "end"},
    now,
  );
  firestore.getRaw("addons", "addon_1").price = 5000;
  await assert.rejects(
    () =>
      executeSetProviderDiscountStatus(
        firestore,
        "owner_1",
        {discountId: fixedPromo.discountId, action: "reactivate"},
        now,
      ),
    /Fixed discount is too high/u,
  );
});

test("allows deleting ended or expired discounts even with usedBookings > 0 while protecting active and paused promos", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const firestore = createMockFirestore({
    users: {
      owner_1: {role: "provider", providerId: "prov_1"},
    },
    providers: {
      prov_1: {
        ownerId: "owner_1",
        verificationStatus: "approved",
        isActive: true,
        isSuspended: false,
        isDeleted: false,
        providerServiceType: "catering",
      },
    },
    packages: {
      pkg_1: {
        providerId: "prov_1",
        name: "Grand Catering",
        status: "published",
        isActive: true,
        isPublished: true,
        isDeleted: false,
        pricingModel: "per_bundle",
        price: 15000,
      },
    },
    addons: {},
    providerRequests: {},
    providerDiscounts: {},
    adminLogs: {},
  });

  const promo = await executeCreateProviderDiscount(
    firestore,
    "owner_1",
    {
      title: "Used Promo",
      discountType: "percentage",
      discountPercentage: 10,
      discountAmountInCentavos: null,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-26T00:00:00.000Z",
      maxBookings: 5,
      targetPackageIds: ["pkg_1"],
      targetAddonIds: [],
    },
    now,
  );

  // Reserve 1 booking slot
  await firestore.runTransaction(async (tx) => {
    const discSnap = await tx.get(
      firestore.collection("providerDiscounts").doc(promo.discountId),
    );
    const pSnap = await tx.get(firestore.collection("packages").doc("pkg_1"));
    applyDiscountReservationWritesInTransaction(tx, {
      appliedDiscountIds: [promo.discountId],
      discountSnapshots: new Map([[promo.discountId, discSnap]]),
      targetSnapshots: new Map([["package:pkg_1", pSnap]]),
    });
  });

  // Active and paused promos with usedBookings > 0 still cannot be deleted
  await assert.rejects(
    () =>
      executeDeleteProviderDiscount(
        firestore,
        "owner_1",
        {discountId: promo.discountId},
        now,
      ),
    /End the promo first/u,
  );
  await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: promo.discountId, action: "pause"},
    now,
  );
  await assert.rejects(
    () =>
      executeDeleteProviderDiscount(
        firestore,
        "owner_1",
        {discountId: promo.discountId},
        now,
      ),
    /End the promo first/u,
  );

  // Once ended, deletion succeeds even though usedBookings === 1
  await executeSetProviderDiscountStatus(
    firestore,
    "owner_1",
    {discountId: promo.discountId, action: "end"},
    now,
  );
  const deletedEnded = await executeDeleteProviderDiscount(
    firestore,
    "owner_1",
    {discountId: promo.discountId},
    now,
  );
  assert.equal(deletedEnded.deleted, true);
  assert.equal(
    firestore.getRaw("providerDiscounts", promo.discountId),
    undefined,
  );

  // Existing booking slot release remains safe if the promo doc was deleted
  const staleBookingReq = {
    discountSnapshot: {
      schemaVersion: 1,
      appliedAt: Timestamp.fromDate(now),
      originalServiceSubtotalInCentavos: 1_500_000,
      totalDiscountInCentavos: 150_000,
      discountedServiceSubtotalInCentavos: 1_350_000,
      items: [
        {
          targetType: "package",
          targetId: "pkg_1",
          targetName: "Grand Catering",
          discountId: promo.discountId,
          title: "Used Promo",
          discountType: "percentage",
          discountPercentage: 10,
          discountAmountInCentavos: 150_000,
          originalSubtotalInCentavos: 1_500_000,
          discountedSubtotalInCentavos: 1_350_000,
        },
      ],
      reservedDiscountIds: [promo.discountId],
      reservationState: "reserved",
      releasedAt: null,
      releaseReason: null,
    },
  };
  let releaseFields = {};
  await firestore.runTransaction(async (tx) => {
    const ctx = await loadDiscountSlotReleaseContext(tx, firestore, staleBookingReq);
    releaseFields = applyDiscountSlotReleaseInTransaction(tx, {
      context: ctx,
      reason: "provider_request_rejected",
      now,
    });
  });
  assert.equal(releaseFields["discountSnapshot.reservationState"], "released");

  // Expired promo with usedBookings > 0 can also be deleted directly and clears lingering mirrors
  const expiringPromo = await executeCreateProviderDiscount(
    firestore,
    "owner_1",
    {
      title: "Expiring Promo",
      discountType: "percentage",
      discountPercentage: 10,
      discountAmountInCentavos: null,
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-20T00:00:00.000Z",
      maxBookings: 5,
      targetPackageIds: ["pkg_1"],
      targetAddonIds: [],
    },
    now,
  );
  await firestore.runTransaction(async (tx) => {
    const discSnap = await tx.get(
      firestore.collection("providerDiscounts").doc(expiringPromo.discountId),
    );
    const pSnap = await tx.get(firestore.collection("packages").doc("pkg_1"));
    applyDiscountReservationWritesInTransaction(tx, {
      appliedDiscountIds: [expiringPromo.discountId],
      discountSnapshots: new Map([[expiringPromo.discountId, discSnap]]),
      targetSnapshots: new Map([["package:pkg_1", pSnap]]),
    });
  });

  const afterExpiry = new Date("2026-12-21T00:00:00.000Z");
  const deletedExpired = await executeDeleteProviderDiscount(
    firestore,
    "owner_1",
    {discountId: expiringPromo.discountId},
    afterExpiry,
  );
  assert.equal(deletedExpired.deleted, true);
  assert.equal(
    firestore.getRaw("providerDiscounts", expiringPromo.discountId),
    undefined,
  );
  assert.equal(firestore.getRaw("packages", "pkg_1").activeDiscount, null);
});
