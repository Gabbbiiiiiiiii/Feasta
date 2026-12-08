import {render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {AdminReportsWorkspaceClient} from "@/components/admin/reports/admin-reports-workspace-client";
import type {AdminBooking} from "@/lib/admin/bookings/admin-booking-types";
import type {
  AdminPayment,
  AdminPaymentDetails,
} from "@/lib/admin/payments/admin-payment-types";
import {
  buildPrintableReportSpec,
  DEFAULT_BOOKINGS_REPORT_FILTERS,
  DEFAULT_FEE_WITHDRAWALS_FILTERS,
  DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
  DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
  DEFAULT_SERVICE_FEES_FILTERS,
  DEFAULT_USERS_DIRECTORY_FILTERS,
  parseAdminReportModuleTab,
  type BookingsReportPayload,
  type FeeWithdrawalsReportPayload,
  type ProviderPerformanceReportPayload,
  type ProviderSubscriptionsReportPayload,
  type ServiceFeesReportPayload,
  type UsersDirectoryReportPayload,
} from "@/lib/admin/reports/admin-report-modules-types";
import {
  createSubModuleReportPdf,
  sanitizePdfText,
} from "@/lib/admin/reports/admin-report-pdf";
import {buildPrintableReportHtml} from "@/lib/admin/reports/admin-report-print";

const mocks = vi.hoisted(() => ({
  loadModule: vi.fn(),
  loadPaymentDetails: vi.fn(),
  loadBookingDetails: vi.fn(),
  downloadPdf: vi.fn(),
  printReport: vi.fn(),
}));

vi.mock("@/app/admin/reports/actions", () => ({
  loadAdminReportModuleAction: mocks.loadModule,
  loadAdminReportAction: vi.fn(),
  loadAdminReportPaymentDetailsAction: mocks.loadPaymentDetails,
  loadAdminReportBookingDetailsAction: mocks.loadBookingDetails,
}));

vi.mock("@/lib/admin/reports/admin-report-pdf", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/admin/reports/admin-report-pdf")>();
  return {
    ...actual,
    downloadSubModuleReportPdf: mocks.downloadPdf,
  };
});

vi.mock("@/lib/admin/reports/admin-report-print", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/admin/reports/admin-report-print")>();
  return {
    ...actual,
    printSubModuleReport: mocks.printReport,
  };
});

const serviceFeesFixture: ServiceFeesReportPayload = {
  module: "service_fees",
  generatedAt: "2026-11-27T07:00:00.000Z",
  periodLabel: "Oct 29, 2026 - Nov 27, 2026",
  filters: DEFAULT_SERVICE_FEES_FILTERS,
  availableStatuses: ["paid", "partially_refunded"],
  summary: {
    recordCount: 2,
    grossFeeEarnedInCentavos: 15000,
    grossFeeEarnedFormatted: "₱150.00",
    feeRefundedInCentavos: 2000,
    feeRefundedFormatted: "₱20.00",
    netFeeInCentavos: 13000,
    netFeeFormatted: "₱130.00",
  },
  rows: [
    {
      id: "pay_1",
      dateLabel: "Nov 25, 2026",
      bookingCode: "BK-1001",
      customerName: "Sophia Ranalan",
      providerName: "Emerald Catering",
      paymentTypeLabel: "Full payment",
      customerPaidFormatted: "₱1,100.00",
      feeEarnedFormatted: "₱100.00",
      feeRefundedFormatted: "₱0.00",
      netFeeFormatted: "₱100.00",
      statusLabel: "Paid",
    },
    {
      id: "pay_2",
      dateLabel: "Nov 20, 2026",
      bookingCode: "BK-1002",
      customerName: "Gabriel Cruz",
      providerName: "Bagong Business",
      paymentTypeLabel: "Down payment",
      customerPaidFormatted: "₱550.00",
      feeEarnedFormatted: "₱50.00",
      feeRefundedFormatted: "₱20.00",
      netFeeFormatted: "₱30.00",
      statusLabel: "Partially refunded",
    },
  ],
};

const feeWithdrawalsFixture: FeeWithdrawalsReportPayload = {
  module: "fee_withdrawals",
  generatedAt: "2026-11-27T07:00:00.000Z",
  periodLabel: "Oct 29, 2026 - Nov 27, 2026",
  filters: DEFAULT_FEE_WITHDRAWALS_FILTERS,
  availableMethods: ["gcash"],
  availableSources: ["service_fees"],
  summary: {
    withdrawalCount: 1,
    totalWithdrawnInCentavos: 25000,
    totalWithdrawnFormatted: "₱250.00",
    currentAvailableInCentavos: 43220,
    currentAvailableFormatted: "₱432.20",
    serviceFeesAvailableInCentavos: 43220,
    serviceFeesAvailableFormatted: "₱432.20",
    subscriptionsAvailableInCentavos: 0,
    subscriptionsAvailableFormatted: "₱0.00",
  },
  rows: [
    {
      id: "wd_1",
      dateLabel: "Nov 26, 2026, 2:00 PM",
      reference: "company_commission_wd_1",
      sourceLabel: "Service fees",
      methodLabel: "GCash",
      accountName: "FEASTA Admin",
      destination: "09******21",
      amountFormatted: "₱250.00",
      statusLabel: "Completed",
    },
  ],
};

const subscriptionsFixture: ProviderSubscriptionsReportPayload = {
  module: "subscriptions",
  generatedAt: "2026-11-27T07:00:00.000Z",
  periodLabel: "Oct 29, 2026 - Nov 27, 2026",
  filters: DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
  availableStatuses: ["paid"],
  summary: {
    paymentCount: 1,
    activePremiumCount: 1,
    subscriptionRevenueInCentavos: 99_900,
    subscriptionRevenueFormatted: "₱999.00",
    availableToWithdrawInCentavos: 99_900,
    availableToWithdrawFormatted: "₱999.00",
  },
  rows: [
    {
      id: "psub_001",
      dateLabel: "Nov 26, 2026, 10:00 AM",
      reference: "psub_001",
      providerId: "prov_1",
      providerName: "Emerald Catering",
      rateLabel: "Regular rate",
      methodLabel: "GCASH",
      periodLabel: "Nov 26, 2026 – Dec 26, 2026",
      amountFormatted: "₱999.00",
      statusLabel: "Paid",
      walletSyncLabel: "Credited to wallet",
    },
  ],
};

const bookingsFixture: BookingsReportPayload = {
  module: "bookings",
  generatedAt: "2026-11-27T07:00:00.000Z",
  periodLabel: "Oct 29, 2026 - Nov 27, 2026",
  filters: DEFAULT_BOOKINGS_REPORT_FILTERS,
  availableStatuses: ["completed", "cancelled"],
  summary: {
    totalBookings: 4,
    activeBookings: 1,
    completedBookings: 1,
    cancelledBookings: 1,
    expiredBookings: 1,
    rejectedBookings: 0,
  },
  rows: [
    {
      id: "bk_1",
      bookingCode: "BK-1001",
      eventDateLabel: "Dec 12, 2026",
      eventTypeLabel: "Wedding",
      customerName: "Sophia Ranalan",
      providerNames: "Emerald Catering",
      bookingStatusLabel: "Completed",
      paymentStatusLabel: "Paid",
      paidFormatted: "₱1,100.00",
      refundedFormatted: "₱0.00",
    },
  ],
};

const providersFixture: ProviderPerformanceReportPayload = {
  module: "providers",
  generatedAt: "2026-11-27T07:00:00.000Z",
  periodLabel: "Oct 29, 2026 - Nov 27, 2026",
  filters: DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
  availableServiceCategories: [
    ["catering", "Catering"],
    ["photography", "Photography"],
  ],
  summary: {
    providerCount: 2,
    topByBookingsLabel: "Emerald Catering (12)",
    highestRatedLabel: "Royal Feast (4.9)",
    totalCompletedEvents: 15,
  },
  rows: [
    {
      id: "prov_1",
      rank: 1,
      providerName: "Emerald Catering",
      serviceCategoryLabel: "Catering",
      totalBookings: 12,
      completedEvents: 10,
      cancelledBookings: 1,
      acceptanceRateFormatted: "91.7%",
      ratingLabel: "4.7 (8)",
      ratingAverage: 4.7,
      reviewCount: 8,
      grossValueInCentavos: 12000000,
      grossValueFormatted: "₱120,000.00",
    },
    {
      id: "prov_2",
      rank: 2,
      providerName: "Royal Feast",
      serviceCategoryLabel: "Photography",
      totalBookings: 6,
      completedEvents: 5,
      cancelledBookings: 0,
      acceptanceRateFormatted: "100.0%",
      ratingLabel: "4.9 (11)",
      ratingAverage: 4.9,
      reviewCount: 11,
      grossValueInCentavos: 8500000,
      grossValueFormatted: "₱85,000.00",
    },
  ],
};

const usersFixture: UsersDirectoryReportPayload = {
  module: "users",
  generatedAt: "2026-11-27T07:00:00.000Z",
  periodLabel: "All registered accounts",
  filters: DEFAULT_USERS_DIRECTORY_FILTERS,
  availableRoles: ["customer", "provider"],
  availableStatuses: ["Active"],
  municipalities: [["ormoc city", "Ormoc City"]],
  summary: {
    totalUsers: 2,
    customersCount: 1,
    providersCount: 1,
    activeCount: 2,
    inactiveCount: 0,
    blockedCount: 0,
  },
  rows: [
    {
      id: "usr_1",
      fullName: "Sophia Ranalan",
      roleLabel: "Customer",
      email: "sophia@example.test",
      phone: "09171234567",
      municipality: "Ormoc City",
      bookingsCount: 4,
      dateJoinedLabel: "Oct 1, 2026",
      status: "Active",
    },
    {
      id: "usr_2",
      fullName: "Juan Dela Cruz (Emerald Catering)",
      roleLabel: "Provider",
      email: "emerald@example.test",
      phone: "09179999999",
      municipality: "Ormoc City",
      bookingsCount: 12,
      dateJoinedLabel: "Sep 15, 2026",
      status: "Active",
    },
  ],
};

const samplePaymentRecord: AdminPayment = {
  id: "pay_1",
  paymentId: "pay_1",
  bookingId: "bk_1",
  mainEventId: "bk_1",
  bookingCode: "BK-1001",
  providerRequestId: "pr_1",
  customerId: "usr_1",
  customerName: "Sophia Ranalan",
  customerEmail: "sophia@example.test",
  providerId: "prov_1",
  providerName: "Emerald Catering",
  amountInCentavos: 110000,
  formattedAmount: "₱1,100.00",
  commissionAmountInCentavos: 10000,
  formattedCommissionAmount: "₱100.00",
  currency: "PHP",
  paymentType: "provider_down_payment",
  paymentChoice: "full",
  gateway: "paymongo",
  status: "paid",
  gatewayResourceId: "paymongo_1",
  gatewayCheckoutId: "cs_1",
  createdAt: "2026-11-25T04:00:00Z",
  updatedAt: "2026-11-25T04:05:00Z",
  paidAt: "2026-11-25T04:05:00Z",
  failedAt: null,
  expiredAt: null,
  refundedAt: null,
  lastWebhookEventId: "evt_1",
  issues: [],
  refundEligibility: {eligible: true, reason: "eligible"},
};

const samplePaymentDetails: AdminPaymentDetails = {
  payment: samplePaymentRecord,
  booking: {
    exists: true,
    id: "bk_1",
    bookingCode: "BK-1001",
    eventType: "wedding",
    eventDate: "2026-12-12T00:00:00Z",
    status: "completed",
    paymentStatus: "paid",
  },
  providerRequest: {
    exists: true,
    id: "pr_1",
    status: "completed",
    requestType: "catering",
  },
  financialSummary: {recordState: "not_available"},
  payoutAccount: {recordState: "not_available"},
  providerFinance: {
    earning: {recordState: "not_found"},
    settlement: {recordState: "not_found"},
    payoutAttempts: {
      active: {recordState: "not_referenced", payoutAttemptId: null},
      last: {recordState: "not_referenced", payoutAttemptId: null},
    },
  },
  webhooks: [],
  auditHistory: [],
} as unknown as AdminPaymentDetails;

const sampleBookingDetails: AdminBooking = {
  id: "bk_1",
  reference: "BK-1001",
  status: "completed",
  paymentStatus: "paid",
  customerId: "usr_1",
  customer: {
    id: "usr_1",
    fullName: "Sophia Ranalan",
    email: "sophia@example.test",
    phoneNumber: "09171234567",
  },
  eventType: "Wedding",
  eventDate: "2026-12-12T00:00:00Z",
  eventTime: "14:00",
  guestCount: 120,
  venueName: "Ormoc Pavilion",
  venueAddress: "Real Street",
  city: "Ormoc City",
  notes: "Garden setup requested.",
  providerRequestCount: 1,
  pendingProviderRequestCount: 0,
  acceptedProviderRequestCount: 0,
  waitingPaymentProviderRequestCount: 0,
  paymentProcessingProviderRequestCount: 0,
  confirmedProviderRequestCount: 0,
  inProgressProviderRequestCount: 0,
  completedProviderRequestCount: 1,
  rejectedProviderRequestCount: 0,
  cancelledProviderRequestCount: 0,
  expiredProviderRequestCount: 0,
  totalAmount: 1100,
  totalPaidAmount: 1100,
  totalRefundedAmount: 0,
  outstandingAmount: 0,
  providerRequests: [],
  payments: [],
  createdAt: "2026-11-20T00:00:00Z",
  updatedAt: "2026-11-25T00:00:00Z",
  confirmedAt: "2026-11-25T00:00:00Z",
  completedAt: "2026-12-12T10:00:00Z",
  cancelledAt: null,
};

describe("admin reports sub-module workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.downloadPdf.mockResolvedValue("feasta-service-fees-report-2026-11-27.pdf");
    mocks.loadPaymentDetails.mockResolvedValue({details: samplePaymentDetails});
    mocks.loadBookingDetails.mockResolvedValue({booking: sampleBookingDetails});
    mocks.loadModule.mockImplementation(async (request) => {
      switch (request.module) {
        case "service_fees":
          return serviceFeesFixture;
        case "fee_withdrawals":
          return feeWithdrawalsFixture;
        case "subscriptions":
          return subscriptionsFixture;
        case "bookings":
          return bookingsFixture;
        case "providers":
          return providersFixture;
        case "users":
          return usersFixture;
      }
    });
  });

  it("renders the 6 core sub-module tabs with Export PDF and Print, without Export Excel or standalone Customer Directory", () => {
    render(
      <AdminReportsWorkspaceClient initialServiceFees={serviceFeesFixture} />,
    );

    const tablist = screen.getByRole("tablist", {name: "Report sub-modules"});
    expect(
      within(tablist)
        .getAllByRole("tab")
        .map((tab) => tab.textContent?.trim()),
    ).toEqual([
      "FEASTA Service Fees",
      "Fee Withdrawals",
      "Provider Subscriptions",
      "Bookings & Cancellations",
      "Provider Performance",
      "Users Directory",
    ]);

    expect(screen.getByRole("button", {name: /Export PDF/i})).toBeVisible();
    expect(screen.getByRole("button", {name: /Print/i})).toBeVisible();
    expect(
      screen.queryByRole("button", {name: /Export Excel/i}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", {name: /Customer Directory/i}),
    ).not.toBeInTheDocument();

    const table = screen.getByRole("table", {
      name: "FEASTA service fees report records",
    });
    expect(within(table).getByText("pay_1")).toBeVisible();
    expect(within(table).getByText("Full payment")).toBeVisible();
    expect(within(table).getByText("BK-1001")).toBeVisible();
    expect(within(table).getByText("Emerald Catering")).toBeVisible();
    expect(screen.getByText("Page 1 of 1")).toBeVisible();

    const summary = screen.getByLabelText("FEASTA Service Fees summary");
    expect(within(summary).getByText("Fee payments")).toBeVisible();
    expect(within(summary).queryByText("Transactions")).not.toBeInTheDocument();
    expect(
      screen.getByRole("combobox", {name: "Date range"}),
    ).toHaveValue("last_30_days");
    expect(
      screen.queryByText(/reads at most 5,000 source records/i),
    ).not.toBeInTheDocument();

    const feeStatusSelect = screen.getByRole("combobox", {
      name: "Payment status",
    });
    expect(
      within(feeStatusSelect)
        .getAllByRole("option")
        .map((option) => option.textContent?.trim()),
    ).toEqual(["All statuses", "Paid", "Partially refunded"]);
  });

  it("switches across sub-modules, loads their tables on demand, and applies Provider Performance sorting", async () => {
    const user = userEvent.setup();
    render(
      <AdminReportsWorkspaceClient initialServiceFees={serviceFeesFixture} />,
    );

    await user.click(screen.getByRole("tab", {name: /Fee Withdrawals/i}));
    const withdrawalsTable = await screen.findByRole("table", {
      name: "FEASTA fee withdrawals report records",
    });
    expect(withdrawalsTable).toBeVisible();
    expect(
      within(withdrawalsTable).getByText("company_comm…n_wd_1"),
    ).toBeVisible();
    expect(within(withdrawalsTable).queryByText("Completed")).not.toBeInTheDocument();
    const withdrawalsSummary = screen.getByLabelText("Fee Withdrawals summary");
    expect(within(withdrawalsSummary).getByText("Available now · Service fees")).toBeVisible();
    expect(within(withdrawalsSummary).getByText("Available now · Subscriptions")).toBeVisible();
    expect(
      within(withdrawalsSummary).queryByText("Current available balance"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", {name: /Provider Performance/i}));
    await waitFor(() => {
      expect(
        screen.getByRole("table", {
          name: "Provider performance and ratings report records",
        }),
      ).toBeVisible();
    });
    const providersSummary = screen.getByLabelText("Provider Performance summary");
    expect(within(providersSummary).getByText("Providers with activity")).toBeVisible();
    expect(within(providersSummary).getByText("Highest rated (all-time)")).toBeVisible();
    expect(within(providersSummary).queryByText("Providers listed")).not.toBeInTheDocument();
    expect(screen.getByText("Emerald Catering (12)")).toBeVisible();
    expect(screen.getByText("Royal Feast (4.9)")).toBeVisible();
    expect(
      screen.getByRole("combobox", {name: "Date range"}),
    ).toHaveValue("last_30_days");
    expect(
      within(screen.getByRole("combobox", {name: "Service category"}))
        .getAllByRole("option")
        .map((option) => option.textContent?.trim()),
    ).toEqual(["All service categories", "Catering", "Photography"]);

    await user.selectOptions(
      screen.getByRole("combobox", {name: "Rank providers by"}),
      "highest_rating",
    );
    await user.click(screen.getByRole("button", {name: "Apply filters"}));
    await waitFor(() => {
      expect(mocks.loadModule).toHaveBeenCalledWith({
        module: "providers",
        filters: expect.objectContaining({sortBy: "highest_rating"}),
      });
    });

    await user.click(screen.getByRole("tab", {name: /Users Directory/i}));
    const usersTable = await screen.findByRole("table", {
      name: "Users directory report records",
    });
    expect(usersTable).toBeVisible();
    expect(within(usersTable).getByText("sophia@example.test")).toBeVisible();
    expect(within(usersTable).getByText("emerald@example.test")).toBeVisible();
    expect(within(usersTable).getByText("Bookings / requests")).toBeVisible();
    const usersSummary = screen.getByLabelText("Users Directory summary");
    expect(within(usersSummary).getByText("Total users")).toBeVisible();
    expect(within(usersSummary).getByText("Active accounts")).toBeVisible();
    expect(within(usersSummary).queryByText("Inactive accounts")).not.toBeInTheDocument();
    expect(within(usersSummary).queryByText("Blocked accounts")).not.toBeInTheDocument();
    expect(
      screen.getByText(/directory reads at most 5,000 source records/i),
    ).toBeVisible();
    expect(
      within(screen.getByRole("combobox", {name: "User role"}))
        .getAllByRole("option")
        .map((option) => option.textContent?.trim()),
    ).toEqual(["All roles", "Customers", "Providers"]);
    expect(
      within(screen.getByRole("combobox", {name: "Account status"}))
        .getAllByRole("option")
        .map((option) => option.textContent?.trim()),
    ).toEqual(["All statuses", "Active"]);
  });

  it("shows the record-limit hint when Service Fees date range is All time", async () => {
    const user = userEvent.setup();
    render(
      <AdminReportsWorkspaceClient initialServiceFees={serviceFeesFixture} />,
    );

    await user.selectOptions(
      screen.getByRole("combobox", {name: "Date range"}),
      "all_time",
    );

    expect(
      screen.getByText(/reads at most 5,000 source records/i),
    ).toBeVisible();

    expect(
      buildPrintableReportSpec(serviceFeesFixture).summary.map((item) => [
        item.label,
        item.value,
      ]),
    ).toEqual([
      ["Fee payments", "2"],
      ["FEASTA fees earned", "₱150.00"],
      ["Refunded fees", "₱20.00"],
      ["Net FEASTA fees", "₱130.00"],
    ]);
    expect(
      buildPrintableReportSpec(serviceFeesFixture).columns.map(
        (column) => column.header,
      ),
    ).toEqual([
      "Date",
      "Payment",
      "Booking",
      "Customer",
      "Provider",
      "Type",
      "Customer paid",
      "FEASTA fee",
      "Fee refunded",
      "Net fee",
      "Status",
    ]);
    expect(buildPrintableReportSpec(serviceFeesFixture).rows[0]?.paymentReference)
      .toBe("pay_1");
  });

  it("exports PDF and prints report values only (without calling window.print on the web page)", async () => {
    const user = userEvent.setup();
    const windowPrintSpy = vi
      .spyOn(window, "print")
      .mockImplementation(() => undefined);

    render(
      <AdminReportsWorkspaceClient initialServiceFees={serviceFeesFixture} />,
    );

    await user.click(screen.getByRole("button", {name: /Export PDF/i}));
    await waitFor(() => {
      expect(mocks.downloadPdf).toHaveBeenCalledWith(
        expect.objectContaining({
          module: "service_fees",
          title: "FEASTA Service Fees Report",
        }),
      );
    });

    await user.click(screen.getByRole("button", {name: /Print/i}));
    expect(mocks.printReport).toHaveBeenCalledWith(
      expect.objectContaining({
        module: "service_fees",
        title: "FEASTA Service Fees Report",
      }),
    );
    expect(windowPrintSpy).not.toHaveBeenCalled();
    windowPrintSpy.mockRestore();
  });

  it("opens directly on the requested initialTab payload without an extra fetch", () => {
    expect(parseAdminReportModuleTab("bookings")).toBe("bookings");
    expect(parseAdminReportModuleTab(["providers", "users"])).toBe("providers");
    expect(parseAdminReportModuleTab("invalid")).toBe("service_fees");
    expect(parseAdminReportModuleTab(undefined)).toBe("service_fees");

    render(
      <AdminReportsWorkspaceClient
        initialTab="bookings"
        initialPayload={bookingsFixture}
      />,
    );

    expect(
      screen.getByRole("tab", {name: /Bookings & Cancellations/i}),
    ).toHaveAttribute("aria-selected", "true");
    const summary = screen.getByLabelText("Bookings & Cancellations summary");
    expect(within(summary).getByText("Total bookings")).toBeVisible();
    expect(within(summary).getByText("4")).toBeVisible();
    expect(within(summary).getByText("Active")).toBeVisible();
    expect(within(summary).getByText("Completed")).toBeVisible();
    expect(within(summary).getByText("Cancelled")).toBeVisible();
    expect(within(summary).getByText("Expired")).toBeVisible();
    expect(within(summary).getByText("Rejected")).toBeVisible();
    expect(
      within(summary).queryByText("Cancellation rate"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("combobox", {name: "Date range"}),
    ).toHaveValue("last_30_days");
    expect(
      buildPrintableReportSpec(bookingsFixture).summary.map((item) => [
        item.label,
        item.value,
      ]),
    ).toEqual([
      ["Total bookings", "4"],
      ["Active", "1"],
      ["Completed", "1"],
      ["Cancelled", "1"],
      ["Expired", "1"],
      ["Rejected", "0"],
    ]);
    expect(
      screen.getByRole("table", {
        name: "Bookings and cancellations report records",
      }),
    ).toBeVisible();
    expect(mocks.loadModule).not.toHaveBeenCalled();
  });

  it("provides consistent View details drawers across all 5 report sub-modules and supports retry on load failure", async () => {
    const user = userEvent.setup();
    render(
      <AdminReportsWorkspaceClient initialServiceFees={serviceFeesFixture} />,
    );

    // 1. FEASTA Service Fees -> PaymentDetailsDrawer (error + retry + loaded)
    mocks.loadPaymentDetails.mockRejectedValueOnce(new Error("Temporary outage"));
    const feesTable = screen.getByRole("table", {
      name: "FEASTA service fees report records",
    });
    await user.click(
      within(feesTable).getByRole("button", {name: "View pay_1"}),
    );
    const paymentDialog = await screen.findByRole("dialog", {
      name: "Payment details",
    });
    expect(
      await within(paymentDialog).findByText("Temporary outage"),
    ).toBeVisible();
    await user.click(
      within(paymentDialog).getByRole("button", {name: "Try again"}),
    );
    await waitFor(() => {
      expect(mocks.loadPaymentDetails).toHaveBeenCalledTimes(2);
      expect(
        within(paymentDialog).getByRole("link", {name: /Open booking/i}),
      ).toHaveAttribute("href", "/admin/bookings?search=BK-1001");
    });
    await user.click(
      within(paymentDialog).getByRole("button", {name: /^Close$/}),
    );

    // 2. Fee Withdrawals -> ReportRecordDetailsDrawer
    await user.click(screen.getByRole("tab", {name: /Fee Withdrawals/i}));
    const withdrawalsTable = await screen.findByRole("table", {
      name: "FEASTA fee withdrawals report records",
    });
    await user.click(
      within(withdrawalsTable).getByRole("button", {
        name: "View company_comm…n_wd_1",
      }),
    );
    const withdrawalDialog = await screen.findByRole("dialog", {
      name: "Fee withdrawal details",
    });
    expect(within(withdrawalDialog).getByText("₱432.20")).toBeVisible();
    expect(
      within(withdrawalDialog).getByRole("link", {name: /Open in Payments/i}),
    ).toHaveAttribute("href", "/admin/payments");
    await user.click(
      within(withdrawalDialog).getByRole("button", {name: /^Close$/}),
    );

    // 3. Bookings & Cancellations -> BookingDetailsDrawer (error + retry + loaded)
    await user.click(
      screen.getByRole("tab", {name: /Bookings & Cancellations/i}),
    );
    const bookingsTable = await screen.findByRole("table", {
      name: "Bookings and cancellations report records",
    });
    mocks.loadBookingDetails.mockRejectedValueOnce(new Error("Booking timeout"));
    await user.click(
      within(bookingsTable).getByRole("button", {
        name: "View BK-1001",
      }),
    );
    const bookingDialog = await screen.findByRole("dialog", {
      name: "Booking BK-1001",
    });
    expect(
      await within(bookingDialog).findByText("Booking timeout"),
    ).toBeVisible();
    await user.click(
      within(bookingDialog).getByRole("button", {name: "Try again"}),
    );
    await waitFor(() => {
      expect(mocks.loadBookingDetails).toHaveBeenCalledTimes(2);
      expect(within(bookingDialog).getByText("Ormoc Pavilion")).toBeVisible();
    });
    expect(
      within(bookingDialog).getByRole("link", {name: /Open in Bookings/i}),
    ).toHaveAttribute("href", "/admin/bookings?search=BK-1001");
    await user.click(
      within(bookingDialog).getByRole("button", {name: /^Close$/}),
    );

    // 4. Provider Performance -> ReportRecordDetailsDrawer
    await user.click(screen.getByRole("tab", {name: /Provider Performance/i}));
    const providersTable = await screen.findByRole("table", {
      name: "Provider performance and ratings report records",
    });
    await user.click(
      within(providersTable).getByRole("button", {
        name: "View Emerald Catering",
      }),
    );
    const providerDialog = await screen.findByRole("dialog", {
      name: "Provider performance details",
    });
    expect(within(providerDialog).getByText("91.7%")).toBeVisible();
    expect(
      within(providerDialog).getByRole("link", {name: /Open in Providers/i}),
    ).toHaveAttribute("href", "/admin/providers?q=Emerald%20Catering");
    await user.click(
      within(providerDialog).getByRole("button", {name: /^Close$/}),
    );

    // 5. Users Directory -> ReportRecordDetailsDrawer
    await user.click(screen.getByRole("tab", {name: /Users Directory/i}));
    const usersTable = await screen.findByRole("table", {
      name: "Users directory report records",
    });
    await user.click(
      within(usersTable).getByRole("button", {
        name: "View Sophia Ranalan",
      }),
    );
    const userDialog = await screen.findByRole("dialog", {
      name: "User details",
    });
    expect(within(userDialog).getByText("sophia@example.test")).toBeVisible();
    expect(within(userDialog).getByText("09171234567")).toBeVisible();
    expect(
      within(userDialog).getByRole("link", {name: /Open in Users/i}),
    ).toHaveAttribute("href", "/admin/users");
    await user.click(
      within(userDialog).getByRole("button", {name: /^Close$/}),
    );
  });

  it("loads Provider Subscriptions report tab with dynamic status filter, View details drawer, and deep-link tab parsing", async () => {
    const user = userEvent.setup();
    expect(parseAdminReportModuleTab("subscriptions")).toBe("subscriptions");

    render(
      <AdminReportsWorkspaceClient
        initialTab="subscriptions"
        initialPayload={subscriptionsFixture}
      />,
    );

    const summary = screen.getByLabelText("Provider Subscriptions summary");
    expect(within(summary).getByText("Subscription payments")).toBeVisible();
    expect(within(summary).getByText("Active Premium now")).toBeVisible();
    expect(within(summary).getByText("Subscription revenue")).toBeVisible();
    expect(within(summary).getByText("Available now")).toBeVisible();
    expect(within(summary).queryByText("Available to withdraw")).not.toBeInTheDocument();
    expect(
      screen.getByRole("combobox", {name: "Date range"}),
    ).toHaveValue("last_30_days");
    expect(
      screen.queryByText(/reads at most 5,000 source records/i),
    ).not.toBeInTheDocument();

    const statusSelect = screen.getByRole("combobox", {
      name: "Subscription payment status",
    });
    expect(
      within(statusSelect)
        .getAllByRole("option")
        .map((opt) => opt.textContent?.trim()),
    ).toEqual(["All statuses", "Paid"]);

    const table = screen.getByRole("table", {
      name: "Provider subscriptions report records",
    });
    expect(within(table).getByText("Emerald Catering")).toBeVisible();
    expect(within(table).getByText("psub_001")).toBeVisible();

    await user.click(
      within(table).getByRole("button", {name: "View psub_001"}),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Subscription payment details",
    });
    expect(within(dialog).getByText("Credited to wallet")).toBeVisible();
    expect(within(dialog).getByText("Available now")).toBeVisible();
    expect(
      within(dialog).getByRole("link", {name: /Open in Subscriptions/i}),
    ).toHaveAttribute("href", "/admin/payments?tab=subscriptions");
  });
});

describe("admin report PDF and clean print output", () => {
  it("generates a valid multi-page PDF document with WinAnsi-safe peso formatting", async () => {
    expect(sanitizePdfText("₱1,500.00 — Test · ‘Quote’")).toBe(
      "PHP 1,500.00 - Test | 'Quote'",
    );

    const manyRowsPayload: ServiceFeesReportPayload = {
      ...serviceFeesFixture,
      rows: Array.from({length: 35}, (_, index) => ({
        ...serviceFeesFixture.rows[0],
        id: `pay_${index + 1}`,
        bookingCode: `BK-${2000 + index}`,
      })),
    };

    const spec = buildPrintableReportSpec(manyRowsPayload);
    const result = await createSubModuleReportPdf(spec);

    expect(result.fileName).toBe("feasta-service-fees-report-2026-11-27.pdf");
    expect(result.blob.type).toBe("application/pdf");
    expect(result.bytes.byteLength).toBeGreaterThan(1_000);
    // Verify standard PDF signature "%PDF-"
    const header = String.fromCharCode(...result.bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
  });

  it("builds a clean standalone tabular HTML document for Print with escaped values and no web app chrome", () => {
    const xssPayload: UsersDirectoryReportPayload = {
      ...usersFixture,
      rows: [
        {
          ...usersFixture.rows[0],
          fullName: `<script>alert("xss")</script> & Co.`,
        },
      ],
    };

    const spec = buildPrintableReportSpec(xssPayload);
    const html = buildPrintableReportHtml(spec);

    expect(html).toContain('data-feasta-logo="true"');
    expect(html).toContain("Users Directory Report");
    expect(html).toContain("<table>");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; Co.");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("Export PDF");
    expect(html).not.toContain("Collapse sidebar");
  });
});
