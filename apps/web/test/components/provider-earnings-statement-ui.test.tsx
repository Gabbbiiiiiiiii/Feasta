import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

const reportOutputMocks = vi.hoisted(() => ({
  downloadPdf: vi.fn(),
  printReport: vi.fn(),
}));

vi.mock("@/lib/admin/reports/admin-report-pdf", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/admin/reports/admin-report-pdf")
  >();
  return {
    ...actual,
    downloadSubModuleReportPdf: reportOutputMocks.downloadPdf,
  };
});

vi.mock("@/lib/admin/reports/admin-report-print", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/admin/reports/admin-report-print")
  >();
  return {
    ...actual,
    printSubModuleReport: reportOutputMocks.printReport,
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({
  requireApprovedProvider: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: {},
}));

import {
  ProviderEarningsStatementClient,
} from "@/app/provider/payments/statements/provider-earnings-statement-client";
import {createSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {buildPrintableReportHtml} from "@/lib/admin/reports/admin-report-print";
import {normalizeProviderEarningsStatementMonth} from "@/lib/provider/payments/provider-earnings-statement-service";
import {summarizeSettlements} from "@/lib/provider/payments/provider-finance-service";
import {buildProviderEarningsStatementReportSpec} from "@/lib/provider/reports/provider-report-specs";

import type {
  ProviderEarningsStatement,
} from "@/lib/provider/payments/provider-earnings-statement-types";

beforeEach(() => {
  reportOutputMocks.downloadPdf.mockReset();
  reportOutputMocks.downloadPdf.mockResolvedValue(
    "feasta-provider-earnings-statement-2026-09-2026-09-27.pdf",
  );
  reportOutputMocks.printReport.mockReset();
});

const statement: ProviderEarningsStatement = {
  documentKind:
    "provider_earnings_statement",

  providerId:
    "provider-one",

  providerName:
    "Ormoc Event Catering",

  currency:
    "PHP",

  period: {
    month:
      "2026-09",

    label:
      "September 2026",

    startAt:
      "2026-08-31T16:00:00.000Z",

    endAtExclusive:
      "2026-09-30T16:00:00.000Z",

    timeZone:
      "Asia/Manila",
  },

  rows: [
    {
      earningId:
        "earning-one",

      paymentId:
        "payment-one",

      providerRequestId:
        "request-one",

      mainEventId:
        "event-one",

      status:
        "available",

      currency:
        "PHP",

      grossCollectedInCentavos:
        1000000,

      commissionDeductedInCentavos:
        100000,

      withholdingDeductedInCentavos:
        0,

      providerVatComponentInCentavos:
        107143,

      platformVatOnCommissionInCentavos:
        10714,

      earningAmountInCentavos:
        900000,

      reversedAmountInCentavos:
        100000,

      netEarningAmountInCentavos:
        800000,

      pendingAmountInCentavos:
        0,

      availableAmountInCentavos:
        800000,

      paidAmountInCentavos:
        0,

      createdAt:
        "2026-09-12T02:00:00.000Z",

      updatedAt:
        "2026-09-15T02:00:00.000Z",

      settlement: {
        settlementId:
          "settlement-one",

        status:
          "ready",

        netSettlementAmountInCentavos:
          800000,

        reservedAmountInCentavos:
          0,

        paidOutAmountInCentavos:
          0,

        reconciliationRequired:
          false,

        paidOutAt:
          null,
      },
    },
  ],

  totals: {
    customerGrossCollectedInCentavos:
      1000000,

    commissionDeductedInCentavos:
      100000,

    withholdingDeductedInCentavos:
      0,

    providerVatComponentInCentavos:
      107143,

    platformVatOnCommissionInCentavos:
      10714,

    originalProviderEarningInCentavos:
      900000,

    providerEarningReversedInCentavos:
      100000,

    netProviderEarningInCentavos:
      800000,

    pendingAmountInCentavos:
      0,

    availableAmountInCentavos:
      800000,

    paidAmountInCentavos:
      0,

    settlementPaidOutInCentavos:
      0,
  },

  skippedMalformedCount:
    0,

  missingSettlementCount:
    0,

  generatedAt:
    "2026-09-27T15:00:00.000Z",

  recordNotice:
    "This Provider Earnings Statement is a FEASTA platform finance record. It is not a statutory fiscal document.",
};

it(
  "renders trusted Provider Earnings Statement totals",
  () => {
    render(
      <ProviderEarningsStatementClient
        statement={statement}
      />,
    );

    expect(
      screen.getByRole(
        "heading",
        {
          name:
            "Provider Earnings Statement",
        },
      ),
    ).toBeVisible();

    expect(
      screen.getByText(
        "September 2026",
      ),
    ).toBeVisible();

    const summary = screen.getByLabelText(
      "Provider earnings summary",
    );

    // Money values default to hidden with eye-closed icon and reveal on click.
    expect(summary).not.toHaveTextContent("₱9,000.00");
    expect(summary).toHaveTextContent("₱••••••");
    expect(
      screen.queryByText(/Withholding is deducted from your Provider earnings/i),
    ).not.toBeInTheDocument();

    // Tax information is collapsed by default inside a disclosure bar.
    const taxSummary = screen.getByText("Tax information").closest("summary");
    expect(taxSummary).not.toBeNull();
    const taxDetails = taxSummary?.closest("details");
    expect(taxDetails).not.toHaveAttribute("open");
    fireEvent.click(taxSummary!);
    expect(taxDetails).toHaveAttribute("open");

    expect(
      screen.queryByRole("button", {
        name: "Show Original Provider earnings",
      }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Show amounts",
      }),
    );

    expect(summary).toHaveTextContent("₱9,000.00");
    expect(summary).toHaveTextContent("₱8,000.00");
    expect(summary).not.toHaveTextContent("Customer gross collected");
    expect(summary).not.toHaveTextContent("FEASTA commission");
    expect(screen.queryByText("FEASTA VAT on commission")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "More information about Original Provider earnings",
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", {
        name: "More information about Total paid out",
      }),
    ).toBeVisible();
  },
);

it("exports structured PDF and prints standalone report values consistently", async () => {
  render(<ProviderEarningsStatementClient statement={statement} />);

  fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
  await waitFor(() => {
    expect(reportOutputMocks.downloadPdf).toHaveBeenCalledOnce();
  });
  expect(reportOutputMocks.downloadPdf.mock.calls[0]?.[0]).toMatchObject({
    fileSlug: "feasta-provider-earnings-statement-2026-09",
    title: "Provider Earnings Statement",
    periodLabel: "September 2026",
  });

  fireEvent.click(screen.getByRole("button", {name: "Print"}));
  expect(reportOutputMocks.printReport).toHaveBeenCalledOnce();

  const spec = buildProviderEarningsStatementReportSpec(statement);
  const pdf = await createSubModuleReportPdf(spec);
  expect(String.fromCharCode(...pdf.bytes.slice(0, 5))).toBe("%PDF-");

  const html = buildPrintableReportHtml(spec);
  expect(html).toContain("Provider Earnings Statement");
  expect(html).toContain("Ormoc Event Catering");
  expect(html).toContain("September 2026");
  expect(html).not.toContain("Back to reports");
});

it(
  "keeps the statement distinct from a statutory invoice or receipt",
  () => {
    const {
      container,
    } =
      render(
        <ProviderEarningsStatementClient
          statement={statement}
        />,
      );

    expect(
      container.textContent,
    ).not.toMatch(
      /Official Receipt|Official Invoice|Sales Invoice|BIR Invoice|Tax Invoice/iu,
    );
  },
);

it("supports the All time statement view and normalizes month/all parameters", () => {
  expect(normalizeProviderEarningsStatementMonth("all")).toBe("all");
  expect(normalizeProviderEarningsStatementMonth(" ALL ")).toBe("all");
  expect(normalizeProviderEarningsStatementMonth("2026-11")).toBe("2026-11");
  expect(normalizeProviderEarningsStatementMonth("2026-13")).toBeNull();

  render(
    <ProviderEarningsStatementClient
      statement={{
        ...statement,
        period: {
          ...statement.period,
          month: "all",
          scope: "all",
          label: "All time",
        },
      }}
    />,
  );

  const allTimeLink = screen.getByRole("link", {name: "All time"});
  expect(allTimeLink).toHaveAttribute("href", "/provider/payments/statements?month=all");
  expect(allTimeLink).toHaveAttribute("aria-current", "page");

  const spec = buildProviderEarningsStatementReportSpec({
    ...statement,
    period: {
      ...statement.period,
      month: "all",
      scope: "all",
      label: "All time",
    },
  });
  expect(spec.fileSlug).toBe("feasta-provider-earnings-statement-all");
  expect(spec.periodLabel).toBe("All time");
});

it("subtracts paid-out and reserved amounts from ready settlements when summarizing settlements", () => {
  const summary = summarizeSettlements([
    {
      settlementId: "settlement_partial",
      earningId: "earning_1",
      paymentId: "payment_1",
      providerRequestId: "req_1",
      mainEventId: "evt_1",
      status: "ready",
      netSettlementAmountInCentavos: 1_800_000,
      reservedAmountInCentavos: 0,
      paidOutAmountInCentavos: 820_000,
      reconciliationRequired: false,
      reconciliationReason: null,
      activePayoutAttemptId: null,
      lastPayoutAttemptId: null,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-11-19T00:00:00.000Z",
      paidOutAt: null,
    },
    {
      settlementId: "settlement_full_ready",
      earningId: "earning_2",
      paymentId: "payment_2",
      providerRequestId: "req_2",
      mainEventId: "evt_2",
      status: "ready",
      netSettlementAmountInCentavos: 90_000,
      reservedAmountInCentavos: 10_000,
      paidOutAmountInCentavos: 0,
      reconciliationRequired: false,
      reconciliationReason: null,
      activePayoutAttemptId: null,
      lastPayoutAttemptId: null,
      createdAt: "2026-10-13T00:00:00.000Z",
      updatedAt: null,
      paidOutAt: null,
    },
  ]);

  expect(summary.readyAmountInCentavos).toBe(1_060_000);
  expect(summary.reservedAmountInCentavos).toBe(10_000);
  expect(summary.paidOutAmountInCentavos).toBe(820_000);
});

it("paginates earnings activity 10 rows per page while keeping PDF export on all rows", async () => {
  const rows = Array.from({length: 12}, (_, index) => ({
    ...statement.rows[0],
    earningId: `earning-${index + 1}`,
    paymentId: `payment-${index + 1}`,
    earningAmountInCentavos: (index + 1) * 100_000,
    reversedAmountInCentavos: 0,
    netEarningAmountInCentavos: (index + 1) * 100_000,
  }));

  render(
    <ProviderEarningsStatementClient
      statement={{
        ...statement,
        rows,
      }}
    />,
  );

  expect(screen.getByText("12 records")).toBeVisible();
  expect(screen.getByText("Showing 1–10 of 12 · Page 1 of 2")).toBeVisible();
  expect(screen.getByRole("button", {name: "Previous"})).toBeDisabled();
  expect(screen.getByRole("button", {name: "Next"})).toBeEnabled();
  expect(screen.getAllByRole("row")).toHaveLength(11); // 1 header + 10 body rows

  fireEvent.click(screen.getByRole("button", {name: "Next"}));
  expect(screen.getByText("Showing 11–12 of 12 · Page 2 of 2")).toBeVisible();
  expect(screen.getByRole("button", {name: "Previous"})).toBeEnabled();
  expect(screen.getByRole("button", {name: "Next"})).toBeDisabled();
  expect(screen.getAllByRole("row")).toHaveLength(3); // 1 header + 2 body rows

  fireEvent.click(screen.getByRole("button", {name: "Previous"}));
  expect(screen.getByText("Showing 1–10 of 12 · Page 1 of 2")).toBeVisible();

  fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
  await waitFor(() => {
    expect(reportOutputMocks.downloadPdf).toHaveBeenCalledOnce();
  });
  expect(reportOutputMocks.downloadPdf.mock.calls[0]?.[0].rows).toHaveLength(12);
});