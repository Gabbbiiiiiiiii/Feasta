import {render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {PaymentIssueBadges} from "@/components/admin/payments/payment-issue-badges";
import {PaymentMobileCard} from "@/components/admin/payments/payment-mobile-card";
import {PaymentMonitoringClient} from "@/components/admin/payments/payment-monitoring-client";
import {ProviderPayoutBoard} from "@/components/admin/payments/provider-payout-board";
import type {
  AdminFinanceAttentionItem,
  AdminFinanceAttentionQueue,
  AdminPayment,
  AdminPaymentPage,
  AdminProviderPayoutBoard,
} from "@/lib/admin/payments/admin-payment-types";

const mocks = vi.hoisted(() => ({
  loadPayments: vi.fn(),
  loadDetails: vi.fn(),
  loadAttention: vi.fn(),
  loadBoard: vi.fn(),
  loadSubscriptionsBoard: vi.fn(),
  repairSetup: vi.fn(),
  retryDisbursement: vi.fn(),
  releaseMock: vi.fn(),
}));

vi.mock("@/app/admin/payments/actions", () => ({
  loadAdminPaymentsAction: mocks.loadPayments,
  loadAdminPaymentDetailsAction: mocks.loadDetails,
  loadAdminFinanceAttentionQueueAction: mocks.loadAttention,
  loadAdminProviderPayoutBoardAction: mocks.loadBoard,
  loadAdminSubscriptionsBoardAction: mocks.loadSubscriptionsBoard,
}));

vi.mock("@/lib/admin/payments/admin-payment-client", () => ({
  repairAmbiguousProviderPayoutSetup: mocks.repairSetup,
  retryFailedProviderDisbursement: mocks.retryDisbursement,
  releaseMockProviderDisbursement: mocks.releaseMock,
}));

const samplePayment: AdminPayment = {
  id: "payment_b38b84603355ec4e87de373fbe7ef0a4",
  paymentId: "payment_b38b84603355ec4e87de373fbe7ef0a4",
  bookingId: "main-event-1",
  mainEventId: "main-event-1",
  bookingCode: "BK-20261119",
  providerRequestId: "provider-request-1",
  customerId: "customer-1",
  customerName: "Sophia Cruz",
  customerEmail: "sophia@example.test",
  providerId: "provider-1",
  providerName: "Emerald Catering",
  amountInCentavos: 2000000,
  formattedAmount: "₱20,000.00",
  commissionAmountInCentavos: 200000,
  formattedCommissionAmount: "₱2,000.00",
  currency: "PHP",
  paymentType: "provider_down_payment",
  paymentChoice: "minimum",
  gateway: "paymongo",
  status: "partially_refunded",
  gatewayResourceId: "pay_123",
  gatewayCheckoutId: "cs_123",
  createdAt: "2026-10-01T04:11:00Z",
  updatedAt: "2026-10-01T04:13:00Z",
  paidAt: "2026-10-01T04:13:00Z",
  failedAt: null,
  expiredAt: null,
  refundedAt: "2026-10-02T04:13:00Z",
  refundedAmountFormatted: "₱5,000.00",
  lastWebhookEventId: "evt_123",
  issues: [],
  refundEligibility: {eligible: false, reason: "already_refunded"},
};

const basePage: AdminPaymentPage = {
  payments: [samplePayment],
  hasMore: false,
  nextCursor: null,
  statistics: {
    confirmedVolumeInCentavos: 1500000,
    pendingProcessingCount: 2,
    failedPaymentCount: 1,
    failedExpiredCount: 1,
    failedPayoutCount: 0,
    reconciliationRequiredCount: 0,
    refundedAmountInCentavos: 500000,
    confirmedVolumeFormatted: "₱15,000.00",
    refundedAmountFormatted: "₱5,000.00",
  },
};

const emptyQueue: AdminFinanceAttentionQueue = {items: []};

const populatedBoard: AdminProviderPayoutBoard = {
  companyFloat: {
    availableBalanceInCentavos: 0,
    outstandingAdvanceInCentavos: 0,
    formattedAvailableBalance: "₱0.00",
    formattedOutstandingAdvance: "₱0.00",
    currency: "PHP",
    mode: "mock",
  },
  companyCommission: {
    availableBalanceInCentavos: 0,
    transferredToFloatInCentavos: 0,
    withdrawnInCentavos: 0,
    formattedAvailableBalance: "₱0.00",
    formattedTransferredToFloat: "₱0.00",
    formattedWithdrawn: "₱0.00",
    currency: "PHP",
    mode: "mock",
  },
  commissionWithdrawals: [],
  advanceRequests: [],
  rejectedAdvanceRequests: [],
  advanceHistory: [],
  readyToPay: [
    {
      providerDisbursementId: "disb_ready_1",
      providerId: "provider_1",
      providerName: "Emerald Catering",
      providerRequestId: "req_1",
      mainEventId: "evt_1",
      amountInCentavos: 90000,
      formattedAmount: "₱900.00",
      transportReady: false,
      dispatchBlockReason: "platform_disbursements_disabled",
      eligibleAt: "2026-11-19T02:00:00.000Z",
      readyAt: "2026-11-19T02:00:00.000Z",
      trigger: "completed_booking",
    },
  ],
  history: [],
};

describe("/admin/payments redesign contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadPayments.mockResolvedValue(basePage);
    mocks.loadAttention.mockResolvedValue(emptyQueue);
    mocks.loadSubscriptionsBoard.mockImplementation(
      () => new Promise(() => {}),
    );
    mocks.repairSetup.mockResolvedValue({
      providerId: "provider_12345678",
      setupStatus: "action_required",
      inviteCreationState: "rejected",
      payoutReady: false,
    });
  });

  it("provides direct wayfinding to /admin/reports and shows the uncredited subscription queue card", async () => {
    const user = userEvent.setup();

    render(
      <PaymentMonitoringClient
        initialPage={basePage}
        initialAttention={emptyQueue}
        initialPayoutBoard={populatedBoard}
      />,
    );

    const reportsLink = screen.getByRole("link", {
      name: /View revenue reports/i,
    });
    expect(reportsLink).toHaveAttribute("href", "/admin/reports");

    const statistics = screen.getByRole("region", {name: "Payment statistics"});
    expect(within(statistics).getByRole("button", {name: "Uncredited subscription payments"}))
      .toHaveTextContent("0");
    expect(within(statistics).queryByText("Financial reconciliation cases")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("Failed provider payouts")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("FEASTA fees available")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("Pending payments")).not.toBeInTheDocument();

    await user.click(
      within(statistics).getByRole("button", {name: "Uncredited subscription payments"}),
    );
    expect(
      screen.getByRole("tab", {name: /Provider subscriptions/i}),
    ).toHaveAttribute("aria-selected", "true");
  });

  it("keeps fee wallet amounts on the FEASTA service fees tab instead of the KPI row", async () => {
    const user = userEvent.setup();

    render(
      <PaymentMonitoringClient
        initialPage={basePage}
        initialAttention={emptyQueue}
        initialPayoutBoard={{
          ...populatedBoard,
          companyCommission: {
            ...populatedBoard.companyCommission,
            availableBalanceInCentavos: 43220,
            withdrawnInCentavos: 120000,
            formattedAvailableBalance: "₱432.20",
            formattedWithdrawn: "₱1,200.00",
          },
        }}
      />,
    );

    const statistics = screen.getByRole("region", {name: "Payment statistics"});
    expect(within(statistics).queryByText("₱432.20")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("₱1,200.00")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("Financial reconciliation cases")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", {name: /FEASTA service fees/i}));

    const feesPanel = screen.getByRole("tabpanel", {
      name: /FEASTA service fees/i,
    });
    // Cumulative service fees earned = available (432.20) + withdrawn (1,200.00) = ₱1,632.20, masked by default
    expect(within(feesPanel).queryByText("₱1,632.20")).not.toBeInTheDocument();
    expect(within(feesPanel).getByText("₱••••••")).toBeVisible();
    expect(
      within(feesPanel).queryByRole("button", {name: /Withdraw service fee/i}),
    ).not.toBeInTheDocument();

    const showAmounts = screen.getByRole("button", {name: "Show amounts"});
    await user.click(showAmounts);
    expect(within(feesPanel).getByText("₱1,632.20")).toBeVisible();
    expect(screen.getByRole("button", {name: "Hide amounts"})).toBeVisible();
  });

  it("omits static explainer and legacy payout issues while supporting keyboard-accessible workspace tabs", async () => {
    const user = userEvent.setup();

    render(
      <PaymentMonitoringClient
        initialPage={basePage}
        initialAttention={emptyQueue}
        initialPayoutBoard={populatedBoard}
      />,
    );

    expect(
      screen.queryByText("How direct payments, service fees, and refunds work"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Showing \d+ payment/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {name: "Provider payout issues"}),
    ).not.toBeInTheDocument();

    const tablist = screen.getByRole("tablist", {
      name: "Payments workspace views",
    });
    const paymentsTab = within(tablist).getByRole("tab", {
      name: /Customer payments/i,
    });
    const payoutsTab = within(tablist).getByRole("tab", {
      name: /FEASTA service fees/i,
    });

    expect(paymentsTab).toHaveAttribute("aria-selected", "true");
    expect(payoutsTab).toHaveAttribute("aria-selected", "false");
    expect(within(payoutsTab).queryByText("1 ready")).not.toBeInTheDocument();

    paymentsTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(payoutsTab).toHaveFocus();
    expect(payoutsTab).toHaveAttribute("aria-selected", "true");
    expect(
      screen.getByRole("heading", {name: "FEASTA service fees"}),
    ).toBeVisible();
    expect(
      screen.queryByText(/Direct-to-provider split active/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {name: "Provider payout issues"}),
    ).not.toBeInTheDocument();

    await user.keyboard("{ArrowLeft}");
    expect(paymentsTab).toHaveFocus();
    expect(paymentsTab).toHaveAttribute("aria-selected", "true");
  });

  it("shows only database-present payment statuses when availableStatuses is provided", () => {
    render(
      <PaymentMonitoringClient
        initialPage={{
          ...basePage,
          statistics: {
            ...basePage.statistics,
            availableStatuses: ["paid", "partially_refunded"],
          },
        }}
        initialAttention={emptyQueue}
        initialPayoutBoard={populatedBoard}
      />,
    );

    const paymentStatus = screen.getByRole("combobox", {name: "Payment status"});
    expect(
      within(paymentStatus)
        .getAllByRole("option")
        .map((option) => option.textContent?.trim()),
    ).toEqual(["All statuses", "Paid", "Partially refunded"]);
  });

  it("formats active filter labels without exposing raw snake_case enum values", async () => {
    const user = userEvent.setup();

    render(
      <PaymentMonitoringClient
        initialPage={basePage}
        initialAttention={emptyQueue}
        initialPayoutBoard={populatedBoard}
      />,
    );

    await user.selectOptions(
      screen.getByRole("combobox", {name: "Payment status"}),
      "partially_refunded",
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Active filters: Status: Partially refunded/i),
      ).toBeVisible();
    });
    expect(screen.queryByText(/partially_refunded/)).not.toBeInTheDocument();
  });

  it("hides the legacy Provider payout issues panel even when legacy attention items exist", () => {
    const ambiguousItem: AdminFinanceAttentionItem = {
      id: "ambiguous_payout_setup:provider_12345678",
      kind: "ambiguous_payout_setup",
      recordState: "valid",
      paymentId: null,
      providerId: "provider_12345678",
      settlementId: null,
      payoutAttemptId: null,
      status: "ambiguous",
      amountInCentavos: null,
      formattedAmount: null,
      reason: "Provider payout setup has an ambiguous external account-creation result.",
      updatedAt: "2026-11-19T02:00:00.000Z",
      expectedUpdatedAtMillis: 1795053600000,
      payment: null,
    };

    render(
      <PaymentMonitoringClient
        initialPage={basePage}
        initialAttention={{items: [ambiguousItem]}}
        initialPayoutBoard={populatedBoard}
      />,
    );

    expect(
      screen.queryByRole("heading", {name: "Provider payout issues"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Repair payout setup"}),
    ).not.toBeInTheDocument();
  });

  it("hides legacy escrow payouts and company float in ProviderPayoutBoard", () => {
    render(
      <ProviderPayoutBoard
        board={populatedBoard}
        loading={false}
        onRefresh={vi.fn()}
        onReleased={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", {name: "FEASTA service fee revenue"}),
    ).toBeVisible();
    expect(
      screen.queryByText(/Legacy escrow payouts & company float/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Add to company float"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/platform_disbursements_disabled/),
    ).not.toBeInTheDocument();
  });

  it("surfaces FEASTA fee and refunded amounts on mobile payment cards without redundant gateway rows", () => {
    const {rerender} = render(
      <PaymentMobileCard
        payment={samplePayment}
        onViewDetails={vi.fn()}
      />,
    );

    // Hidden by default
    expect(screen.getByText("FEASTA fee ₱••••••")).toBeVisible();
    expect(screen.getByText("Refunded ₱••••••")).toBeVisible();
    expect(screen.queryByText("FEASTA fee ₱2,000.00")).not.toBeInTheDocument();

    rerender(
      <PaymentMobileCard
        payment={samplePayment}
        amountsVisible
        onViewDetails={vi.fn()}
      />,
    );

    expect(screen.getByText("FEASTA fee ₱2,000.00")).toBeVisible();
    expect(screen.queryByText(/Commission ₱/i)).not.toBeInTheDocument();
    expect(screen.getByText("Refunded ₱5,000.00")).toBeVisible();
    expect(screen.queryByText("Processed by")).not.toBeInTheDocument();
  });

  it("renders compact single-line rounded issue badges instead of tall wrapping pills", () => {
    render(
      <PaymentIssueBadges
        issues={["stale_processing", "missing_booking"]}
        compact
      />,
    );

    const badgeText = screen.getByText("Processing delayed");
    const badge = badgeText.closest("span")?.parentElement;
    expect(badge?.className).toContain("rounded-md");
    expect(badge?.className).toContain("whitespace-nowrap");
    expect(badge?.className).not.toContain("rounded-pill");
    expect(screen.getByText("+1 more")).toBeVisible();
  });
});
