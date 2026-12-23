"use strict";

const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {createRequire} = require("node:module");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");

const srcRoot = path.resolve(__dirname, "../src");

function loadWithHarness(entryRelPath, initialDocs = {}) {
  const docs = new Map(Object.entries({
    "maintenanceControls/intake": {schemaVersion: 1, revision: 1, intake: false, publication: false},
    "users/admin": {role: "admin", accountStatus: "active", isActive: true, isBlocked: false},
    "documentCategories/agreements": {status: "active"},
    "documentCategories/business_documents": {status: "active"},
    "serviceCategories/catering": {code: "catering", name: "Catering", serviceType: "catering", status: "active", sortName: "catering"},
    "serviceCategories/photographer": {code: "photographer", name: "Photography", serviceType: "addon", status: "active", sortName: "photography"},
    ...initialDocs,
  }));
  const auditLogs = [];

  const snap = (key) => {
    const value = structuredClone(docs.get(key));
    return {id: key.split("/").at(-1), exists: value !== undefined, data: () => value};
  };
  const ref = (key) => ({key, id: key.split("/").at(-1), get: async () => snap(key)});
  const query = (name, filters = [], max = Infinity) => ({
    name, filters, max,
    where: (...f) => query(name, [...filters, f], max),
    limit: (n) => query(name, filters, n),
  });
  const collection = (name) => ({...query(name), doc: (id) => ref(`${name}/${id ?? "auto"}`)});
  const read = (target) => {
    if (target.key) return snap(target.key);
    const rows = [...docs]
      .filter(([key, value]) =>
        key.startsWith(`${target.name}/`) &&
        key.split("/").length === target.name.split("/").length + 1 &&
        target.filters.every(([field, op, expected]) =>
          op === "==" ? value?.[field] === expected : false,
        ),
      )
      .slice(0, target.max)
      .map(([key]) => snap(key));
    return {docs: rows, size: rows.length, empty: rows.length === 0};
  };

  const db = {
    doc: ref,
    collection,
    collectionGroup: () => ({where: () => ({limit: () => ({__empty: true})})}),
    runTransaction: async (callback) => {
      const pending = [];
      const tx = {
        get: async (target) => target.__empty ? {empty: true, docs: []} : read(target),
        create: (r, value) => pending.push(["create", r.key, value]),
        update: (r, value) => pending.push(["update", r.key, value]),
        set: (r, value) => pending.push(["set", r.key, value]),
        delete: (r) => pending.push(["delete", r.key]),
      };
      const result = await callback(tx);
      for (const [kind, key, value] of pending) {
        if (kind === "delete") docs.delete(key);
        else if (kind === "update") docs.set(key, {...docs.get(key), ...value});
        else docs.set(key, value);
      }
      return result;
    },
  };

  class MockHttpsError extends Error {
    constructor(code, message, details) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }

  const mocks = new Map([
    [path.join(srcRoot, "shared/firestore.ts"), {db}],
    [path.join(srcRoot, "shared/auth.ts"), {requireAuth: () => ({uid: "admin"})}],
    [path.join(srcRoot, "shared/authorization.ts"), {requireRole: async () => {}}],
    [path.join(srcRoot, "shared/function-options.ts"), {appCheckCallableOptions: {enforceAppCheck: true}}],
    [path.join(srcRoot, "shared/rate-limit.ts"), {enforceCallableRateLimit: async () => {}}],
    [path.join(srcRoot, "shared/timestamps.ts"), {serverTimestamp: () => "SERVER_TS"}],
    [path.join(srcRoot, "shared/audit.ts"), {writeAuditLogInTransaction: (_tx, entry) => auditLogs.push(entry)}],
  ]);

  const cache = new Map();
  const realRequire = createRequire(__filename);
  function load(file) {
    if (mocks.has(file)) return mocks.get(file);
    if (cache.has(file)) return cache.get(file);
    const mod = {exports: {}};
    cache.set(file, mod.exports);
    const js = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
    }).outputText;
    const fn = vm.runInThisContext(`(function(require,module,exports){${js}\n})`);
    fn((spec) => {
      if (spec === "firebase-functions/v2/https") {
        return {HttpsError: MockHttpsError, onCall: (_opts, handler) => handler};
      }
      if (spec.startsWith(".")) {
        return load(path.resolve(path.dirname(file), spec.replace(/\.js$/, ".ts")));
      }
      return realRequire(spec);
    }, mod, mod.exports);
    cache.set(file, mod.exports);
    return mod.exports;
  }

  return {api: load(path.join(srcRoot, entryRelPath)), docs, auditLogs};
}

const req = (data) => ({auth: {uid: "admin"}, data});
const defaultCapabilities = {
  requiresGuestCapacity: false,
  usesStaffCapacity: false,
  usesEquipmentCapacity: false,
};

test("service category rejects duplicate names (case/whitespace normalized) on create and update", async () => {
  const {api, docs} = loadWithHarness("admin/service-category-management.ts");

  await assert.rejects(
    api.createServiceCategory(req({
      code: "photography",
      name: "  PHOTOGRAPHY  ",
      serviceType: "addon",
      capacityCapabilities: defaultCapabilities,
    })),
    (err) => err.code === "already-exists" && /already exists/i.test(err.message),
  );
  assert.equal(docs.has("serviceCategories/photography"), false);

  await assert.rejects(
    api.updateServiceCategory(req({
      code: "catering",
      name: "photography",
      serviceType: "catering",
      capacityCapabilities: defaultCapabilities,
    })),
    (err) => err.code === "already-exists" && /already exists/i.test(err.message),
  );
  assert.equal(docs.get("serviceCategories/catering").name, "Catering");
});

test("service category rejects invalid HTML, control characters, symbol-only names, and invalid status transitions", async () => {
  const {api} = loadWithHarness("admin/service-category-management.ts", {
    "serviceCategories/inactive_cat": {
      code: "inactive_cat",
      name: "Old Category",
      serviceType: "addon",
      status: "discontinued",
      sortName: "old category",
    },
  });

  for (const badName of [
    "<script>alert(1)</script>",
    "!!!",
    "Bad\u0007Name",
    "   ",
    "dsadada",
    "dsadada!!!!!*****",
    "sadddddddddddddddddddddddddddddddddddddddd",
    "111111111111111111111111111111111111111111",
    "Catering 123",
    "Photo@@@Video",
    "A".repeat(65),
    "bcdfghjk",
  ]) {
    await assert.rejects(
      api.createServiceCategory(req({
        code: "bad_cat",
        name: badName,
        serviceType: "addon",
        capacityCapabilities: defaultCapabilities,
      })),
      {code: "invalid-argument"},
      `Expected service category name "${badName}" to be rejected`,
    );
  }

  // Singular/plural and "&" vs "and" duplicate detection
  await api.createServiceCategory(req({
    code: "catering_service",
    name: "Catering Service",
    serviceType: "catering",
    capacityCapabilities: defaultCapabilities,
  }));
  await assert.rejects(
    api.createServiceCategory(req({
      code: "catering_services",
      name: "Catering Services",
      serviceType: "catering",
      capacityCapabilities: defaultCapabilities,
    })),
    (err) => err.code === "already-exists" && /Catering Service/i.test(err.message),
  );
  await api.createServiceCategory(req({
    code: "photo_video",
    name: "Photo & Video",
    serviceType: "addon",
    capacityCapabilities: defaultCapabilities,
  }));
  await assert.rejects(
    api.createServiceCategory(req({
      code: "photo_and_videos",
      name: "Photo and Videos",
      serviceType: "addon",
      capacityCapabilities: defaultCapabilities,
    })),
    (err) => err.code === "already-exists" && /Photo & Video/i.test(err.message),
  );

  await assert.rejects(
    api.discontinueServiceCategory(req({code: "inactive_cat"})),
    (err) => err.code === "failed-precondition" && /already inactive/i.test(err.message),
  );
  await assert.rejects(
    api.reactivateServiceCategory(req({code: "photographer"})),
    (err) => err.code === "failed-precondition" && /already active/i.test(err.message),
  );
});

test("service category rejects doubled-letter/typo duplicates (catering servicee, photographyy) and standalone stretched letters while allowing legitimate double letters", async () => {
  const {api} = loadWithHarness("admin/service-category-management.ts", {
    "serviceCategories/catering_service": {
      code: "catering_service",
      name: "Catering Service",
      serviceType: "catering",
      status: "active",
      sortName: "catering service",
    },
    "serviceCategories/videographer": {
      code: "videographer",
      name: "Videography",
      serviceType: "addon",
      status: "active",
      sortName: "videography",
    },
  });

  for (const [code, name, expectedPattern] of [
    ["catering_servicee", "catering servicee", /Catering Service/i],
    ["catering_servicees", "catering servicees", /Catering Service/i],
    ["catering_servce", "catering servce", /Catering Service/i],
    ["catering_serviec", "catering serviec", /Catering Service/i],
    ["cateringg", "cateringg", /Catering/i],
    ["ccatering", "ccatering", /Catering/i],
    ["photographyy", "photographyy", /Photography/i],
    ["photograpy", "photograpy", /Photography/i],
    ["photogrpahy", "photogrpahy", /Photography/i],
    ["photographer_dup", "Photographer", /Photography/i],
    ["videographyy", "videographyy", /Videography/i],
  ]) {
    await assert.rejects(
      api.createServiceCategory(req({
        code,
        name,
        serviceType: "addon",
        capacityCapabilities: defaultCapabilities,
      })),
      (err) => err.code === "already-exists" && expectedPattern.test(err.message),
      `Expected "${name}" to be rejected as near-duplicate`,
    );
  }

  for (const [code, name] of [
    ["bakeryy", "bakeryy"],
    ["lightingg", "lightingg"],
    ["decorr", "decorr"],
    ["makeupp", "makeupp"],
    ["eventt", "eventt"],
    ["fflorist", "fflorist"],
  ]) {
    await assert.rejects(
      api.createServiceCategory(req({
        code,
        name,
        serviceType: "addon",
        capacityCapabilities: defaultCapabilities,
      })),
      (err) => err.code === "invalid-argument" && /unusual repeated letters/i.test(err.message),
      `Expected "${name}" to be rejected for unusual doubled letters`,
    );
  }

  for (const [code, name] of [
    ["coffee_bar", "Coffee Bar"],
    ["emcee", "Emcee"],
    ["balloon_decor", "Balloon Decor"],
    ["bbq_station", "BBQ Station"],
  ]) {
    const res = await api.createServiceCategory(req({
      code,
      name,
      serviceType: "addon",
      capacityCapabilities: defaultCapabilities,
    }));
    assert.equal(res.success, true);
  }
});

test("business document catalog rejects duplicate names, HTML chars, contradictory/duplicate/missing category rules, and invalid status transitions", async () => {
  const {api} = loadWithHarness("admin/document-catalog-management.ts", {
    "businessDocumentTypes/valid_id": {
      code: "valid_id",
      categoryCode: "business_documents",
      name: "Valid Government ID",
      description: "Official ID",
      status: "active",
      sortName: "valid government id",
      rules: [],
    },
    "businessDocumentTypes/old_doc": {
      code: "old_doc",
      categoryCode: "business_documents",
      name: "Old Document",
      description: "",
      status: "discontinued",
      sortName: "old document",
      rules: [],
    },
  });

  await assert.rejects(
    api.createBusinessDocumentType(req({
      code: "valid_government_id",
      name: "  valid   government id ",
      description: "Duplicate",
      rules: [],
    })),
    (err) => err.code === "already-exists" && /already exists/i.test(err.message),
  );

  await assert.rejects(
    api.createBusinessDocumentType(req({
      code: "xss_doc",
      name: "<b>Permit</b>",
      description: "Valid",
      rules: [],
    })),
    {code: "invalid-argument"},
  );

  await assert.rejects(
    api.createBusinessDocumentType(req({
      code: "conflict_rule_doc",
      name: "Conflict Permit",
      description: "",
      rules: [{
        effect: "required",
        oneOfGroup: "",
        registrationScope: "any",
        serviceTypes: [],
        serviceCategoryCodes: ["photographer"],
        excludeServiceCategoryCodes: ["photographer"],
      }],
    })),
    (err) => err.code === "invalid-argument" && /both require and exclude/i.test(err.message),
  );

  await assert.rejects(
    api.createBusinessDocumentType(req({
      code: "dup_rule_doc",
      name: "Duplicate Rule Permit",
      description: "",
      rules: [
        {effect: "required", oneOfGroup: "", registrationScope: "any", serviceTypes: [], serviceCategoryCodes: ["photographer"], excludeServiceCategoryCodes: []},
        {effect: "required", oneOfGroup: "", registrationScope: "any", serviceTypes: [], serviceCategoryCodes: ["photographer"], excludeServiceCategoryCodes: []},
      ],
    })),
    (err) => err.code === "invalid-argument" && /Duplicate requirement rules/i.test(err.message),
  );

  await assert.rejects(
    api.createBusinessDocumentType(req({
      code: "missing_cat_doc",
      name: "Unknown Cat Permit",
      description: "",
      rules: [{
        effect: "required",
        oneOfGroup: "",
        registrationScope: "any",
        serviceTypes: [],
        serviceCategoryCodes: ["nonexistent_category"],
        excludeServiceCategoryCodes: [],
      }],
    })),
    (err) => err.code === "invalid-argument" && /does not exist/i.test(err.message),
  );

  await assert.rejects(
    api.discontinueBusinessDocumentType(req({code: "old_doc"})),
    (err) => err.code === "failed-precondition" && /already discontinued/i.test(err.message),
  );
  await assert.rejects(
    api.reactivateBusinessDocumentType(req({code: "valid_id"})),
    (err) => err.code === "failed-precondition" && /already active/i.test(err.message),
  );
});

test("business document catalog rejects semantic/near-duplicate names like BIR vs BIR documentation, vague/short names, and allows distinct specific documents", async () => {
  const {api} = loadWithHarness("admin/document-catalog-management.ts", {
    "businessDocumentTypes/bir_registration": {
      code: "bir_registration",
      categoryCode: "business_documents",
      name: "BIR documentation",
      description: "",
      status: "active",
      sortName: "bir documentation",
      rules: [],
    },
    "businessDocumentTypes/business_permit": {
      code: "business_permit",
      categoryCode: "business_documents",
      name: "Business permit",
      description: "",
      status: "active",
      sortName: "business permit",
      rules: [],
    },
    "businessDocumentTypes/mayors_permit": {
      code: "mayors_permit",
      categoryCode: "business_documents",
      name: "Mayor's permit",
      description: "",
      status: "active",
      sortName: "mayor's permit",
      rules: [],
    },
    "businessDocumentTypes/dti_registration": {
      code: "dti_registration",
      categoryCode: "business_documents",
      name: "DTI or SEC registration",
      description: "",
      status: "active",
      sortName: "dti or sec registration",
      rules: [],
    },
    "businessDocumentTypes/valid_id": {
      code: "valid_id",
      categoryCode: "business_documents",
      name: "Valid government ID",
      description: "",
      status: "active",
      sortName: "valid government id",
      rules: [],
    },
    "businessDocumentTypes/sanitary_permit": {
      code: "sanitary_permit",
      categoryCode: "business_documents",
      name: "Sanitary permit",
      description: "",
      status: "discontinued",
      sortName: "sanitary permit",
      rules: [],
    },
  });

  const duplicateCases = [
    ["bir", "BIR", /BIR documentation/i],
    ["birr", "birr", /BIR documentation/i],
    ["bbir", "bbir", /BIR documentation/i],
    ["biir", "biir", /BIR documentation/i],
    ["birr_docn", "birr documentationn", /BIR documentation/i],
    ["birr_cert", "birr certificatee", /BIR documentation/i],
    ["b_i_r", "B.I.R.", /BIR documentation/i],
    ["bir_document", "BIR document", /BIR documentation/i],
    ["bir_docu", "BIR docu", /BIR documentation/i],
    ["bir_copy", "BIR copy", /BIR documentation/i],
    ["bir_certificate", "BIR certificate", /BIR documentation/i],
    ["bir_documentaton", "BIR documentaton", /BIR documentation/i],
    ["business_only", "Business", /Business permit/i],
    ["business_permit_copy", "Business permit copy", /Business permit/i],
    ["business_permitt", "Business permitt", /Business permit/i],
    ["bussiness_permit", "Bussiness permit", /Business permit/i],
    ["mayor_permit", "Mayor permit", /Mayor's permit/i],
    ["mayors_only", "Mayor's", /Mayor's permit/i],
    ["dti_only", "DTI", /DTI or SEC registration/i],
    ["dtii", "dtii", /DTI or SEC registration/i],
    ["secc", "secc", /DTI or SEC registration/i],
    ["sec_reg", "SEC registration", /DTI or SEC registration/i],
    ["dti_sec_slash", "DTI/SEC", /DTI or SEC registration/i],
    ["valid_id_alt", "Valid ID", /Valid government ID/i],
    ["valid_idd", "valid idd", /Valid government ID/i],
    ["gov_id", "Government-issued ID", /Valid government ID/i],
    ["sanitary_only", "Sanitary", /discontinued.*Sanitary permit/i],
    ["sanitaryy_permitt", "sanitaryy permitt", /discontinued.*Sanitary permit/i],
  ];

  for (const [code, name, pattern] of duplicateCases) {
    await assert.rejects(
      api.createBusinessDocumentType(req({code, name, description: "", rules: []})),
      (err) => err.code === "already-exists" && pattern.test(err.message),
      `Expected "${name}" to be rejected as duplicate`,
    );
  }

  // Renaming an existing record to a conflicting name is also blocked
  await assert.rejects(
    api.updateBusinessDocumentType(req({
      code: "business_permit",
      name: "BIR",
      description: "",
      rules: [],
    })),
    (err) => err.code === "already-exists" && /BIR documentation/i.test(err.message),
  );

  // Overly short, stretched standalone acronyms, or bare generic names without existing match are rejected
  for (const [code, name] of [
    ["nbi", "NBI"],
    ["nbii", "nbii"],
    ["fdaa", "fdaa"],
    ["bare_permit", "Permit"],
    ["bare_doc", "Supporting document"],
  ]) {
    await assert.rejects(
      api.createBusinessDocumentType(req({code, name, description: "", rules: []})),
      {code: "invalid-argument"},
      `Expected "${name}" to be rejected as invalid`,
    );
  }

  // Distinct specific documents succeed
  for (const [code, name] of [
    ["bir_form_2303", "BIR Form 2303"],
    ["bir_form_1901", "BIR Form 1901"],
    ["business_registration", "Business registration"],
    ["nbi_clearance", "NBI Clearance"],
    ["tin_id", "TIN ID"],
  ]) {
    const res = await api.createBusinessDocumentType(req({code, name, description: "", rules: []}));
    assert.equal(res.success, true);
  }

  // Updating description/rules without renaming still succeeds even if a legacy sibling exists
  const legacyHarness = loadWithHarness("admin/document-catalog-management.ts", {
    "businessDocumentTypes/bir": {
      code: "bir",
      categoryCode: "business_documents",
      name: "BIR",
      description: "",
      status: "active",
      sortName: "bir",
      rules: [],
    },
    "businessDocumentTypes/bir_registration": {
      code: "bir_registration",
      categoryCode: "business_documents",
      name: "BIR documentation",
      description: "",
      status: "active",
      sortName: "bir documentation",
      rules: [],
    },
  });
  const updateRes = await legacyHarness.api.updateBusinessDocumentType(req({
    code: "bir_registration",
    name: "BIR documentation",
    description: "Certificate of Registration (Form 2303)",
    rules: [],
  }));
  assert.equal(updateRes.success, true);
});

test("cancellation policy rejects HTML script content in guidanceNote", () => {
  const {api} = loadWithHarness("cancellations/cancellation-policy-domain.ts");
  assert.throws(
    () =>
      api.parseAdminCancellationPolicyDraft({
        defaultCutoffHoursBeforeEvent: 48,
        minCutoffHoursBeforeEvent: 24,
        maxCutoffHoursBeforeEvent: 168,
        guidanceNote: "<script>alert(1)</script>",
      }),
    (err) => err.code === "invalid-argument" && /HTML tags/i.test(err.message),
  );

  const ok = api.parseAdminCancellationPolicyDraft({
    defaultCutoffHoursBeforeEvent: 48,
    minCutoffHoursBeforeEvent: 24,
    maxCutoffHoursBeforeEvent: 168,
    guidanceNote: "Bookings < 24 hours before event cannot be cancelled online.",
  });
  assert.equal(ok.defaultCutoffHoursBeforeEvent, 48);
});
