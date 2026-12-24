import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {describe, expect, it, vi} from "vitest";

import {ProviderPayoutBoard} from "@/components/admin/payments/provider-payout-board";
import type {AdminProviderPayoutBoard} from "@/lib/admin/payments/admin-payment-types";

vi.mock("@/lib/admin/payments/admin-payment-client", () => ({
  requestMockCompanyCommissionWithdrawal: vi.fn(),
}));

const board: AdminProviderPayoutBoard = {
  companyFloat: {
    availableBalanceInCentavos: 250000,
    outstandingAdvanceInCentavos: 0,
    formattedAvailableBalance: "₱2,500.00",
    formattedOutstandingAdvance: "₱0.00",
    currency: "PHP",
    mode: "mock",
  },
  companyCommission: {
    availableBalanceInCentavos: 150000,
    transferredToFloatInCentavos: 50000,
    withdrawnInCentavos: 25000,
    formattedAvailableBalance: "₱1,500.00",
    formattedTransferredToFloat: "₱500.00",
    formattedWithdrawn: "₱250.00",
    currency: "PHP",
    mode: "mock",
  },
  commissionWithdrawals: [],
  advanceRequests: [
    {
      advanceRequestId: "adv_req_1",
      providerRequestId: "provider_request_1",
      providerId: "provider_1",
      providerName: "Bagong Provider",
      mainEventId: "main_event_1",
      requestedAt: "2026-11-19T02:00:00.000Z",
      providerNote: null,
      grossAmountInCentavos: 100000,
      formattedGrossAmount: "₱1,000.00",
      commissionAmountInCentavos: 2000,
      formattedCommissionAmount: "₱20.00",
      providerNetAmountInCentavos: 98000,
      formattedProviderNetAmount: "₱980.00",
    },
  ],
  rejectedAdvanceRequests: [],
  advanceHistory: [],
  readyToPay: [
    {
      providerDisbursementId: "disbursement_ready_1",
      providerId: "provider_1",
      providerName: "Bagong Provider",
      providerRequestId: "provider_request_1",
      mainEventId: "main_event_1",
      amountInCentavos: 90000,
      formattedAmount: "₱900.00",
      transportReady: false,
      dispatchBlockReason: "platform_disbursements_disabled",
      eligibleAt: "2026-11-19T02:00:00.000Z",
      readyAt: "2026-11-19T02:00:00.000Z",
      trigger: "completed_booking",
    },
  ],
  history: [
    {
      providerDisbursementId: "disbursement_paid_1",
      withdrawalId: "mock_wd_admin_1",
      providerId: "provider_1",
      providerName: "Bagong Provider",
      amountInCentavos: 50000,
      formattedAmount: "₱500.00",
      completedAt: "2026-11-18T02:00:00.000Z",
      mode: "mock",
    },
  ],
};

describe("admin provider payout board", () => {
  it("shows FEASTA service fee revenue hidden by default with a Show amounts toggle, removes withdraw controls, and hides legacy escrow controls", async () => {
    const user = userEvent.setup();
    render(
      <ProviderPayoutBoard
        board={board}
        loading={false}
        onRefresh={vi.fn()}
        onReleased={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("heading", {name: "FEASTA service fees"}),
    ).toBeVisible();
    expect(
      screen.queryByText(/Direct-to-provider split active/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", {name: "FEASTA service fee revenue"}),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", {name: /Withdraw service fee/i}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {name: "Service fee withdrawal history"}),
    ).not.toBeInTheDocument();

    // Cumulative net service fees earned = available (1,500) + withdrawn (250) + float transfer (500) = ₱2,250.00, hidden by default
    expect(screen.queryByText("₱2,250.00")).not.toBeInTheDocument();
    expect(screen.getByText("₱••••••")).toBeVisible();

    const showToggle = screen.getByRole("button", {name: "Show amounts"});
    expect(showToggle).toHaveAttribute("aria-pressed", "false");
    await user.click(showToggle);

    expect(screen.getByText("₱2,250.00")).toBeVisible();
    expect(screen.getByRole("button", {name: "Hide amounts"})).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    expect(
      screen.queryByRole("button", {name: "Add to company float"}),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Moved to float/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Legacy escrow payouts & company float/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {name: "Company float"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {name: "Ready to pay"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Release mock payout"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Approve advance"}),
    ).not.toBeInTheDocument();
  });

  it("omits withdrawal history even when legacy commissionWithdrawals records exist in Firestore", () => {
    render(
      <ProviderPayoutBoard
        board={{
          ...board,
          commissionWithdrawals: [
            {
              withdrawalId: "company_commission_wd_test_1",
              amountInCentavos: 25000,
              formattedAmount: "₱250.00",
              destinationType: "gcash",
              accountName: "FEASTA Admin",
              destinationSummary: "09******21",
              completedAt: "2026-11-20T02:00:00.000Z",
              status: "succeeded",
              mode: "mock",
            },
          ],
        }}
        loading={false}
        onRefresh={vi.fn()}
        onReleased={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("heading", {name: "Service fee withdrawal history"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("company_commission_wd_test_1"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", {name: /Service fee reports/i}),
    ).toHaveAttribute("href", "/admin/reports?tab=service_fees");
  });

  it("respects controlled amountsVisible prop without rendering a duplicate toggle", () => {
    const {rerender} = render(
      <ProviderPayoutBoard
        board={board}
        loading={false}
        amountsVisible={false}
        onRefresh={vi.fn()}
        onReleased={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole("button", {name: /Show amounts|Hide amounts/i}),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("₱2,250.00")).not.toBeInTheDocument();
    expect(screen.getByText("₱••••••")).toBeVisible();

    rerender(
      <ProviderPayoutBoard
        board={board}
        loading={false}
        amountsVisible
        onRefresh={vi.fn()}
        onReleased={vi.fn()}
      />,
    );
    expect(screen.getByText("₱2,250.00")).toBeVisible();
  });
});
