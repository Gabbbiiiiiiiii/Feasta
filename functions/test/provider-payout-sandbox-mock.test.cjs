const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const accountDomain = require(
  path.join(__dirname, "../lib/provider-finance/provider-payment-account-domain.js"),
);
const activationProfile = require(
  path.join(__dirname, "../lib/provider-finance/provider-payout-activation-profile.js"),
);
const paymentGatewayMode = require(
  path.join(__dirname, "../lib/payments/payment-gateway-mode.js"),
);
const transportDomain = require(
  path.join(__dirname, "../lib/provider-finance/provider-transport-verification-domain.js"),
);
const compiledSource = fs.readFileSync(
  path.join(__dirname, "../lib/provider-finance/provider-payment-account-management.js"),
  "utf8",
);

class FakeHttpsError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function createHarness({
  gatewayMode = "sandbox_mock",
  initialPayoutAccount = null,
  businessRegistrationType = "registered_business",
  ownerPhone = "+639171234567",
  payMongoHandlers = {},
} = {}) {
  const providerId = "provider_demo_01";
  const ownerId = "uid_provider_01";
  const docs = new Map([
    [`users/${ownerId}`, {role: "provider", providerId, status: "active"}],
    [
      `providers/${providerId}`,
      {
        ownerId,
        ownerEmail: "provider@example.com",
        ownerPhone,
        businessName: "FEASTA Demo Catering",
        description: "Demo catering provider",
        businessRegistrationType,
        verificationStatus: "approved",
        status: "active",
      },
    ],
  ]);

  if (initialPayoutAccount) {
    docs.set(`providerPaymentAccounts/${providerId}`, {...initialPayoutAccount});
  }

  const payMongoCalls = [];
  const makeRef = (collectionName, docId) => {
    const key = `${collectionName}/${docId}`;
    return {
      key,
      async get() {
        const data = docs.get(key);
        return {
          exists: data !== undefined,
          data: () => (data ? {...data} : undefined),
        };
      },
      async update(patch) {
        const current = docs.get(key);
        if (!current) {
          throw new Error(`Missing document ${key}`);
        }
        docs.set(key, {...current, ...patch});
      },
    };
  };

  const db = {
    collection(collectionName) {
      return {
        doc(docId) {
          return makeRef(collectionName, docId);
        },
      };
    },
    async runTransaction(handler) {
      const tx = {
        get: (ref) => ref.get(),
        create(ref, data) {
          if (docs.has(ref.key)) {
            throw new Error(`Document already exists: ${ref.key}`);
          }
          docs.set(ref.key, {...data});
        },
        update(ref, patch) {
          const current = docs.get(ref.key);
          if (!current) {
            throw new Error(`Missing document: ${ref.key}`);
          }
          docs.set(ref.key, {...current, ...patch});
        },
      };
      return handler(tx);
    },
  };

  const previousMode = process.env.PAYMENT_GATEWAY_MODE;
  if (gatewayMode === undefined) {
    delete process.env.PAYMENT_GATEWAY_MODE;
  } else {
    process.env.PAYMENT_GATEWAY_MODE = gatewayMode;
  }

  const mocks = {
    "node:crypto": require("node:crypto"),
    "firebase-functions/params": {
      defineSecret: () => ({value: () => "sk_test_unused"}),
    },
    "firebase-functions/v2/https": {
      HttpsError: FakeHttpsError,
      onCall: (_options, handler) => handler,
    },
    "../shared/auth.js": {
      requireAuth: () => ({uid: ownerId}),
    },
    "../shared/authorization.js": {
      requireRole: async () => undefined,
    },
    "../shared/constants.js": {
      USER_ROLES: {provider: "provider"},
      isApprovedProviderForOperations: () => true,
    },
    "../shared/function-options.js": {
      appCheckCallableOptions: {region: "asia-southeast1", enforceAppCheck: true},
    },
    "../shared/firestore.js": {db},
    "../shared/logger.js": {logWarning: () => undefined},
    "../shared/rate-limit.js": {enforceCallableRateLimit: async () => undefined},
    "../shared/timestamps.js": {serverTimestamp: () => "SERVER_TIMESTAMP"},
    "../shared/validation.js": {
      normalizePhilippineMobile: (value) => value ?? null,
    },
    "../payments/payment-gateway-mode.js": paymentGatewayMode,
    "./provider-payment-account-domain.js": accountDomain,
    "./provider-payout-activation-profile.js": activationProfile,
    "./provider-transport-verification-domain.js": transportDomain,
    "./provider-payment-relationship-domain.js": {
      providerPaymentRelationshipSnapshot: () => {
        throw new Error("Unexpected relationship snapshot call");
      },
    },
    "./paymongo-linked-account-client.js": {
      PayMongoLinkedAccountRequestError: class extends Error {},
      createPayMongoChildAccount: async (input) => {
        payMongoCalls.push(["createPayMongoChildAccount", input]);
        if (payMongoHandlers.createPayMongoChildAccount) {
          return payMongoHandlers.createPayMongoChildAccount(input);
        }
        throw new Error("Unexpected PayMongo call in sandbox_mock mode");
      },
      createPayMongoIdentityVerificationSession: async (input) => {
        payMongoCalls.push(["createPayMongoIdentityVerificationSession", input]);
        if (payMongoHandlers.createPayMongoIdentityVerificationSession) {
          return payMongoHandlers.createPayMongoIdentityVerificationSession(input);
        }
        throw new Error("Unexpected PayMongo call in sandbox_mock mode");
      },
      retrievePayMongoLinkedAccount: async (input) => {
        payMongoCalls.push(["retrievePayMongoLinkedAccount", input]);
        if (payMongoHandlers.retrievePayMongoLinkedAccount) {
          return payMongoHandlers.retrievePayMongoLinkedAccount(input);
        }
        throw new Error("Unexpected PayMongo call in sandbox_mock mode");
      },
      retrievePayMongoLinkedAccountInvitation: async (input) => {
        payMongoCalls.push(["retrievePayMongoLinkedAccountInvitation", input]);
        throw new Error("Unexpected PayMongo invitation call in sandbox_mock mode");
      },
      retrievePayMongoLinkedAccountRelationship: async (input) => {
        payMongoCalls.push(["retrievePayMongoLinkedAccountRelationship", input]);
        throw new Error("Unexpected PayMongo relationship call");
      },
      findPayMongoLinkedAccountRelationship: async (input) => {
        payMongoCalls.push(["findPayMongoLinkedAccountRelationship", input]);
        throw new Error("Unexpected PayMongo relationship discovery call");
      },
      updatePayMongoChildAccount: async () => {
        throw new Error("Unexpected PayMongo update call");
      },
      activatePayMongoChildAccount: async () => {
        throw new Error("Unexpected PayMongo activate call");
      },
      buildPayMongoLinkedAccountSignupUrl: () => "https://dashboard.paymongo.com/signup",
    },
  };

  const sandbox = {exports: {}, require: (id) => mocks[id] ?? require(id)};
  vm.runInNewContext(compiledSource, sandbox);

  const restore = () => {
    if (previousMode === undefined) {
      delete process.env.PAYMENT_GATEWAY_MODE;
    } else {
      process.env.PAYMENT_GATEWAY_MODE = previousMode;
    }
  };

  return {
    providerId,
    ownerId,
    docs,
    payMongoCalls,
    start: (data = {}) => sandbox.exports.startProviderPayoutOnboarding({data}),
    refresh: (data = {}) => sandbox.exports.refreshProviderPayoutAccount({data}),
    restore,
  };
}

test("sandbox_mock startProviderPayoutOnboarding creates a ready sandbox account without calling PayMongo", async () => {
  const h = createHarness({gatewayMode: "sandbox_mock"});
  try {
    const result = await h.start();

    assert.equal(h.payMongoCalls.length, 0);
    assert.deepEqual({...result}, {
      setupStatus: "ready",
      payoutReady: true,
      linkedAccountType: "merchant",
      invitationStatus: null,
      activationStatus: "activated",
      onboardingUrl: null,
    });

    const stored = h.docs.get(`providerPaymentAccounts/${h.providerId}`);
    assert.equal(stored.schemaVersion, 1);
    assert.equal(stored.providerId, h.providerId);
    assert.equal(stored.ownerId, h.ownerId);
    assert.equal(stored.linkedAccountType, "merchant");
    assert.equal(stored.setupStatus, "ready");
    assert.equal(stored.payoutReady, true);
    assert.equal(stored.activationStatus, "activated");
    assert.equal(stored.identityVerificationStatus, "passed");
    assert.equal(stored.gatewayMode, "sandbox_mock");
    assert.equal(stored.gatewayLastStatusCode, null);
    assert.equal(stored.settlementTransportMode, "disabled");
    assert.equal(stored.settlementTransportReady, false);
    assert.match(stored.paymongoAccountId, /^org_sandbox_[a-f0-9]{24}$/u);
    assert.equal(
      accountDomain.providerPayoutReadinessReason({
        payoutSetupRequired: true,
        providerId: h.providerId,
        account: stored,
      }),
      null,
    );
  } finally {
    h.restore();
  }
});

test("sandbox_mock startProviderPayoutOnboarding recovers an account rejected with prior PayMongo 401", async () => {
  const h = createHarness({
    gatewayMode: "sandbox_mock",
    initialPayoutAccount: {
      schemaVersion: 1,
      providerId: "provider_demo_01",
      ownerId: "uid_provider_01",
      linkedAccountType: "merchant",
      setupStatus: "action_required",
      payoutReady: false,
      invitationId: null,
      invitationStatus: null,
      paymongoAccountId: null,
      activationStatus: null,
      inviteCreationState: "rejected",
      gatewayLastStatusCode: 401,
      relationshipId: null,
      relationshipStatus: "unknown",
      settlementTransportMode: "disabled",
      settlementTransportReady: false,
    },
  });
  try {
    const result = await h.start();
    const stored = h.docs.get(`providerPaymentAccounts/${h.providerId}`);

    assert.equal(h.payMongoCalls.length, 0);
    assert.equal(result.setupStatus, "ready");
    assert.equal(result.payoutReady, true);
    assert.equal(result.onboardingUrl, null);
    assert.equal(stored.gatewayLastStatusCode, null);
    assert.equal(stored.setupStatus, "ready");
    assert.equal(stored.payoutReady, true);
    assert.equal(stored.settlementTransportReady, false);
    assert.match(stored.paymongoAccountId, /^org_sandbox_[a-f0-9]{24}$/u);
  } finally {
    h.restore();
  }
});

test("sandbox_mock startProviderPayoutOnboarding still rejects mismatched ownership and browser authority", async () => {
  const h = createHarness({
    gatewayMode: "sandbox_mock",
    initialPayoutAccount: {
      schemaVersion: 1,
      providerId: "provider_demo_01",
      ownerId: "uid_other_owner",
      linkedAccountType: "merchant",
      setupStatus: "action_required",
      payoutReady: false,
      paymongoAccountId: null,
    },
  });
  try {
    await assert.rejects(
      () => h.start({payoutReady: true}),
      (error) => error.code === "invalid-argument",
    );
    await assert.rejects(
      () => h.start(),
      (error) => error.code === "failed-precondition" && /linkage is invalid/u.test(error.message),
    );
    assert.equal(h.payMongoCalls.length, 0);
  } finally {
    h.restore();
  }
});

test("sandbox_mock refreshProviderPayoutAccount refreshes without calling PayMongo and keeps transport disabled", async () => {
  const h = createHarness({
    gatewayMode: "sandbox_mock",
    initialPayoutAccount: {
      schemaVersion: 1,
      providerId: "provider_demo_01",
      ownerId: "uid_provider_01",
      linkedAccountType: "merchant",
      setupStatus: "ready",
      payoutReady: true,
      paymongoAccountId: "org_sandbox_0123456789abcdef01234567",
      activationStatus: "activated",
      gatewayMode: "sandbox_mock",
      gatewayLastStatusCode: 401,
      settlementTransportMode: "disabled",
      settlementTransportReady: false,
    },
  });
  try {
    const result = await h.refresh();
    const stored = h.docs.get(`providerPaymentAccounts/${h.providerId}`);

    assert.equal(h.payMongoCalls.length, 0);
    assert.equal(result.setupStatus, "ready");
    assert.equal(result.payoutReady, true);
    assert.equal(result.activationStatus, "activated");
    assert.equal(stored.gatewayLastStatusCode, null);
    assert.equal(stored.settlementTransportMode, "disabled");
    assert.equal(stored.settlementTransportReady, false);
  } finally {
    h.restore();
  }
});

test("sandbox_mock refreshProviderPayoutAccount rejects when no account or invitation exists", async () => {
  const h = createHarness({
    gatewayMode: "sandbox_mock",
    initialPayoutAccount: {
      schemaVersion: 1,
      providerId: "provider_demo_01",
      ownerId: "uid_provider_01",
      linkedAccountType: "merchant",
      setupStatus: "action_required",
      payoutReady: false,
      paymongoAccountId: null,
      invitationId: null,
      gatewayLastStatusCode: 401,
    },
  });
  try {
    await assert.rejects(
      () => h.refresh(),
      (error) =>
        error.code === "failed-precondition" &&
        error.details?.reason === "payout_setup_missing",
    );
    assert.equal(h.payMongoCalls.length, 0);
  } finally {
    h.restore();
  }
});

test("paymongo mode preserves live PayMongo child-account onboarding path", async () => {
  const h = createHarness({
    gatewayMode: "paymongo",
    payMongoHandlers: {
      createPayMongoChildAccount: async () => ({
        accountId: "org_live_child_001",
        accountType: "merchant",
        activationStatus: "pending",
        identityVerificationStatus: "pending",
        relationshipId: null,
        legalIdentityPresent: false,
      }),
      createPayMongoIdentityVerificationSession: async () => ({
        verificationId: "verif_live_001",
        hostedUrl: "https://verify.paymongo.com/session/live",
      }),
    },
  });
  try {
    const result = await h.start();

    assert.equal(h.payMongoCalls.length, 2);
    assert.equal(h.payMongoCalls[0][0], "createPayMongoChildAccount");
    assert.equal(h.payMongoCalls[1][0], "createPayMongoIdentityVerificationSession");
    assert.equal(result.setupStatus, "onboarding");
    assert.equal(result.payoutReady, false);
    assert.equal(result.onboardingUrl, "https://verify.paymongo.com/session/live");
  } finally {
    h.restore();
  }
});
