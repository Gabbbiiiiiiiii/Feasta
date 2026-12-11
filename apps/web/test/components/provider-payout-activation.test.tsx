import {fireEvent, render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {describe, expect, it, vi} from "vitest";

import type {ProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-types";

vi.mock("@/app/provider/payments/actions", () => ({
  loadProviderFinanceOverviewAction: vi.fn(),
}));

vi.mock("@/lib/provider/payments/provider-payout-client", () => ({
  startProviderPayoutSetup: vi.fn(),
  refreshProviderPayoutSetup: vi.fn(),
  saveProviderPayoutActivationProfile: vi.fn(),
  requestMockProviderWithdrawal: vi.fn(),
}));

import {loadProviderFinanceOverviewAction} from "@/app/provider/payments/actions";
import {payoutSetupGuidance} from "@/lib/provider/payments/provider-payout-status";
import {ProviderFinancePanel} from "@/app/provider/payments/provider-finance-panel";
import {
  refreshProviderPayoutSetup,
  startProviderPayoutSetup,
} from "@/lib/provider/payments/provider-payout-client";

const finance: ProviderFinanceOverview = {
  payoutAccount: {
    setupStatus: "onboarding",
    linkedAccountType: "merchant",
    invitationStatus: "rejected",
    activationStatus: "pending",
    payoutReady: false,
    relationshipStatus: null,
    settlementTransportMode: "disabled",
    settlementTransportReady: false,
    paymongoAccountId: null,
    childAccountPresent: true,
    activationProfileComplete: false,
    identityVerificationStatus: "pending",
    gatewayLastStatusCode: null,
    updatedAt: null,
  },
  earnings: [],
  earningSummary: {
    pendingAmountInCentavos: 0,
    availableAmountInCentavos: 0,
    paidAmountInCentavos: 0,
    reversedAmountInCentavos: 0,
  },
  settlements: [],
  settlementSummary: {
    awaitingAvailabilityAmountInCentavos: 0,
    readyAmountInCentavos: 0,
    reservedAmountInCentavos: 0,
    paidOutAmountInCentavos: 0,
    reconciliationRequiredCount: 0,
  },
  mockWithdrawals: [],
};

describe("provider payout activation form", () => {
  it("requires a choice and does not preselect legal or KYC values", () => {
    render(<ProviderFinancePanel initialFinance={finance} />);

    expect(screen.getByRole("heading", {name: "Activation details"})).toBeVisible();
    expect(screen.getByLabelText("Legal business type")).toHaveValue("");
    expect(screen.getByLabelText("Nature of work")).toHaveValue("");
    expect(screen.getByLabelText("Source of funds")).toHaveValue("");
    expect(screen.getByLabelText("Merchant category")).toHaveValue("");
    expect(screen.queryByText("org_")).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Refresh status"})).toBeEnabled();
  });

  it("shows a failed payout setup call without pretending it succeeded", async () => {
    const user = userEvent.setup();
    vi.mocked(startProviderPayoutSetup).mockRejectedValueOnce(
      new Error(
        "PayMongo could not start payout setup. Please try again. If the problem continues, the payout integration configuration needs to be checked.",
      ),
    );

    render(
      <ProviderFinancePanel
        initialFinance={{
          ...finance,
          payoutAccount: {
            ...finance.payoutAccount,
            setupStatus: "unavailable",
            childAccountPresent: false,
            gatewayLastStatusCode: 404,
            payoutReady: false,
          },
        }}
      />,
    );

    const setupWarning = screen.getByText(/PayMongo could not start payout setup/u);
    expect(setupWarning).toHaveAttribute("role", "status");
    expect(setupWarning).toHaveTextContent(
      "PayMongo could not start payout setup",
    );
    expect(setupWarning).not.toHaveTextContent("PAYMONGO_SECRET_KEY");
    expect(setupWarning).not.toHaveTextContent("cannot call");
    expect(screen.getByText("Payout setup required")).toBeVisible();

    await user.click(screen.getByRole("button", {name: "Set up payouts"}));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "PayMongo could not start payout setup",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent("PAYMONGO_SECRET_KEY");
    expect(screen.getByText("Payout setup required")).toBeVisible();
    expect(screen.queryByText("Settlement transport verified")).not.toBeInTheDocument();
  });

  it("adds the HTTP 404 detail only in development", () => {
    const account = {
      payoutReady: false,
      childAccountPresent: false,
      gatewayLastStatusCode: 404,
    };

    vi.stubEnv("NODE_ENV", "development");
    expect(payoutSetupGuidance(account)).toContain(
      "PayMongo setup request returned HTTP 404.",
    );
    expect(payoutSetupGuidance(account)).not.toContain("PAYMONGO_SECRET_KEY");

    vi.stubEnv("NODE_ENV", "production");
    expect(payoutSetupGuidance(account)).not.toContain("HTTP 404");
    vi.unstubAllEnvs();
  });

  it("updates payout status after a successful server refresh", async () => {
    const user = userEvent.setup();
    vi.mocked(refreshProviderPayoutSetup).mockResolvedValueOnce({
      setupStatus: "ready",
      payoutReady: true,
      linkedAccountType: "merchant",
      invitationStatus: null,
      activationStatus: "activated",
    });
    vi.mocked(loadProviderFinanceOverviewAction).mockResolvedValueOnce({
      ...finance,
      payoutAccount: {
        ...finance.payoutAccount,
        setupStatus: "ready",
        payoutReady: true,
        childAccountPresent: true,
        activationProfileComplete: true,
        gatewayLastStatusCode: null,
        settlementTransportReady: false,
      },
    });

    render(<ProviderFinancePanel initialFinance={finance} />);

    await user.click(screen.getByRole("button", {name: "Refresh status"}));

    expect(await screen.findByText(
      "Payout account ready",
    )).toBeVisible();
    expect(screen.queryByText(/Earnings can be eligible while transfers are unavailable/u)).not.toBeInTheDocument();
    await user.click(screen.getByText("View payout setup details"));
    expect(screen.getByText("Ready")).toBeVisible();
    expect(screen.queryByText("Payout setup required")).not.toBeInTheDocument();
  });
});


describe("compact provider finance overview", () => {
  it("shows earnings before direct payout setup and keeps legacy transfer warnings and escrow payouts hidden", () => {
    render(<ProviderFinancePanel initialFinance={{...finance,
      payoutAccount: {...finance.payoutAccount, payoutReady: true, relationshipStatus: "unknown"},
      disbursements: [{id: "payout", status: "ready", amountInCentavos: 90000, eligibleAt: null, trigger: "completed_booking"}],
    }} />);
    const earnings = screen.getByRole("heading", {name: "Your earnings"});
    const account = screen.getByRole("heading", {name: "Direct payout account"});
    expect(earnings.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Payout account ready")).toBeVisible();
    expect(screen.queryByText(/PayMongo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your PayMongo provider link is not verified/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", {name: /Legacy escrow payout updates/i})).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", {name: /Direct settlement history/i})).not.toBeInTheDocument();
  });
  it("keeps direct earnings, refund reversals, and reconciliation warnings distinct without redundant settlement accordions", () => {
    render(<ProviderFinancePanel initialFinance={{...finance,
      payoutAccount: {...finance.payoutAccount, payoutReady: true},
      earningSummary: {pendingAmountInCentavos: 1100, availableAmountInCentavos: 2200, paidAmountInCentavos: 3300, reversedAmountInCentavos: 4400},
      settlementSummary: {awaitingAvailabilityAmountInCentavos: 5500, readyAmountInCentavos: 6600, reservedAmountInCentavos: 7700, paidOutAmountInCentavos: 8800, reconciliationRequiredCount: 1},
    }} />);
    expect(screen.getByLabelText("Total Net Earnings")).toHaveTextContent("₱••••••");
    fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(screen.getByLabelText("Total Net Earnings")).toHaveTextContent("66.00");
    expect(screen.getByLabelText("Direct Payouts Settled")).toHaveTextContent("33.00");
    expect(screen.getByLabelText("Refund Reversals")).toHaveTextContent("44.00");
    expect(screen.queryByLabelText("Pending release")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Pending earnings/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Available earnings/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Settlement accounting details")).not.toBeInTheDocument();
    expect(screen.queryByText("Recent settlement history")).not.toBeInTheDocument();
    expect(screen.getByText("Settlement review required")).toBeVisible();
    expect(screen.getByText("Payout account ready")).toBeVisible();
    expect(screen.queryByRole("heading", {name: "Earnings activity"})).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
