import type {ReactNode} from "react";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  loadPaymentsReport: vi.fn(),
  loadPaymentDetail: vi.fn(),
  loadBookingDetail: vi.fn(),
  loadBookingTimeline: vi.fn(),
  loadCompletedReport: vi.fn(),
  loadAnalyticsReport: vi.fn(),
  loadArchives: vi.fn(),
  createArchive: vi.fn(),
  loadArchiveDetail: vi.fn(),
  deleteArchive: vi.fn(),
  downloadPaymentsExcel: vi.fn(),
  downloadPaymentsCsv: vi.fn(),
  downloadCompletedExcel: vi.fn(),
  downloadCompletedCsv: vi.fn(),
  downloadAnalyticsExcel: vi.fn(),
  downloadAnalyticsCsv: vi.fn(),
  downloadPdf: vi.fn(),
  printReport: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock("@/app/provider/bookings/actions", () => ({
  loadProviderBookingAction: mocks.loadBookingDetail,
  loadProviderBookingTimelineAction: mocks.loadBookingTimeline,
}));

vi.mock("@/app/provider/reports/actions", () => ({
  loadProviderPaymentsReportAction: mocks.loadPaymentsReport,
  loadProviderPaymentReportDetailAction: mocks.loadPaymentDetail,
  loadProviderCompletedBookingsReportAction: mocks.loadCompletedReport,
  loadProviderAnalyticsReportAction: mocks.loadAnalyticsReport,
  loadProviderReportArchivesAction: mocks.loadArchives,
  createProviderReportArchiveAction: mocks.createArchive,
  loadProviderReportArchiveDetailAction: mocks.loadArchiveDetail,
  deleteProviderReportArchiveAction: mocks.deleteArchive,
}));

vi.mock("@/lib/provider/reports/provider-report-spreadsheet", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/provider/reports/provider-report-spreadsheet")
  >();
  return {
    ...actual,
    downloadProviderPaymentsReportExcel: mocks.downloadPaymentsExcel,
    downloadProviderPaymentsReportCsv: mocks.downloadPaymentsCsv,
    downloadProviderCompletedBookingsReportExcel: mocks.downloadCompletedExcel,
    downloadProviderCompletedBookingsReportCsv: mocks.downloadCompletedCsv,
    downloadProviderAnalyticsReportExcel: mocks.downloadAnalyticsExcel,
    downloadProviderAnalyticsReportCsv: mocks.downloadAnalyticsCsv,
  };
});

vi.mock("@/lib/admin/reports/admin-report-pdf", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/admin/reports/admin-report-pdf")
  >();
  return {
    ...actual,
    downloadSubModuleReportPdf: mocks.downloadPdf,
  };
});

vi.mock("@/lib/admin/reports/admin-report-print", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/admin/reports/admin-report-print")
  >();
  return {
    ...actual,
    printSubModuleReport: mocks.printReport,
  };
});

vi.mock("recharts", () => ({
  ResponsiveContainer: ({children}: {children: ReactNode}) => (
    <div data-testid="recharts-responsive">{children}</div>
  ),
  AreaChart: ({children}: {children: ReactNode}) => (
    <svg data-testid="recharts-area-chart">{children}</svg>
  ),
  BarChart: ({children}: {children: ReactNode}) => (
    <div data-testid="recharts-bar-chart">{children}</div>
  ),
  Area: () => null,
  Bar: () => null,
  CartesianGrid: () => null,
  Legend: () => null,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

import {ProviderCompletedBookingsReport} from "@/components/provider/reports/provider-completed-bookings-report";
import {ProviderPaymentsReport} from "@/components/provider/reports/provider-payments-report";
import {ProviderPremiumAnalyticsPanel} from "@/components/provider/reports/provider-premium-analytics-panel";
import {ProviderReportArchivesPanel} from "@/components/provider/reports/provider-report-archives-panel";
import {createSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {buildPrintableReportHtml} from "@/lib/admin/reports/admin-report-print";
import type {
  ProviderCompletedBookingsReportPayload,
  ProviderCompletedBookingsReportRow,
} from "@/lib/provider/reports/provider-completed-bookings-report-types";
import type {
  ProviderPaymentsReportPayload,
  ProviderPaymentsReportRow,
} from "@/lib/provider/reports/provider-payments-report-types";
import {
  DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS,
  type ProviderReportArchiveListPayload,
} from "@/lib/provider/reports/provider-report-archive-types";
import {
  buildProviderAnalyticsReportSpec,
  buildProviderCompletedBookingsReportSpec,
  buildProviderPaymentsReportSpec,
} from "@/lib/provider/reports/provider-report-specs";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

function buildCompletedBookingRow(
  overrides: Partial<ProviderCompletedBookingsReportRow> = {},
): ProviderCompletedBookingsReportRow {
  return {
    providerRequestId: "req_completed_1",
    mainEventId: "evt_1",
    customerDisplayName: "Maria Santos",
    eventType: "wedding",
    packageName: "Grand Wedding Buffet",
    serviceSummary: "Grand Wedding Buffet",
    eventDate: "2026-11-20T09:00:00.000Z",
    eventTime: "10:00",
    guestCount: 120,
    providerNetAmount: 85_000,
    completedAt: "2026-11-20T15:00:00.000Z",
    createdAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

function buildCompletedReportPayload(
  rows: ProviderCompletedBookingsReportRow[],
  overrides: Partial<ProviderCompletedBookingsReportPayload> = {},
): ProviderCompletedBookingsReportPayload {
  return {
    generatedAt: "2026-12-06T08:00:00.000Z",
    periodLabel: "All time",
    filters: {
      datePreset: "all_time",
      startDate: null,
      endDate: null,
    },
    summary: {
      completedCount: rows.length,
      totalGuests: rows.reduce((sum, row) => sum + row.guestCount, 0),
      totalNetPesos: rows.reduce((sum, row) => sum + row.providerNetAmount, 0),
    },
    rows,
    skippedMalformedCount: 0,
    ...overrides,
  };
}

const introPromo: ProviderPremiumPromo = {
  providerId: "prov_1",
  showPremiumPromo: true,
  nearLimit: true,
  atLimit: false,
  publishedPackageCount: 4,
  publishedPackageLimit: 5,
  introPriceInCentavos: 49_900,
  regularPriceInCentavos: 99_900,
  checkoutPriceInCentavos: 49_900,
  usingIntroPrice: true,
  galleryLimit: 5,
  premiumGalleryLimit: 10,
};

const lockedAnalytics: ProviderSubscriptionAnalytics = {
  available: false,
  level: "basic",
  requestCount: 0,
  acceptedCount: 0,
  paidOrCompletedCount: 0,
  completedCount: 0,
  conversionRate: null,
  totalEarningsInCentavos: 0,
  topPackages: [],
  earningsTrend: [],
  bookingsTrend: [],
};

const detailedAnalytics: ProviderSubscriptionAnalytics = {
  available: true,
  level: "detailed",
  requestCount: 45,
  acceptedCount: 32,
  paidOrCompletedCount: 20,
  completedCount: 11,
  conversionRate: 44.4,
  totalEarningsInCentavos: 1_250_000,
  topPackages: [
    {name: "Busog Na Set - Bilao Package", requestCount: 12, paidCount: 8},
    {name: "Filipino Birthday Feast", requestCount: 7, paidCount: 5},
  ],
  earningsTrend: [
    {month: "2026-10", amountInCentavos: 450_000},
    {month: "2026-11", amountInCentavos: 800_000},
  ],
  bookingsTrend: [
    {month: "2026-10", requestCount: 20, paidCount: 9, completedCount: 5},
    {month: "2026-11", requestCount: 25, paidCount: 11, completedCount: 6},
  ],
};

beforeEach(() => {
  mocks.loadPaymentsReport.mockReset();
  mocks.loadPaymentDetail.mockReset();
  mocks.loadBookingDetail.mockReset();
  mocks.loadBookingTimeline.mockReset();
  mocks.loadCompletedReport.mockReset();
  mocks.loadAnalyticsReport.mockReset();
  mocks.loadArchives.mockReset();
  mocks.createArchive.mockReset();
  mocks.loadArchiveDetail.mockReset();
  mocks.deleteArchive.mockReset();
  mocks.downloadPaymentsExcel.mockReset();
  mocks.downloadPaymentsExcel.mockResolvedValue(
    "feasta-provider-payments-report-2026-12-06.xlsx",
  );
  mocks.downloadPaymentsCsv.mockReset();
  mocks.downloadPaymentsCsv.mockReturnValue(
    "feasta-provider-payments-report-2026-12-06.csv",
  );
  mocks.downloadCompletedExcel.mockReset();
  mocks.downloadCompletedExcel.mockResolvedValue(
    "feasta-provider-completed-bookings-report-2026-12-06.xlsx",
  );
  mocks.downloadCompletedCsv.mockReset();
  mocks.downloadCompletedCsv.mockReturnValue(
    "feasta-provider-completed-bookings-report-2026-12-06.csv",
  );
  mocks.downloadAnalyticsExcel.mockReset();
  mocks.downloadAnalyticsExcel.mockResolvedValue(
    "feasta-provider-analytics-report-2026-12-06.xlsx",
  );
  mocks.downloadAnalyticsCsv.mockReset();
  mocks.downloadAnalyticsCsv.mockReturnValue(
    "feasta-provider-analytics-report-2026-12-06.csv",
  );
  mocks.downloadPdf.mockReset();
  mocks.downloadPdf.mockResolvedValue(
    "feasta-provider-completed-bookings-report-2026-12-06.pdf",
  );
  mocks.printReport.mockReset();
});

function buildPaymentReportRow(
  overrides: Partial<ProviderPaymentsReportRow> = {},
): ProviderPaymentsReportRow {
  return {
    paymentId: "pay_1",
    providerRequestId: "req_1",
    mainEventId: "evt_1",
    customerDisplayName: "Maria Santos",
    eventType: "wedding",
    eventDate: "2026-11-20T09:00:00.000Z",
    eventTime: "10:00",
    serviceSummary: "Grand Wedding Buffet",
    amount: 85_000,
    amountInCentavos: 8_500_000,
    formattedAmount: "₱85,000.00",
    commissionAmountInCentavos: 0,
    formattedCommissionAmount: "₱0.00",
    providerNetAmountInCentavos: 8_500_000,
    formattedProviderNetAmount: "₱85,000.00",
    currency: "PHP",
    paymentType: "provider_down_payment",
    paymentChoice: "minimum",
    status: "paid",
    refundStatus: null,
    createdAt: "2026-11-01T08:00:00.000Z",
    updatedAt: "2026-11-01T08:05:00.000Z",
    paidAt: "2026-11-01T08:05:00.000Z",
    failedAt: null,
    expiredAt: null,
    refundedAt: null,
    activityDate: "2026-11-01T08:05:00.000Z",
    providerEarnedInCentavos: 8_500_000,
    providerReversedInCentavos: 0,
    providerNetAfterReversalsInCentavos: 8_500_000,
    ...overrides,
  };
}

function buildPaymentsReportPayload(
  rows: ProviderPaymentsReportRow[],
  overrides: Partial<ProviderPaymentsReportPayload> = {},
): ProviderPaymentsReportPayload {
  return {
    generatedAt: "2026-12-06T08:00:00.000Z",
    periodLabel: "All time",
    filters: {
      datePreset: "all_time",
      startDate: null,
      endDate: null,
      status: "all",
    },
    availableStatuses: ["paid", "refunded"],
    summary: {
      paymentCount: rows.length,
      grossCustomerPaidInCentavos: rows.reduce(
        (sum, row) => sum + row.amountInCentavos,
        0,
      ),
      providerEarnedInCentavos: rows.reduce(
        (sum, row) => sum + row.providerEarnedInCentavos,
        0,
      ),
      providerReversedInCentavos: rows.reduce(
        (sum, row) => sum + row.providerReversedInCentavos,
        0,
      ),
      providerNetInCentavos: rows.reduce(
        (sum, row) => sum + row.providerNetAfterReversalsInCentavos,
        0,
      ),
      refundAwaitingConfirmation: rows.filter(
        (row) => row.status === "paid" && row.refundStatus === "requested",
      ).length,
    },
    rows,
    skippedMalformedCount: 0,
    ...overrides,
  };
}

describe("ProviderPaymentsReport", () => {
  it("renders filtered-period report KPIs synced across screen, Excel, CSV, PDF, and Print without live wallet ops", async () => {
    const user = userEvent.setup();
    const paidRow = buildPaymentReportRow();
    const refundedRow = buildPaymentReportRow({
      paymentId: "pay_2",
      providerRequestId: "req_2",
      customerDisplayName: "Juan Dela Cruz",
      status: "refunded",
      refundStatus: "completed",
      amount: 15_000,
      amountInCentavos: 1_500_000,
      formattedAmount: "₱15,000.00",
      providerNetAmountInCentavos: 1_500_000,
      formattedProviderNetAmount: "₱15,000.00",
      paidAt: null,
      refundedAt: "2026-11-10T09:00:00.000Z",
      activityDate: "2026-11-10T09:00:00.000Z",
      providerEarnedInCentavos: 1_500_000,
      providerReversedInCentavos: 1_500_000,
      providerNetAfterReversalsInCentavos: 0,
    });
    const initialPayload = buildPaymentsReportPayload([paidRow, refundedRow]);

    const filteredPayload = buildPaymentsReportPayload([paidRow], {
      periodLabel: "Nov 1, 2026 – Nov 30, 2026",
      filters: {
        datePreset: "last_30_days",
        startDate: null,
        endDate: null,
        status: "paid",
      },
    });
    mocks.loadPaymentsReport.mockResolvedValueOnce(filteredPayload);

    render(<ProviderPaymentsReport initialPayload={initialPayload} />);

    // Report strip hides money by default (eye-closed), reveals on toggle, and shows count immediately.
    expect(screen.getByText("Payments Report")).toBeVisible();
    const summaryStrip = screen.getByRole("region", {
      name: "Payments report summary",
    });
    expect(within(summaryStrip).getByText("2")).toBeVisible();
    expect(within(summaryStrip).queryByText("₱100,000.00")).not.toBeInTheDocument();
    expect(within(summaryStrip).getAllByText("₱••••••")).toHaveLength(3);
    expect(within(summaryStrip).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(within(summaryStrip).getByText("₱100,000.00")).toBeVisible();
    expect(within(summaryStrip).getByText("₱15,000.00")).toBeVisible();
    expect(within(summaryStrip).getByText("₱85,000.00")).toBeVisible();
    expect(screen.queryByText("Available for withdrawal")).not.toBeInTheDocument();
    expect(screen.queryByText("Pending release")).not.toBeInTheDocument();
    expect(screen.queryByText("Paid out & withdrawn")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", {name: "Direct payout account"})).not.toBeInTheDocument();
    expect(screen.getByRole("link", {name: "Payments & Payouts"})).toHaveAttribute(
      "href",
      "/provider/payments",
    );

    // Filter by date preset and status -> updates screen strip, Excel, CSV, PDF, and Print together.
    fireEvent.change(screen.getByLabelText("Payment period"), {
      target: {value: "last_30_days"},
    });
    fireEvent.change(screen.getByLabelText("Payment status"), {
      target: {value: "paid"},
    });

    await waitFor(() => {
      expect(mocks.loadPaymentsReport).toHaveBeenCalledWith({
        datePreset: "last_30_days",
        startDate: null,
        endDate: null,
        status: "paid",
      });
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export Excel/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPaymentsExcel).toHaveBeenCalledWith(filteredPayload);
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export CSV/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPaymentsCsv).toHaveBeenCalledWith(filteredPayload);
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export PDF/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    const pdfSpec = mocks.downloadPdf.mock.calls[0]?.[0];
    expect(pdfSpec).toMatchObject({
      fileSlug: "feasta-provider-payments-report",
      title: "Provider Payments Report",
      periodLabel: "Nov 1, 2026 – Nov 30, 2026",
      summary: [
        {label: "Payments", value: "1"},
        {label: "Earned", value: "₱85,000.00"},
        {label: "Refunded / Reversed", value: "₱0.00"},
        {label: "Net Earnings", value: "₱85,000.00"},
      ],
    });
    expect(pdfSpec.rows).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", {name: "Print"}));
    expect(mocks.printReport).toHaveBeenCalledOnce();
    expect(mocks.printReport.mock.calls[0]?.[0].summary).toEqual(pdfSpec.summary);
  });

  it("opens Archive report dialog and submits a payment report snapshot with retention lock", async () => {
    const user = userEvent.setup();
    const initialPayload = buildPaymentsReportPayload([buildPaymentReportRow()], {
      periodLabel: "Nov 1, 2026 – Nov 30, 2026",
      filters: {
        datePreset: "last_30_days",
        startDate: null,
        endDate: null,
        status: "all",
      },
    });
    mocks.createArchive.mockResolvedValue({
      archiveId: "parc_1",
      providerId: "prov_1",
      module: "payments",
      moduleLabel: "Payments Report",
      title: "Payments Report — Nov 1, 2026 – Nov 30, 2026",
      notes: "",
      periodLabel: "Nov 1, 2026 – Nov 30, 2026",
      filterSummary: "Status: All statuses | 1 payment",
      headlineMetricLabel: "Net earnings",
      headlineMetricFormatted: "₱85,000.00",
      headlineMetricInCentavos: 8_500_000,
      rowCount: 1,
      chunkCount: 1,
      snapshotGeneratedAt: initialPayload.generatedAt,
      archivedAt: "2026-12-11T08:00:00.000Z",
      archivedAtLabel: "Dec 11, 2026, 4:00 PM",
      archivedByUid: "provider_user_1",
      archivedByEmail: "owner@emerald.ph",
      retentionMode: "preset_years",
      retentionYears: 3,
      retainUntil: "2029-12-10T16:00:00.000Z",
      retainUntilDateKey: "2029-12-11",
      retainUntilLabel: "Dec 11, 2029",
      retentionStatus: "protected",
      retentionStatusLabel: "Protected",
      canDelete: false,
      daysUntilEligible: 1096,
    });

    render(
      <ProviderPaymentsReport
        initialPayload={initialPayload}
        initialDefaultRetentionYears={3}
      />,
    );

    await user.click(screen.getByRole("button", {name: /Archive report/i}));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Eligible for deletion on/i)).toBeVisible();
    await user.click(within(dialog).getByRole("button", {name: /Save archive/i}));

    await waitFor(() => {
      expect(mocks.createArchive).toHaveBeenCalledWith(
        expect.objectContaining({
          module: "payments",
          filters: initialPayload.filters,
          retention: {mode: "preset_years", years: 3},
        }),
      );
    });
  });
});

describe("ProviderCompletedBookingsReport", () => {
  it("renders trusted period totals synced across screen, Excel, CSV, PDF, and Print without Archive button", async () => {
    const user = userEvent.setup();
    const initialPayload = buildCompletedReportPayload([
      buildCompletedBookingRow(),
      buildCompletedBookingRow({
        providerRequestId: "req_completed_2",
        customerDisplayName: "Juan Dela Cruz",
        packageName: "Fiesta Lechon Package",
        guestCount: 80,
        providerNetAmount: 45_000,
      }),
    ]);

    render(<ProviderCompletedBookingsReport initialPayload={initialPayload} />);

    expect(
      screen.getByRole("heading", {name: "Completed Bookings Report"}),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", {name: /Archive report/i}),
    ).not.toBeInTheDocument();
    const summaryStrip = screen.getByRole("region", {
      name: "Completed bookings summary",
    });
    expect(within(summaryStrip).getByText("2")).toBeVisible();
    expect(within(summaryStrip).queryByText("₱130,000.00")).not.toBeInTheDocument();
    expect(within(summaryStrip).getByText("₱••••••")).toBeVisible();
    expect(within(summaryStrip).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(within(summaryStrip).getByText("₱130,000.00")).toBeVisible();
    expect(within(summaryStrip).queryByText("Guests Served")).not.toBeInTheDocument();
    expect(screen.queryByText(/\(page\)/i)).not.toBeInTheDocument();

    const table = screen.getByRole("table", {name: "Completed bookings report"});
    expect(within(table).getByText("Maria Santos")).toBeVisible();
    expect(within(table).getByText("Juan Dela Cruz")).toBeVisible();
    expect(within(table).getByText("Grand Wedding Buffet")).toBeVisible();

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export Excel/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadCompletedExcel).toHaveBeenCalledWith(initialPayload);
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export CSV/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadCompletedCsv).toHaveBeenCalledWith(initialPayload);
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export PDF/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    const pdfSpec = mocks.downloadPdf.mock.calls[0]?.[0];
    expect(pdfSpec).toMatchObject({
      fileSlug: "feasta-provider-completed-bookings-report",
      title: "Completed Bookings Report",
      footerLabel: "FEASTA Provider Report — Confidential",
      summary: [
        {label: "Completed Bookings", value: "2"},
        {label: "Completed Booking Value", value: "₱130,000.00"},
      ],
    });
    expect(pdfSpec.rows).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", {name: "Print"}));
    expect(mocks.printReport).toHaveBeenCalledOnce();
    expect(mocks.printReport.mock.calls[0]?.[0].summary).toEqual(pdfSpec.summary);
  });

  it("keeps full period totals intact across paginated pages instead of summing only the visible page", async () => {
    const user = userEvent.setup();
    const rows = Array.from({length: 25}, (_, index) =>
      buildCompletedBookingRow({
        providerRequestId: `req_completed_${index + 1}`,
        customerDisplayName: `Customer ${index + 1}`,
        guestCount: 10,
        providerNetAmount: 1_000,
      }),
    );

    render(
      <ProviderCompletedBookingsReport
        initialPayload={buildCompletedReportPayload(rows)}
      />,
    );

    const summaryStrip = screen.getByRole("region", {
      name: "Completed bookings summary",
    });
    // Full 25-row totals shown even though page 1 displays 20 rows (after revealing hidden amount).
    expect(within(summaryStrip).getByText("25")).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(within(summaryStrip).getByText("₱25,000.00")).toBeVisible();
    const table = screen.getByRole("table", {name: "Completed bookings report"});
    expect(within(table).getByText("Customer 1")).toBeVisible();
    expect(within(table).queryByText("Customer 21")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {name: "Next"}));
    expect(within(table).getByText("Customer 21")).toBeVisible();
    // Period totals remain unchanged on page 2.
    expect(within(summaryStrip).getByText("25")).toBeVisible();
    expect(within(summaryStrip).getByText("₱25,000.00")).toBeVisible();

    // PDF exports all 25 rows, not just the 5 rows on page 2.
    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export PDF/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    expect(mocks.downloadPdf.mock.calls[0]?.[0].rows).toHaveLength(25);
  });

  it("validates custom date ranges and filters via date presets", async () => {
    mocks.loadCompletedReport.mockResolvedValueOnce(
      buildCompletedReportPayload(
        [
          buildCompletedBookingRow({
            providerRequestId: "req_filtered",
            customerDisplayName: "Ana Reyes",
            guestCount: 60,
            providerNetAmount: 30_000,
          }),
        ],
        {
          periodLabel: "Nov 1, 2026 – Nov 30, 2026",
          filters: {
            datePreset: "last_30_days",
            startDate: null,
            endDate: null,
          },
        },
      ),
    );

    render(
      <ProviderCompletedBookingsReport
        initialPayload={buildCompletedReportPayload([buildCompletedBookingRow()])}
      />,
    );

    fireEvent.change(screen.getByLabelText("Event period"), {
      target: {value: "custom"},
    });
    fireEvent.click(screen.getByRole("button", {name: "Apply"}));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose a start date, an end date, or both for a custom date range.",
    );
    expect(mocks.loadCompletedReport).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("From event date"), {
      target: {value: "2026-12-10"},
    });
    fireEvent.change(screen.getByLabelText("To event date"), {
      target: {value: "2026-12-01"},
    });
    fireEvent.click(screen.getByRole("button", {name: "Apply"}));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Start date cannot be later than end date.",
    );
    expect(mocks.loadCompletedReport).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("To event date"), {
      target: {value: "2026-12-31"},
    });
    fireEvent.click(screen.getByRole("button", {name: "Apply"}));

    await waitFor(() => {
      expect(mocks.loadCompletedReport).toHaveBeenCalledWith({
        datePreset: "custom",
        startDate: "2026-12-10",
        endDate: "2026-12-31",
      });
    });
    const table = screen.getByRole("table", {name: "Completed bookings report"});
    expect(within(table).getByText("Ana Reyes")).toBeVisible();
  });

  it("allows empty-state report export and print cleanly like Admin Reports", () => {
    render(
      <ProviderCompletedBookingsReport
        initialPayload={buildCompletedReportPayload([])}
      />,
    );

    expect(screen.getByText("No completed bookings yet")).toBeVisible();
    expect(screen.getByRole("button", {name: /^Export$/i})).toBeEnabled();
    expect(screen.getByRole("button", {name: "Print"})).toBeEnabled();
  });

  it("opens Booking details in-place with Back to Reports instead of navigating to My Bookings", async () => {
    mocks.loadBookingDetail.mockResolvedValueOnce({
      providerRequestId: "req_completed_1",
      mainEventId: "evt_1",
      providerId: "prov_1",
      customerId: "cust_1",
      providerRequestStatus: "completed",
      mainEventStatus: "completed",
      paymentStatus: "paid",
      requestType: "catering",
      eventType: "wedding",
      eventDate: "2026-11-20T09:00:00.000Z",
      eventTime: "10:00",
      eventEndTime: "14:00",
      guestCount: 120,
      venueAddress: "Ormoc City",
      locationSummary: "Ormoc City",
      customerDisplayName: "Maria Santos",
      packageId: "pkg_1",
      packageName: "Grand Wedding Buffet",
      services: [],
      serviceSummary: "Grand Wedding Buffet",
      serviceCategory: "catering",
      requestedAmount: 85_000,
      acceptedAmount: 85_000,
      downPaymentAmount: 42_500,
      paymentAmount: 85_000,
      remainingBalance: 0,
      providerNetAmount: 85_000,
      commissionAmount: 0,
      companyAdvanceRequestStatus: null,
      companyAdvanceRequestAttemptCount: 0,
      companyAdvanceRequestMaxAttempts: 2,
      companyAdvanceRequestRemainingAttempts: 2,
      companyAdvanceStatus: null,
      currency: "PHP",
      payment: null,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-11-21T00:00:00.000Z",
      acceptedAt: "2026-10-02T00:00:00.000Z",
      confirmedAt: "2026-10-03T00:00:00.000Z",
      startedAt: "2026-11-20T08:00:00.000Z",
      completedAt: "2026-11-20T15:00:00.000Z",
      cancelledAt: null,
      rejectionReason: null,
      cancellationReason: null,
      cancellationActor: null,
      refundEligibility: {
        evidenceStatus: "policy_backed",
        currentStage: null,
        activeCancellationLocked: false,
        canMarkPreparationStarted: false,
      },
      timelineCount: 1,
    });
    mocks.loadBookingTimeline.mockResolvedValueOnce({
      providerRequestId: "req_completed_1",
      entries: [],
      totalCount: 0,
    });

    render(
      <ProviderCompletedBookingsReport
        initialPayload={buildCompletedReportPayload([
          buildCompletedBookingRow(),
        ])}
      />,
    );

    const table = screen.getByRole("table", {name: "Completed bookings report"});
    fireEvent.click(
      within(table).getByRole("button", {
        name: "View booking for Maria Santos",
      }),
    );

    await waitFor(() => {
      expect(mocks.loadBookingDetail).toHaveBeenCalledWith("req_completed_1");
    });
    const dialog = await screen.findByRole("dialog", {name: "Booking details"});
    expect(
      within(dialog).getByRole("button", {name: /Back to Reports/i}),
    ).toBeVisible();
  });
});

describe("ProviderPremiumAnalyticsPanel", () => {
  it("renders a locked Premium upgrade card without Export PDF or Print for Basic providers", () => {
    render(
      <ProviderPremiumAnalyticsPanel
        analytics={lockedAnalytics}
        promo={introPromo}
      />,
    );

    expect(
      screen.getByRole("heading", {
        name: "Unlock conversion & earnings analytics",
      }),
    ).toBeVisible();
    expect(screen.getByText("50% OFF FIRST MONTH")).toBeVisible();
    expect(
      screen.getByRole("link", {name: "Try first month for only ₱499"}),
    ).toHaveAttribute("href", "/provider/subscription");
    expect(screen.queryByTestId("recharts-area-chart")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: /^Export$/i}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Print"}),
    ).not.toBeInTheDocument();
  });

  it("renders unlocked KPIs, redesigned charts, conversion funnel, period filter, Export menu, and Print actions for Premium providers", async () => {
    const user = userEvent.setup();
    mocks.loadAnalyticsReport.mockResolvedValueOnce({
      ...detailedAnalytics,
      periodLabel: "This year",
      filters: {datePreset: "this_year", startDate: null, endDate: null},
      requestCount: 25,
      acceptedCount: 18,
      paidOrCompletedCount: 11,
      completedCount: 6,
      conversionRate: 44,
      totalEarningsInCentavos: 800_000,
    });

    render(
      <ProviderPremiumAnalyticsPanel
        analytics={detailedAnalytics}
        promo={{...introPromo, showPremiumPromo: false, usingIntroPrice: false}}
      />,
    );

    const kpis = screen.getByRole("region", {name: "Premium analytics KPIs"});
    expect(within(kpis).getByText("45")).toBeVisible();
    expect(within(kpis).getByText("32")).toBeVisible();
    expect(within(kpis).getByText("20")).toBeVisible();
    expect(within(kpis).queryByText("₱12,500")).not.toBeInTheDocument();
    expect(within(kpis).getByText("₱••••••")).toBeVisible();
    expect(within(kpis).queryByRole("button")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(within(kpis).getByText("₱12,500")).toBeVisible();
    expect(within(kpis).getByText("44.4% conversion · 11 completed")).toBeVisible();

    expect(screen.getByRole("heading", {name: "Earnings trend"})).toBeVisible();
    expect(
      screen.getByRole("heading", {name: "Booking funnel by month"}),
    ).toBeVisible();
    expect(screen.getByRole("heading", {name: "Top packages"})).toBeVisible();

    expect(screen.getByTestId("recharts-area-chart")).toBeInTheDocument();
    expect(screen.getAllByTestId("recharts-bar-chart")).toHaveLength(1);
    expect(screen.getByLabelText("Period conversion funnel")).toBeVisible();
    expect(screen.getByText("Busog Na Set - Bilao Package")).toBeVisible();
    // Unified Top Packages shows exact conversion rate matching PDF output.
    expect(screen.getByText("66.7%")).toBeVisible();
    expect(screen.getByText("71.4%")).toBeVisible();
    // Earnings trend card displays peak / average / total summary highlights without a duplicate month list.
    expect(screen.getByText("Peak month")).toBeVisible();
    expect(screen.getByText("₱8,000.00")).toBeVisible();

    // Switching period preset reloads analytics and keeps PDF/Print in sync.
    fireEvent.change(screen.getByLabelText("Analytics period"), {
      target: {value: "this_year"},
    });
    fireEvent.click(screen.getByRole("button", {name: "Apply"}));
    await waitFor(() => {
      expect(mocks.loadAnalyticsReport).toHaveBeenCalledWith({
        datePreset: "this_year",
        startDate: null,
        endDate: null,
      });
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export Excel/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadAnalyticsExcel).toHaveBeenCalledWith(
        expect.objectContaining({
          analytics: expect.objectContaining({periodLabel: "This year"}),
        }),
      );
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export CSV/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadAnalyticsCsv).toHaveBeenCalledWith(
        expect.objectContaining({
          analytics: expect.objectContaining({periodLabel: "This year"}),
        }),
      );
    });

    await user.click(screen.getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export PDF/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    expect(mocks.downloadPdf.mock.calls[0]?.[0]).toMatchObject({
      fileSlug: "feasta-provider-analytics-report",
      title: "Provider Performance & Analytics Report",
      periodLabel: "This year",
    });

    fireEvent.click(screen.getByRole("button", {name: "Print"}));
    expect(mocks.printReport).toHaveBeenCalledOnce();
    expect(mocks.printReport.mock.calls[0]?.[0].periodLabel).toBe("This year");
  });
});

describe("ProviderReportArchivesPanel", () => {
  it("renders archived payment reports with retention locks, view drawer exports, and deletes eligible archives after confirmation", async () => {
    const user = userEvent.setup();
    const protectedArchive = {
      archiveId: "parc_protected",
      providerId: "prov_1",
      module: "payments" as const,
      moduleLabel: "Payments Report",
      title: "2026 Q4 Payments Archive",
      notes: "Bookkeeping snapshot",
      periodLabel: "Oct 1, 2026 – Dec 31, 2026",
      filterSummary: "Status: All statuses | 1 payment",
      headlineMetricLabel: "Net earnings",
      headlineMetricFormatted: "₱85,000.00",
      headlineMetricInCentavos: 8_500_000,
      rowCount: 1,
      chunkCount: 1,
      snapshotGeneratedAt: "2026-12-11T08:00:00.000Z",
      archivedAt: "2026-12-11T08:00:00.000Z",
      archivedAtLabel: "Dec 11, 2026, 4:00 PM",
      archivedByUid: "provider_user_1",
      archivedByEmail: "owner@emerald.ph",
      retentionMode: "preset_years" as const,
      retentionYears: 3,
      retainUntil: "2029-12-10T16:00:00.000Z",
      retainUntilDateKey: "2029-12-11",
      retainUntilLabel: "Dec 11, 2029",
      retentionStatus: "protected" as const,
      retentionStatusLabel: "Protected",
      canDelete: false,
      daysUntilEligible: 1096,
    };
    const expiredArchive = {
      ...protectedArchive,
      archiveId: "parc_expired",
      title: "2023 Payments Archive",
      periodLabel: "Jan 1, 2023 – Dec 31, 2023",
      retainUntil: "2026-12-09T16:00:00.000Z",
      retainUntilDateKey: "2026-12-10",
      retainUntilLabel: "Dec 10, 2026",
      retentionStatus: "eligible_for_deletion" as const,
      retentionStatusLabel: "Eligible for deletion",
      canDelete: true,
      daysUntilEligible: 0,
    };

    const archivesFixture: ProviderReportArchiveListPayload = {
      generatedAt: "2026-12-11T08:00:00.000Z",
      filters: DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS,
      defaultRetentionYears: 3,
      summary: {totalCount: 2, protectedCount: 1, eligibleCount: 1},
      rows: [protectedArchive, expiredArchive],
    };

    const detailPayload = buildPaymentsReportPayload([buildPaymentReportRow()], {
      periodLabel: protectedArchive.periodLabel,
    });
    mocks.loadArchiveDetail.mockResolvedValue({
      archive: protectedArchive,
      payload: detailPayload,
    });
    mocks.deleteArchive.mockResolvedValue({deletedArchiveId: "parc_expired"});
    mocks.loadArchives.mockResolvedValue({
      ...archivesFixture,
      summary: {totalCount: 1, protectedCount: 1, eligibleCount: 0},
      rows: [protectedArchive],
    });

    render(<ProviderReportArchivesPanel initialPayload={archivesFixture} />);

    const table = screen.getByRole("table", {name: "Archived payment reports"});
    expect(within(table).getByText("2026 Q4 Payments Archive")).toBeVisible();
    expect(within(table).getByText("2023 Payments Archive")).toBeVisible();
    // Amounts masked by default until Show amounts is clicked
    expect(within(table).queryByText("₱85,000.00")).not.toBeInTheDocument();

    // Open archive detail drawer and export Excel/CSV/PDF/Print with archive metadata
    await user.click(
      within(table).getByRole("button", {
        name: "View 2026 Q4 Payments Archive",
      }),
    );
    const drawer = await screen.findByRole("dialog", {
      name: "2026 Q4 Payments Archive",
    });
    await waitFor(() => {
      expect(mocks.loadArchiveDetail).toHaveBeenCalledWith("parc_protected");
      expect(within(drawer).getByText("Maria Santos")).toBeVisible();
    });

    await user.click(within(drawer).getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export Excel/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPaymentsExcel).toHaveBeenCalledWith(
        detailPayload,
        expect.objectContaining({
          archiveId: "parc_protected",
          retainUntilLabel: "Dec 11, 2029",
        }),
      );
    });

    await user.click(within(drawer).getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export CSV/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPaymentsCsv).toHaveBeenCalledWith(
        detailPayload,
        expect.objectContaining({
          archiveId: "parc_protected",
          retainUntilLabel: "Dec 11, 2029",
        }),
      );
    });

    await user.click(within(drawer).getByRole("button", {name: /^Export$/i}));
    await user.click(
      await screen.findByRole("menuitem", {name: /Export PDF/i}),
    );
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledWith(
        expect.objectContaining({
          fileSlug: "feasta-provider-payments-report-archive-parc_pro",
          title: "Provider Payments Report (Archived Snapshot)",
        }),
      );
    });

    await user.click(within(drawer).getByRole("button", {name: /^Print$/i}));
    expect(mocks.printReport).toHaveBeenCalledWith(
      expect.objectContaining({
        fileSlug: "feasta-provider-payments-report-archive-parc_pro",
      }),
    );

    await user.click(within(drawer).getByRole("button", {name: /Close dialog/i}));

    // Protected row shows locked delete item
    await user.click(
      screen.getByRole("button", {
        name: "More actions for 2026 Q4 Payments Archive",
      }),
    );
    const lockedItem = await screen.findByRole("menuitem", {
      name: /Locked until Dec 11, 2029/i,
    });
    expect(lockedItem).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Escape}");

    // Eligible row allows delete with confirmation
    await user.click(
      screen.getByRole("button", {
        name: "More actions for 2023 Payments Archive",
      }),
    );
    await user.click(
      await screen.findByRole("menuitem", {name: /Delete archive/i}),
    );
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", {name: /Delete archive/i}),
    );

    await waitFor(() => {
      expect(mocks.deleteArchive).toHaveBeenCalledWith("parc_expired");
    });
  });
});

describe("provider report PDF and clean print value output", () => {
  it("generates valid PDF documents for Completed Bookings, Payments, and multi-section Analytics", async () => {
    const completedSpec = buildProviderCompletedBookingsReportSpec(
      buildCompletedReportPayload([buildCompletedBookingRow()], {
        periodLabel: "Nov 1, 2026 – Nov 30, 2026",
        filters: {
          datePreset: "custom",
          startDate: "2026-11-01",
          endDate: "2026-11-30",
        },
        generatedAt: "2026-12-06T08:00:00.000Z",
      }),
    );
    const completedPdf = await createSubModuleReportPdf(completedSpec);
    expect(completedPdf.fileName).toBe(
      "feasta-provider-completed-bookings-report-2026-12-06.pdf",
    );
    expect(completedPdf.blob.type).toBe("application/pdf");
    expect(String.fromCharCode(...completedPdf.bytes.slice(0, 5))).toBe(
      "%PDF-",
    );

    const analyticsSpec = buildProviderAnalyticsReportSpec({
      analytics: detailedAnalytics,
      generatedAt: "2026-12-06T08:00:00.000Z",
    });
    const analyticsPdf = await createSubModuleReportPdf(analyticsSpec);
    expect(analyticsPdf.fileName).toBe(
      "feasta-provider-analytics-report-2026-12-06.pdf",
    );
    expect(String.fromCharCode(...analyticsPdf.bytes.slice(0, 5))).toBe(
      "%PDF-",
    );

    const paymentsPayload = buildPaymentsReportPayload([
      buildPaymentReportRow(),
    ]);
    const paymentsSpec = buildProviderPaymentsReportSpec(paymentsPayload);
    const paymentsPdf = await createSubModuleReportPdf(paymentsSpec);
    expect(paymentsPdf.fileName).toBe(
      "feasta-provider-payments-report-2026-12-06.pdf",
    );
    expect(String.fromCharCode(...paymentsPdf.bytes.slice(0, 5))).toBe("%PDF-");
    expect(paymentsSpec.summary).toEqual([
      {label: "Payments", value: "1"},
      {label: "Earned", value: "₱85,000.00"},
      {label: "Refunded / Reversed", value: "₱0.00"},
      {label: "Net Earnings", value: "₱85,000.00"},
    ]);
  });

  it("builds escaped standalone print HTML with FEASTA Provider Report footer and no web chrome", () => {
    const spec = buildProviderCompletedBookingsReportSpec(
      buildCompletedReportPayload(
        [
          buildCompletedBookingRow({
            customerDisplayName: `<script>alert("xss")</script> & Catering`,
          }),
        ],
        {generatedAt: "2026-12-06T08:00:00.000Z"},
      ),
    );
    const html = buildPrintableReportHtml(spec);

    expect(html).toContain("Completed Bookings Report");
    expect(html).toContain("FEASTA Provider Report — Confidential");
    expect(html).toContain(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; Catering",
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("Export PDF");
    expect(html).not.toContain("Collapse sidebar");

    const analyticsHtml = buildPrintableReportHtml(
      buildProviderAnalyticsReportSpec({
        analytics: detailedAnalytics,
        generatedAt: "2026-12-06T08:00:00.000Z",
      }),
    );
    expect(analyticsHtml).toContain("Monthly Bookings &amp; Earnings Trend");
    expect(analyticsHtml).toContain("Top Packages");
    expect(analyticsHtml).toContain("Busog Na Set - Bilao Package");
  });
});
