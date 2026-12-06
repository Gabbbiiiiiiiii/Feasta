import type {ReactNode} from "react";
import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  loadCompletedReport: vi.fn(),
  loadCompletedExport: vi.fn(),
  downloadPdf: vi.fn(),
  printReport: vi.fn(),
}));

vi.mock("@/app/provider/reports/actions", () => ({
  loadProviderCompletedBookingsReportAction: mocks.loadCompletedReport,
  loadProviderCompletedBookingsExportAction: mocks.loadCompletedExport,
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
import {ProviderPremiumAnalyticsPanel} from "@/components/provider/reports/provider-premium-analytics-panel";
import {createSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {buildPrintableReportHtml} from "@/lib/admin/reports/admin-report-print";
import type {
  ProviderBooking,
  ProviderBookingPage,
} from "@/lib/provider/bookings/provider-booking-types";
import type {ProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-types";
import type {
  ProviderPayment,
  ProviderPaymentSummary,
} from "@/lib/provider/payments/provider-payment-types";
import {
  buildProviderAnalyticsReportSpec,
  buildProviderCompletedBookingsReportSpec,
  buildProviderPaymentsReportSpec,
} from "@/lib/provider/reports/provider-report-specs";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

function buildBooking(
  overrides: Partial<ProviderBooking> = {},
): ProviderBooking {
  return {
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
    venueAddress: "Makati City",
    locationSummary: "Makati City",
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
    timelineCount: 4,
    ...overrides,
  };
}

function buildBookingPage(
  bookings: ProviderBooking[],
  overrides: Partial<ProviderBookingPage> = {},
): ProviderBookingPage {
  return {
    bookings,
    hasMore: false,
    nextCursor: null,
    skippedMalformedCount: 0,
    totalCount: bookings.length,
    totalPages: 1,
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
  mocks.loadCompletedReport.mockReset();
  mocks.loadCompletedExport.mockReset();
  mocks.downloadPdf.mockReset();
  mocks.downloadPdf.mockResolvedValue(
    "feasta-provider-completed-bookings-report-2026-12-06.pdf",
  );
  mocks.printReport.mockReset();
});

describe("ProviderCompletedBookingsReport", () => {
  it("renders summary KPIs, completed booking records, and Admin-consistent Export PDF and Print actions", async () => {
    render(
      <ProviderCompletedBookingsReport
        initialPage={buildBookingPage([
          buildBooking(),
          buildBooking({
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
    expect(screen.getByText("Maria Santos")).toBeVisible();
    expect(screen.getByText("Juan Dela Cruz")).toBeVisible();
    expect(screen.getByText("Grand Wedding Buffet")).toBeVisible();
    expect(screen.getByText("₱130,000.00")).toBeVisible();
    expect(screen.getByText("200")).toBeVisible();

    const exportPdfButton = screen.getByRole("button", {name: "Export PDF"});
    const printButton = screen.getByRole("button", {name: "Print"});
    expect(exportPdfButton).toBeEnabled();
    expect(printButton).toBeEnabled();

    fireEvent.click(exportPdfButton);
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    expect(mocks.downloadPdf.mock.calls[0]?.[0]).toMatchObject({
      fileSlug: "feasta-provider-completed-bookings-report",
      title: "Completed Bookings Report",
      footerLabel: "FEASTA Provider Report — Confidential",
    });
    expect(mocks.downloadPdf.mock.calls[0]?.[0].rows).toHaveLength(2);

    fireEvent.click(printButton);
    expect(mocks.printReport).toHaveBeenCalledOnce();
    expect(mocks.printReport.mock.calls[0]?.[0]).toMatchObject({
      title: "Completed Bookings Report",
    });
  });

  it("loads full bounded export rows when paginated before generating PDF", async () => {
    mocks.loadCompletedExport.mockResolvedValueOnce([
      buildBooking(),
      buildBooking({
        providerRequestId: "req_completed_2",
        customerDisplayName: "Second Page Customer",
      }),
    ]);

    render(
      <ProviderCompletedBookingsReport
        initialPage={buildBookingPage([buildBooking()], {
          hasMore: true,
          nextCursor: "cursor_page_2",
          totalCount: 2,
          totalPages: 2,
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));

    await waitFor(() => {
      expect(mocks.loadCompletedExport).toHaveBeenCalledWith({
        dateFrom: null,
        dateTo: null,
      });
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    expect(mocks.downloadPdf.mock.calls[0]?.[0].rows).toHaveLength(2);
  });

  it("validates invalid date ranges and filters via server action", async () => {
    mocks.loadCompletedReport.mockResolvedValueOnce(
      buildBookingPage([
        buildBooking({
          providerRequestId: "req_filtered",
          customerDisplayName: "Ana Reyes",
          guestCount: 60,
          providerNetAmount: 30_000,
        }),
      ]),
    );

    render(
      <ProviderCompletedBookingsReport
        initialPage={buildBookingPage([buildBooking()])}
      />,
    );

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
        pageSize: 20,
        cursor: null,
        dateFrom: "2026-12-10",
        dateTo: "2026-12-31",
      });
    });
    expect(screen.getByText("Ana Reyes")).toBeVisible();
  });

  it("allows empty-state report export and print cleanly like Admin Reports", () => {
    render(
      <ProviderCompletedBookingsReport initialPage={buildBookingPage([])} />,
    );

    expect(screen.getByText("No completed bookings yet")).toBeVisible();
    expect(screen.getByRole("button", {name: "Export PDF"})).toBeEnabled();
    expect(screen.getByRole("button", {name: "Print"})).toBeEnabled();
  });

  it("paginates forward and backward with opaque cursors", async () => {
    mocks.loadCompletedReport
      .mockResolvedValueOnce(
        buildBookingPage(
          [
            buildBooking({
              providerRequestId: "req_page_2",
              customerDisplayName: "Page Two Customer",
            }),
          ],
          {hasMore: false, nextCursor: null, totalCount: 2, totalPages: 2},
        ),
      )
      .mockResolvedValueOnce(
        buildBookingPage([buildBooking()], {
          hasMore: true,
          nextCursor: "cursor_page_2",
          totalCount: 2,
          totalPages: 2,
        }),
      );

    render(
      <ProviderCompletedBookingsReport
        initialPage={buildBookingPage([buildBooking()], {
          hasMore: true,
          nextCursor: "cursor_page_2",
          totalCount: 2,
          totalPages: 2,
        })}
      />,
    );

    expect(screen.getByRole("button", {name: "Previous"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button", {name: "Next"}));

    await waitFor(() => {
      expect(mocks.loadCompletedReport).toHaveBeenNthCalledWith(1, {
        pageSize: 20,
        cursor: "cursor_page_2",
        dateFrom: null,
        dateTo: null,
      });
    });
    expect(screen.getByText("Page Two Customer")).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: "Previous"}));

    await waitFor(() => {
      expect(mocks.loadCompletedReport).toHaveBeenNthCalledWith(2, {
        pageSize: 20,
        cursor: null,
        dateFrom: null,
        dateTo: null,
      });
    });
    expect(screen.getByText("Maria Santos")).toBeVisible();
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

  it("renders unlocked KPIs, charts, Export PDF, and Print actions for Premium providers", async () => {
    render(
      <ProviderPremiumAnalyticsPanel
        analytics={detailedAnalytics}
        promo={{...introPromo, showPremiumPromo: false, usingIntroPrice: false}}
      />,
    );

    expect(screen.getByText("45")).toBeVisible();
    expect(screen.getByText("32")).toBeVisible();
    expect(screen.getByText("20")).toBeVisible();
    expect(screen.getByText("₱12,500")).toBeVisible();
    expect(screen.getByText("44.4% conversion · 11 completed")).toBeVisible();

    expect(screen.getByRole("heading", {name: "Earnings trend"})).toBeVisible();
    expect(
      screen.getByRole("heading", {name: "Booking funnel by month"}),
    ).toBeVisible();
    expect(screen.getByRole("heading", {name: "Top packages"})).toBeVisible();

    expect(screen.getByTestId("recharts-area-chart")).toBeInTheDocument();
    expect(screen.getAllByTestId("recharts-bar-chart")).toHaveLength(2);
    expect(screen.getByText("Busog Na Set - Bilao Package")).toBeVisible();
    expect(screen.getByText("₱4,500.00")).toBeVisible();
    expect(screen.getByText("₱8,000.00")).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: "Export PDF"}));
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledOnce();
    });
    expect(mocks.downloadPdf.mock.calls[0]?.[0]).toMatchObject({
      fileSlug: "feasta-provider-analytics-report",
      title: "Provider Performance & Analytics Report",
    });

    fireEvent.click(screen.getByRole("button", {name: "Print"}));
    expect(mocks.printReport).toHaveBeenCalledOnce();
  });
});

describe("provider report PDF and clean print value output", () => {
  it("generates valid PDF documents for Completed Bookings, Payments, and multi-section Analytics", async () => {
    const completedSpec = buildProviderCompletedBookingsReportSpec({
      bookings: [buildBooking()],
      dateFrom: "2026-11-01",
      dateTo: "2026-11-30",
      generatedAt: "2026-12-06T08:00:00.000Z",
    });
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

    const payment: ProviderPayment = {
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
      status: "paid",
      refundStatus: null,
      createdAt: "2026-11-01T08:00:00.000Z",
      updatedAt: "2026-11-01T08:05:00.000Z",
      paidAt: "2026-11-01T08:05:00.000Z",
      failedAt: null,
      expiredAt: null,
      refundedAt: null,
    };
    const summary: ProviderPaymentSummary = {
      confirmedCustomerPayments: {count: 1, totalAmountInCentavos: 8_500_000},
      processingPayments: {count: 0, totalAmountInCentavos: 0},
      failedPayments: {count: 0, totalAmountInCentavos: 0},
      expiredPayments: {count: 0, totalAmountInCentavos: 0},
      fullyRefundedPayments: {count: 0, totalAmountInCentavos: 0},
      paymentRecords: 1,
      refundAwaitingConfirmation: 0,
    };
    const finance: ProviderFinanceOverview = {
      payoutAccount: {
        setupStatus: "not_started",
        linkedAccountType: null,
        invitationStatus: null,
        activationStatus: null,
        payoutReady: true,
        relationshipStatus: null,
        settlementTransportMode: "disabled",
        settlementTransportReady: false,
        paymongoAccountId: null,
        childAccountPresent: false,
        activationProfileComplete: true,
        identityVerificationStatus: null,
        gatewayLastStatusCode: null,
        updatedAt: null,
      },
      earningSummary: {
        pendingAmountInCentavos: 100_000,
        availableAmountInCentavos: 250_000,
        paidAmountInCentavos: 8_500_000,
        reversedAmountInCentavos: 0,
      },
      earnings: [],
      settlementSummary: {
        awaitingAvailabilityAmountInCentavos: 0,
        readyAmountInCentavos: 250_000,
        reservedAmountInCentavos: 0,
        paidOutAmountInCentavos: 8_500_000,
        reconciliationRequiredCount: 0,
      },
      settlements: [],
      mockWithdrawals: [],
    };
    const paymentsSpec = buildProviderPaymentsReportSpec({
      payments: [payment],
      summary,
      finance,
      statusFilter: "all",
      pageNumber: 1,
      hasMore: false,
      generatedAt: "2026-12-06T08:00:00.000Z",
    });
    const paymentsPdf = await createSubModuleReportPdf(paymentsSpec);
    expect(paymentsPdf.fileName).toBe(
      "feasta-provider-payments-report-2026-12-06.pdf",
    );
    expect(String.fromCharCode(...paymentsPdf.bytes.slice(0, 5))).toBe("%PDF-");
  });

  it("builds escaped standalone print HTML with FEASTA Provider Report footer and no web chrome", () => {
    const spec = buildProviderCompletedBookingsReportSpec({
      bookings: [
        buildBooking({
          customerDisplayName: `<script>alert("xss")</script> & Catering`,
        }),
      ],
      dateFrom: "",
      dateTo: "",
      generatedAt: "2026-12-06T08:00:00.000Z",
    });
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
