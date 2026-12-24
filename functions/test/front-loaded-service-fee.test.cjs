const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const {
  allocateFrontLoadedFixedTotal,
  computeCustomerPaidDepositUpfrontInCentavos,
} = require(path.join(__dirname, "../lib/payments/platform-commission-policy.js"));

test("front-loaded fee accrues entirely on the first settlement", () => {
  assert.equal(
    allocateFrontLoadedFixedTotal({
      totalInCentavos: 2000,
      settledBeforeInCentavos: 0,
      settledAfterInCentavos: 502_000,
    }),
    2000,
  );
  assert.equal(
    allocateFrontLoadedFixedTotal({
      totalInCentavos: 2000,
      settledBeforeInCentavos: 502_000,
      settledAfterInCentavos: 1_002_000,
    }),
    0,
  );
  assert.equal(
    allocateFrontLoadedFixedTotal({
      totalInCentavos: 2000,
      settledBeforeInCentavos: 0,
      settledAfterInCentavos: 1_002_000,
    }),
    2000,
  );
});

test("customer-paid deposit upfront is service deposit plus full fee", () => {
  assert.equal(
    computeCustomerPaidDepositUpfrontInCentavos({
      serviceSubtotalInCentavos: 1_000_000,
      platformFeeInCentavos: 2000,
      serviceDepositInCentavos: 500_000,
    }),
    502_000,
  );
  assert.equal(
    computeCustomerPaidDepositUpfrontInCentavos({
      serviceSubtotalInCentavos: 1_000_000,
      platformFeeInCentavos: 2000,
      serviceDepositInCentavos: 1_000_000,
    }),
    1_002_000,
  );
});
