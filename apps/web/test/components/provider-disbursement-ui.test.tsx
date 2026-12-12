import {render, screen} from "@testing-library/react";
import {expect, it, vi} from "vitest";

vi.mock("@/app/provider/payments/actions", () => ({
  loadProviderFinanceOverviewAction: vi.fn(),
}));
vi.mock("@/lib/provider/payments/provider-payout-client", () => ({
  refreshProviderPayoutSetup: vi.fn(),
  startProviderPayoutSetup: vi.fn(),
  requestMockProviderWithdrawal: vi.fn(),
}));

import {ProviderFinancePanel} from "@/app/provider/payments/provider-finance-panel";
import type {ProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-types";

function finance(trigger = "completed_booking"): ProviderFinanceOverview {
  return {
    payoutAccount: {
      setupStatus: "not_started",
      linkedAccountType: null,
      invitationStatus: null,
      activationStatus: null,
      payoutReady: false,
      relationshipStatus: null,
      settlementTransportMode: "disabled",
      settlementTransportReady: false,
      paymongoAccountId: null,
      childAccountPresent: false,
      activationProfileComplete: false,
      identityVerificationStatus: null,
      gatewayLastStatusCode: null,
      updatedAt: null,
    },
    earnings: [],
    earningSummary: {
      pendingAmountInCentavos: 0,
      availableAmountInCentavos: 0,
      paidAmountInCentavos: 900_000,
      reversedAmountInCentavos: 0,
    },
    settlements: [],
    settlementSummary: {
      awaitingAvailabilityAmountInCentavos: 0,
      readyAmountInCentavos: 0,
      reservedAmountInCentavos: 0,
      paidOutAmountInCentavos: 900_000,
      reconciliationRequiredCount: 0,
    },
    mockWithdrawals: [],
    disbursements: [
      {
        id: "hidden-gateway-id",
        status: "ready",
        amountInCentavos: 900_000,
        eligibleAt: "2026-10-14T02:00:00Z",
        trigger,
      },
    ],
  };
}

it("hides legacy escrow payout updates and internal gateway identifiers on the direct-split provider panel", () => {
  render(<ProviderFinancePanel initialFinance={finance()} />);

  expect(screen.getByLabelText("Total Net Earnings")).toBeVisible();
  expect(screen.getByLabelText("Direct Payouts Settled")).toBeVisible();
  expect(screen.queryByLabelText("Pending release")).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", {name: "Direct payout account"}),
  ).toBeVisible();
  expect(
    screen.queryByRole("heading", {name: /Legacy escrow payout updates/i}),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("hidden-gateway-id")).not.toBeInTheDocument();
  expect(
    screen.queryByText(/third banking day after completion/i),
  ).not.toBeInTheDocument();
});

it("keeps finalized compensation legacy disbursements hidden from the provider finance view", () => {
  render(
    <ProviderFinancePanel
      initialFinance={finance("payment_default_compensation")}
    />,
  );

  expect(
    screen.queryByText(/first banking day after refund finalization/i),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("heading", {name: /Legacy escrow payout updates/i}),
  ).not.toBeInTheDocument();
});
