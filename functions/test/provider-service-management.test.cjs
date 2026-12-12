const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "../src");
const source = (relative) =>
  readFileSync(path.join(root, relative), "utf8").replaceAll("\r\n", "\n");

const serviceManagement = source("providers/provider-service-management.ts");
const index = source("index.ts");

function callableSection(name) {
  const start = serviceManagement.indexOf(`export const ${name} = onCall(`);
  assert.ok(start >= 0, `${name} must be defined`);
  const nextExport = serviceManagement.indexOf("\nexport ", start + 1);
  return nextExport >= 0
    ? serviceManagement.slice(start, nextExport)
    : serviceManagement.slice(start);
}

test("provider service lifecycle callables are exported from index", () => {
  for (const name of [
    "createProviderService",
    "updateProviderService",
    "publishProviderService",
    "archiveProviderService",
    "unarchiveProviderService",
    "deleteProviderService",
  ]) {
    assert.ok(index.includes(name), `${name} must be exported from index.ts`);
  }
});

test("archiveProviderService enforces active customer booking guard and removes public visibility", () => {
  const section = callableSection("archiveProviderService");
  for (const control of [
    "requireAuth(request)",
    "requireRole",
    "enforceCallableRateLimit",
    "appCheckCallableOptions",
    "rejectUnknownFields",
    "requireOwnedServiceProvider",
    "assertOwnedService",
    'current.status !== "published"',
    "assertNoActiveCustomerBookingsForService",
    'action: "archived"',
    'status:\n              "archived"',
    "isPublished:\n              false",
    "isActive:\n              false",
    "isAvailable:\n              false",
    "publishedAt:\n              null",
    "writeAuditLogInTransaction",
  ]) {
    assert.ok(
      section.includes(control),
      `archiveProviderService is missing ${control}`,
    );
  }
});

test("unarchiveProviderService restores archived services to private drafts", () => {
  const section = callableSection("unarchiveProviderService");
  for (const control of [
    "requireAuth(request)",
    "requireRole",
    "enforceCallableRateLimit",
    "appCheckCallableOptions",
    "rejectUnknownFields",
    "requireOwnedServiceProvider",
    "assertOwnedService",
    "current.isDeleted === true",
    'current.status !== "archived"',
    'status:\n              "draft"',
    "isPublished:\n              false",
    "isActive:\n              false",
    "isAvailable:\n              false",
    "publishedAt:\n              null",
    "archivedAt:\n              null",
    "provider_service.unarchived",
    "writeAuditLogInTransaction",
  ]) {
    assert.ok(
      section.includes(control),
      `unarchiveProviderService is missing ${control}`,
    );
  }
});

test("deleteProviderService soft-deletes only draft or archived services with active booking guard", () => {
  const section = callableSection("deleteProviderService");
  for (const control of [
    "requireAuth(request)",
    "requireRole",
    "enforceCallableRateLimit",
    "appCheckCallableOptions",
    "rejectUnknownFields",
    "requireOwnedServiceProvider",
    "assertOwnedService",
    "current.isDeleted === true",
    'current.status !== "draft"',
    'current.status !== "archived"',
    "assertNoActiveCustomerBookingsForService",
    'action: "deleted"',
    "isDeleted:\n              true",
    "provider_draft_delete",
    "provider_archived_delete",
    "provider_service.deleted",
    "writeAuditLogInTransaction",
  ]) {
    assert.ok(
      section.includes(control),
      `deleteProviderService is missing ${control}`,
    );
  }

  assert.equal(
    section.includes(".delete("),
    false,
    "deleteProviderService must use soft delete only",
  );
});

test("providerRequestReferencesService matches direct serviceId, services array, and selectedAddOns", () => {
  assert.ok(
    serviceManagement.includes("data.serviceId === serviceId"),
    "must match top-level serviceId",
  );
  assert.ok(
    serviceManagement.includes("Array.isArray(data.services)"),
    "must match legacy services[] entries",
  );
  assert.ok(
    serviceManagement.includes("Array.isArray(data.selectedAddOns)"),
    "must match selectedAddOns[] entries",
  );
});

test("publishProviderService defers subscription projection write until after all transaction reads", () => {
  const section = callableSection("publishProviderService");
  const lastReadIndex = section.lastIndexOf("transaction.get(");
  const commitIndex = section.indexOf("commitSubscriptionProjection()");
  assert.ok(lastReadIndex >= 0, "publishProviderService must perform transaction reads");
  assert.ok(commitIndex > lastReadIndex, "commitSubscriptionProjection() must run after all transaction.get() calls");

  const subscriptionDomain = source("provider-subscription/provider-subscription-domain.ts");
  const addonAssertStart = subscriptionDomain.indexOf("export async function assertProviderCanPublishAddonService");
  const addonAssertEnd = subscriptionDomain.indexOf("\nexport ", addonAssertStart + 1);
  const addonAssertBody = subscriptionDomain.slice(addonAssertStart, addonAssertEnd);
  assert.ok(
    addonAssertBody.includes("return () =>\n      writeProviderSubscriptionProjection("),
    "assertProviderCanPublishAddonService must defer writeProviderSubscriptionProjection in returned callback",
  );
});
