import {readFileSync} from "node:fs";
import {join} from "node:path";

import {expect, it} from "vitest";

const root = process.cwd();

const route = readFileSync(
  join(root, "src/app/provider/payments/statements/page.tsx"),
  "utf8",
);

const client = readFileSync(
  join(
    root,
    "src/app/provider/payments/statements/provider-earnings-statement-client.tsx",
  ),
  "utf8",
);

const financePanel = readFileSync(
  join(root, "src/app/provider/payments/provider-finance-panel.tsx"),
  "utf8",
);

it("loads the monthly statement only through the trusted Provider server service", () => {
  expect(route).toContain("getProviderEarningsStatement(");
  expect(route).toContain("normalizeProviderEarningsStatementMonth(");
  expect(route).toContain("notFound()");
  expect(route).not.toMatch(/adminDb|collection\(/u);
});

it("uses the unified structured PDF export and standalone iframe Print engine", () => {
  expect(client).toContain("buildProviderEarningsStatementReportSpec");
  expect(client).toContain("downloadSubModuleReportPdf");
  expect(client).toContain("printSubModuleReport");
  expect(client).not.toContain("window.print()");
});

it("shows Provider earnings and settlement truth without FEASTA commission fields", () => {
  expect(client).toContain("Net Provider earnings");
  expect(client).toContain("Total paid out");
  expect(client).not.toContain("Customer gross collected");
  expect(client).not.toContain("FEASTA commission");
  expect(client).not.toContain("FEASTA VAT on commission");
  expect(client).not.toContain("FEASTA Commission PHP");
  expect(client).not.toContain("FEASTA VAT On Commission PHP");
});

it("adds the statement entry point to existing Provider finance", () => {
  expect(financePanel).toContain('href="/provider/payments/statements"');
  expect(financePanel).toContain("View earnings statement");
});

it("contains no payout mutation or statutory invoice behavior", () => {
  expect(client).not.toMatch(
    /reserveProviderSettlementPayout|send payout|withdraw|batch_transfers/iu,
  );
  expect(client).not.toMatch(
    /Official Receipt|Official Invoice|Sales Invoice|BIR Invoice|Tax Invoice/iu,
  );
  expect(route).not.toMatch(/\.set\(|\.update\(|\.delete\(/u);
});
