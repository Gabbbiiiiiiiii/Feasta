"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const adminApp = require("firebase-admin/app");
if (!adminApp.getApps().length) {
  adminApp.initializeApp({projectId: "demo-feasta-test"});
}

const {plainText} = require("../lib/packages/v2-validation.js");
const {parsePackageInput} = require("../lib/packages/package-domain.js");
const {parseV2DraftWrite} = require("../lib/packages/provider-package-drafts-v2.js");

const source = fs.readFileSync(
  path.join(__dirname, "../src/packages/provider-package-drafts-v2.ts"),
  "utf8"
).replaceAll("\r\n", "\n");

function validateDescription(value, options) {
  if (typeof value !== "string") {
    throw new Error("INVALID_NAME");
  }

  // Mirrors the reviewed expression in parseV2DraftWrite.
  const allowEmptyDescription = options?.allowEmptyDescription === true && value === "";
  plainText(
    value.replace(/\r\n|\n/gu, ""),
    allowEmptyDescription ? 0 : 10,
    5000,
    "INVALID_NAME"
  );

  return value;
}

function validLegacyPackageInput(overrides = {}) {
  return {
    name: "Busog Na Set",
    description: "16-inch bilao good for 10 pax\n2kg lechon belly",
    eventType: "birthday",
    serviceCategoryCode: "catering_service",
    price: 1850,
    serviceOptions: {
      drop_off: {price: 1850, includedServices: ["Disposable utensils"]},
    },
    themeOptions: [],
    paymentPolicy: "full_payment",
    depositPercentage: 100,
    minimumGuests: 10,
    maximumGuests: 20,
    imageUrl: "",
    imageUrls: [],
    foodInclusions: ["Main: Lechon belly"],
    decorInclusions: [],
    furnitureInclusions: [],
    serviceInclusions: [],
    ...overrides,
  };
}

function validV2DraftInput(overrides = {}) {
  return {
    sharedContractVersion: 2,
    offerSchemaVersion: 2,
    occasionSchemaVersion: 2,
    occasionScope: "specific",
    occasionIds: ["birthday"],
    idempotencyKey: "1234567890abcdef",
    name: "Busog Na Set",
    description: "16-inch bilao good for 10 pax\n2kg lechon belly",
    serviceCategoryCode: "catering_service",
    pricingModel: "per_bundle",
    offerStructure: "fixed",
    price: 1850,
    serviceOptions: {
      drop_off: {price: 1850, includedServices: ["Disposable utensils"]},
    },
    themeOptions: [],
    paymentPolicy: "full_payment",
    depositPercentage: 100,
    minimumGuests: 10,
    maximumGuests: 20,
    imageUrl: "",
    imageUrls: [],
    foodInclusions: ["Main: Lechon belly"],
    decorInclusions: [],
    furnitureInclusions: [],
    serviceInclusions: [],
    ...overrides,
  };
}

test("V2 draft parser contains the reviewed required description validation", () => {
  assert.ok(
    source.includes(
      'const allowEmptyDescription = options?.allowEmptyDescription === true && input.description === "";'
    )
  );
  assert.ok(
    source.includes(
      'plainText(input.description.replace(/\\r\\n|\\n/gu, ""), allowEmptyDescription ? 0 : 10, 5000, "INVALID_NAME");'
    )
  );
});

test("empty description is rejected by default", () => {
  assert.throws(() => validateDescription(""));
  assert.throws(() => parsePackageInput(validLegacyPackageInput({description: ""})));
  assert.throws(() => parseV2DraftWrite(validV2DraftInput({description: ""}), false));
});

test("whitespace and newline-only description is rejected", () => {
  assert.throws(() => validateDescription("   \n\n   "));
  assert.throws(() => validateDescription("\n\n\n\n\n\n\n\n\n\n"));
  assert.throws(() => parseV2DraftWrite(validV2DraftInput({description: "   \n\n   "}), false));
});

test("legacy read/recovery opt-in still allows empty description", () => {
  assert.equal(validateDescription("", {allowEmptyDescription: true}), "");
  assert.equal(
    parsePackageInput(validLegacyPackageInput({description: ""}), {allowEmptyDescription: true}).description,
    ""
  );
  assert.equal(
    parseV2DraftWrite(validV2DraftInput({description: ""}), false, {allowEmptyDescription: true}).base.description,
    ""
  );
});

test("multiline food measurement description is accepted by legacy and V2 parsers", () => {
  const details = "16-inch bilao (good for 10 pax)\n2kg lechon belly\n500g pansit canton";
  assert.equal(parsePackageInput(validLegacyPackageInput({description: details})).description, details);
  assert.equal(parseV2DraftWrite(validV2DraftInput({description: details}), false).base.description, details);
});

test("single-line description remains valid", () => {
  const value = "A complete catering package.";
  assert.equal(validateDescription(value), value);
});

test("LF paragraphs are accepted and preserved exactly", () => {
  const value = "First paragraph.\n\nSecond paragraph.";
  assert.equal(validateDescription(value), value);
});

test("CRLF paragraphs are accepted and preserved exactly", () => {
  const value = "First paragraph.\r\n\r\nSecond paragraph.";
  assert.equal(validateDescription(value), value);
});

test("standalone carriage return is rejected", () => {
  assert.throws(() =>
    validateDescription("First paragraph.\rSecond paragraph.")
  );
});

test("tab control character is rejected", () => {
  assert.throws(() =>
    validateDescription("First paragraph.\tSecond paragraph.")
  );
});

test("zero-width character is rejected", () => {
  assert.throws(() =>
    validateDescription("First paragraph.\u200BSecond paragraph.")
  );
});

test("malformed UTF-16 surrogate is rejected", () => {
  assert.throws(() =>
    validateDescription("First paragraph.\uD800Second paragraph.")
  );
});

test("description shorter than minimum is rejected", () => {
  assert.throws(() => validateDescription("Short"));
});

test("name validation continues rejecting newlines", () => {
  assert.throws(() =>
    plainText("Invalid\nPackage", 2, 80, "INVALID_NAME")
  );
});
