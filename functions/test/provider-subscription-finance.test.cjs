const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  companySubscriptionCreditLedgerId,
  companySubscriptionWithdrawalId,
  companySubscriptionWithdrawalLedgerId,
  emptyCompanySubscriptionWallet,
  parseCompanySubscriptionWallet,
  planCompanySubscriptionCredit,
  planCompanySubscriptionWithdrawal,
} = require(path.join(
  __dirname,
  "../lib/provider-subscription/company-subscription-finance-domain.js",
));

const {
  activatePremiumEntitlementWrite,
  mapCatalog,
  mapEntitlement,
  planSubscriptionReconciliationTransition,
  settleProviderSubscriptionPaymentInTransaction,
} = require(path.join(
  __dirname,
  "../lib/provider-subscription/provider-subscription-domain.js",
));

function createInMemoryFirestore(initialDocs = {}) {
  const store = new Map(Object.entries(initialDocs));

  const makeRef = (docPath) => ({
    path: docPath,
    id: docPath.split("/").pop(),
  });

  const db = {
    collection(collectionName) {
      return {
        doc(docId) {
          return makeRef(`${collectionName}/${docId}`);
        },
      };
    },
  };

  const transaction = {
    async get(ref) {
      const exists = store.has(ref.path);
      return {
        exists,
        id: ref.id,
        data: () => (exists ? store.get(ref.path) : undefined),
      };
    },
    set(ref, data, options) {
      if (options && options.merge && store.has(ref.path)) {
        store.set(ref.path, {...store.get(ref.path), ...data});
      } else {
        store.set(ref.path, {...data});
      }
    },
    create(ref, data) {
      if (store.has(ref.path)) {
        throw new Error(`Document already exists: ${ref.path}`);
      }
      store.set(ref.path, {...data});
    },
    update(ref, data) {
      if (!store.has(ref.path)) {
        throw new Error(`Document does not exist: ${ref.path}`);
      }
      store.set(ref.path, {...store.get(ref.path), ...data});
    },
  };

  return {db, transaction, store};
}

test("parseCompanySubscriptionWallet returns empty wallet for missing doc and parses valid balances", () => {
  assert.deepEqual(
    parseCompanySubscriptionWallet(null),
    emptyCompanySubscriptionWallet(),
  );
  assert.deepEqual(
    parseCompanySubscriptionWallet({
      currency: "PHP",
      availableBalanceInCentavos: 149_800,
      totalCollectedInCentavos: 199_800,
      withdrawnInCentavos: 50_000,
    }),
    {
      schemaVersion: 1,
      currency: "PHP",
      availableBalanceInCentavos: 149_800,
      totalCollectedInCentavos: 199_800,
      withdrawnInCentavos: 50_000,
    },
  );
  assert.throws(
    () =>
      parseCompanySubscriptionWallet({
        availableBalanceInCentavos: -1,
      }),
    /available balance is invalid/u,
  );
});

test("planCompanySubscriptionCredit credits once and is idempotent on replay", () => {
  const first = planCompanySubscriptionCredit({
    wallet: emptyCompanySubscriptionWallet(),
    amountInCentavos: 49_900,
    alreadyCredited: false,
  });
  assert.equal(first.applied, true);
  assert.equal(first.wallet.availableBalanceInCentavos, 49_900);
  assert.equal(first.wallet.totalCollectedInCentavos, 49_900);
  assert.equal(first.wallet.withdrawnInCentavos, 0);

  const replay = planCompanySubscriptionCredit({
    wallet: first.wallet,
    amountInCentavos: 49_900,
    alreadyCredited: true,
  });
  assert.equal(replay.applied, false);
  assert.equal(replay.wallet.availableBalanceInCentavos, 49_900);
  assert.equal(replay.wallet.totalCollectedInCentavos, 49_900);
});

test("planCompanySubscriptionWithdrawal validates bounds and updates balances", () => {
  const wallet = {
    schemaVersion: 1,
    currency: "PHP",
    availableBalanceInCentavos: 99_900,
    totalCollectedInCentavos: 99_900,
    withdrawnInCentavos: 0,
  };

  assert.throws(
    () => planCompanySubscriptionWithdrawal({wallet, amountInCentavos: 0}),
    /greater than zero/u,
  );
  assert.throws(
    () =>
      planCompanySubscriptionWithdrawal({wallet, amountInCentavos: 100_000}),
    /cannot exceed available/u,
  );

  const planned = planCompanySubscriptionWithdrawal({
    wallet,
    amountInCentavos: 40_000,
  });
  assert.equal(planned.wallet.availableBalanceInCentavos, 59_900);
  assert.equal(planned.wallet.totalCollectedInCentavos, 99_900);
  assert.equal(planned.wallet.withdrawnInCentavos, 40_000);
});

test("deterministic IDs format cleanly for credit, withdrawal, and withdrawal ledger", () => {
  const creditId = companySubscriptionCreditLedgerId("psub_123456");
  const withdrawalId = companySubscriptionWithdrawalId("req_abcdef12");
  const ledgerId = companySubscriptionWithdrawalLedgerId(withdrawalId);
  assert.equal(creditId, "sub_credit_psub_123456");
  assert.equal(withdrawalId, "sub_wd_req_abcdef12");
  assert.equal(ledgerId, "sub_wd_ledger_sub_wd_req_abcdef12");
});

test("activatePremiumEntitlementWrite respects live admin catalog values and extends early renewal", () => {
  const {db, transaction, store} = createInMemoryFirestore();
  const customCatalog = mapCatalog({
    billingPeriodDays: 45,
    gracePeriodDays: 5,
    catalogVersion: 3,
    basic: {
      priceInCentavos: 0,
      maxPublishedPackages: 4,
      maxPublishedAddonServices: 4,
      maxPackageGalleryImages: 6,
    },
    premium: {
      priceInCentavos: 149_900,
      introPriceInCentavos: 79_900,
      maxPackageGalleryImages: 42,
      discoveryBoostWeight: 250,
    },
  });
  const existingEntitlement = mapEntitlement("prov_1", {
    tier: "premium",
    status: "active",
    currentPeriodEndAt: "2026-06-20T00:00:00.000Z",
    paymentCount: 1,
    totalPaidInCentavos: 79_900,
  });

  const result = activatePremiumEntitlementWrite({
    transaction,
    db,
    providerId: "prov_1",
    catalog: customCatalog,
    existingEntitlement,
    priceInCentavos: 149_900,
    catalogVersion: 3,
    introUsed: true,
    paymentId: "psub_renew_001",
    now: new Date("2026-06-10T00:00:00.000Z"),
  });

  // Extended 45 days from 2026-06-20 (existing period end), not 2026-06-10
  assert.equal(result.periodStartAt.toISOString(), "2026-06-20T00:00:00.000Z");
  assert.equal(result.periodEndAt.toISOString(), "2026-08-04T00:00:00.000Z");

  const subDoc = store.get("providerSubscriptions/prov_1");
  assert.equal(subDoc.paymentCount, 2);
  assert.equal(subDoc.totalPaidInCentavos, 229_800);
  assert.equal(subDoc.lastPaymentId, "psub_renew_001");

  const providerDoc = store.get("providers/prov_1");
  assert.equal(providerDoc.isPremiumSubscriber, true);
  assert.equal(providerDoc.subscriptionDiscoveryBoost, 250);
  assert.equal(providerDoc.subscriptionTier, "premium");
});

test("settleProviderSubscriptionPaymentInTransaction credits companyFinance/subscriptions exactly once", async () => {
  const paymentId = "psub_tx_001";
  const paymentData = {
    paymentId,
    providerId: "prov_9",
    ownerUid: "user_9",
    tier: "premium",
    amountInCentavos: 49_900,
    usingIntro: true,
    catalogVersion: 2,
    status: "pending",
    gatewayMode: "sandbox_mock",
  };
  const {db, transaction, store} = createInMemoryFirestore({
    [`providerSubscriptionPayments/${paymentId}`]: paymentData,
    "appSettings/providerSubscriptions": {
      billingPeriodDays: 30,
      gracePeriodDays: 7,
      catalogVersion: 2,
      premium: {
        priceInCentavos: 99_900,
        introPriceInCentavos: 49_900,
        maxPackageGalleryImages: 25,
        discoveryBoostWeight: 180,
      },
    },
  });

  const paymentRef = db.collection("providerSubscriptionPayments").doc(paymentId);
  const first = await settleProviderSubscriptionPaymentInTransaction({
    transaction,
    db,
    paymentId,
    paymentRef,
    paymentData,
    paymentMethod: "gcash",
    now: new Date("2026-07-01T00:00:00.000Z"),
  });

  assert.equal(first.applied, true);
  assert.equal(first.duplicate, false);

  const wallet = store.get("companyFinance/subscriptions");
  assert.equal(wallet.availableBalanceInCentavos, 49_900);
  assert.equal(wallet.totalCollectedInCentavos, 49_900);
  assert.equal(wallet.withdrawnInCentavos, 0);

  const ledger = store.get(
    `companySubscriptionLedgerEntries/${companySubscriptionCreditLedgerId(paymentId)}`,
  );
  assert.equal(ledger.entryType, "subscription_payment_credited");
  assert.equal(ledger.amountInCentavos, 49_900);
  assert.equal(ledger.providerId, "prov_9");

  const updatedPayment = store.get(`providerSubscriptionPayments/${paymentId}`);
  assert.equal(updatedPayment.status, "paid");
  assert.equal(updatedPayment.paymentMethod, "gcash");

  // Replay with stale paymentData still sees existing ledger doc and never double-credits
  const replay = await settleProviderSubscriptionPaymentInTransaction({
    transaction,
    db,
    paymentId,
    paymentRef,
    paymentData,
    paymentMethod: "gcash",
    now: new Date("2026-07-01T00:00:00.000Z"),
  });
  assert.equal(replay.applied, false);
  assert.equal(replay.duplicate, true);
  assert.equal(store.get("companyFinance/subscriptions").availableBalanceInCentavos, 49_900);
});

test("planSubscriptionReconciliationTransition moves active -> grace -> lapsed and clears boost", () => {
  const catalog = mapCatalog({gracePeriodDays: 5});
  const activeExpired = mapEntitlement("prov_1", {
    tier: "premium",
    status: "active",
    currentPeriodEndAt: "2026-07-01T00:00:00.000Z",
    cancelAtPeriodEnd: false,
  });

  // Still inside active period -> null
  assert.equal(
    planSubscriptionReconciliationTransition({
      catalog,
      entitlement: activeExpired,
      nowMs: Date.parse("2026-06-30T23:59:00.000Z"),
    }),
    null,
  );

  // Day 2 past period end -> enters grace
  const gracePlan = planSubscriptionReconciliationTransition({
    catalog,
    entitlement: activeExpired,
    nowMs: Date.parse("2026-07-03T00:00:00.000Z"),
  });
  assert.equal(gracePlan.transitionKind, "entered_grace");
  assert.equal(gracePlan.nextTier, "premium");
  assert.equal(gracePlan.nextStatus, "grace");
  assert.equal(gracePlan.features.premiumFeaturesActive, true);

  // Already in grace during grace window -> no duplicate transition
  assert.equal(
    planSubscriptionReconciliationTransition({
      catalog,
      entitlement: {...activeExpired, status: "grace"},
      nowMs: Date.parse("2026-07-04T00:00:00.000Z"),
    }),
    null,
  );

  // Past 5-day grace window -> lapses to basic with 0 boost
  const lapsePlan = planSubscriptionReconciliationTransition({
    catalog,
    entitlement: {...activeExpired, status: "grace"},
    nowMs: Date.parse("2026-07-07T00:00:00.000Z"),
  });
  assert.equal(lapsePlan.transitionKind, "lapsed");
  assert.equal(lapsePlan.nextTier, "basic");
  assert.equal(lapsePlan.nextStatus, "lapsed");
  assert.equal(lapsePlan.features.premiumFeaturesActive, false);
  assert.equal(lapsePlan.features.discoveryBoostWeight, 0);
  assert.equal(lapsePlan.features.showPremiumBadge, false);

  // cancelAtPeriodEnd skips grace and lapses immediately after period end
  const cancelAtEndLapse = planSubscriptionReconciliationTransition({
    catalog,
    entitlement: {...activeExpired, cancelAtPeriodEnd: true},
    nowMs: Date.parse("2026-07-01T00:05:00.000Z"),
  });
  assert.equal(cancelAtEndLapse.transitionKind, "lapsed");
  assert.equal(cancelAtEndLapse.nextTier, "basic");
});

test("settleProviderSubscriptionPaymentInTransaction notifies active admins once without duplicates", async () => {
  const paymentId = "psub_notify_admin_01";
  const paymentData = {
    providerId: "prov_1",
    providerBusinessName: "Fiesta Kitchen",
    planId: "premium",
    planName: "Premium",
    status: "pending",
    amountInCentavos: 99_900,
    catalogVersion: 2,
    gatewayMode: "sandbox_mock",
  };
  const {db, transaction, store} = createInMemoryFirestore({
    [`providerSubscriptionPayments/${paymentId}`]: paymentData,
  });

  const settled = await settleProviderSubscriptionPaymentInTransaction({
    transaction,
    db,
    paymentId,
    paymentRef: db.collection("providerSubscriptionPayments").doc(paymentId),
    paymentData,
    adminRecipientIds: ["admin_1", "admin_2", "admin_1"],
    now: new Date("2026-12-10T05:30:00.000Z"),
  });

  assert.equal(settled.applied, true);

  const notifications = [...store.entries()]
    .filter(([key]) => key.startsWith("notifications/"))
    .map(([, value]) => value);

  assert.equal(notifications.length, 2);
  assert.deepEqual(
    notifications.map((n) => n.userId).sort(),
    ["admin_1", "admin_2"],
  );
  assert.equal(notifications[0].type, "provider_subscription_paid");
  assert.equal(notifications[0].relatedCollection, "providerSubscriptionPayments");
  assert.equal(notifications[0].relatedId, paymentId);
  assert.equal(notifications[0].title, "Provider subscribed to Premium");
  assert.match(notifications[0].message, /Fiesta Kitchen paid ₱999 for Premium/u);

  // Replaying after credit ledger exists creates zero extra notifications
  const replay = await settleProviderSubscriptionPaymentInTransaction({
    transaction,
    db,
    paymentId,
    paymentRef: db.collection("providerSubscriptionPayments").doc(paymentId),
    paymentData,
    adminRecipientIds: ["admin_1", "admin_2"],
  });
  assert.equal(replay.duplicate, true);
  assert.equal(
    [...store.keys()].filter((key) => key.startsWith("notifications/")).length,
    2,
  );
});
