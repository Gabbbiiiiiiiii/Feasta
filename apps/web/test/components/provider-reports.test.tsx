import type {ReactNode} from "react";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  loadPaymentsReport: vi.fn(),
  loadPaymentDetail: vi.fn(),
  loadBookingDetail: vi.fn(),
  loadBookingTimeline: vi.fn(),
  loadCompletedReport: vi.fn(),
  loadAnalyticsReport: vi.fn(),
  downloadPdf: vi.fn(),
  printReport: vi.fn(),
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
}));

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
  it("renders filtered-period report KPIs synced across screen, PDF, and Print without live wallet ops", async () => {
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

    // Filter by date preset and status -> updates screen strip, PDF, and Print together.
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

    fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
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
});

describe("ProviderCompletedBookingsReport", () => {
  it("renders trusted period totals synced across screen, Export PDF, and Print", async () => {
    render(
      <ProviderCompletedBookingsReport
        initialPayload={buildCompletedReportPayload([
          buildCompletedBookingRow(),
          buildCompletedBookingRow({
            providerRequestId: "req_completed_2",
            customerDisplayName: "Juan Dela Cruz",
            packageName: "Fiesta Lechon Package",
            guestCount: 80,
            providerNetAmount: 45_000,
          }),
        ])}
      />,
    );

    expect(
      screen.getByRole("heading", {name: "Completed Bookings Report"}),
    ).toBeVisible();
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

    fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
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
    fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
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
    expect(screen.getByRole("button", {name: "Export PDF"})).toBeEnabled();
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
      screen.queryByRole("button", {name: "Export PDF"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Print"}),
    ).not.toBeInTheDocument();
  });

  it("renders unlocked KPIs, redesigned charts, conversion funnel, period filter, Export PDF, and Print actions for Premium providers", async () => {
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

    fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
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
