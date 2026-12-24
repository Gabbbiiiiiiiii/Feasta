import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {describe, expect, it, vi} from "vitest";

const routerMocks = vi.hoisted(() => ({
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({refresh: routerMocks.refresh}),
}));

vi.mock("@/app/provider/payments/actions", () => ({
  loadProviderFinanceOverviewAction: vi.fn(),
}));

vi.mock("@/lib/provider/payments/provider-payout-client", () => ({
  startProviderPayoutSetup: vi.fn(),
  refreshProviderPayoutSetup: vi.fn(),
  saveProviderPayoutActivationProfile: vi.fn(),
  requestMockProviderWithdrawal: vi.fn(),
}));

import {ProviderStatementWithdrawalsPanel} from "@/app/provider/payments/statements/provider-statement-withdrawals-panel";
import type {ProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-types";

function finance(
  overrides: Partial<ProviderFinanceOverview> = {},
): ProviderFinanceOverview {
  return {
    payoutAccount: {
      setupStatus: "ready",
      linkedAccountType: "merchant",
      invitationStatus: "accepted",
      activationStatus: "activated",
      payoutReady: true,
      relationshipStatus: null,
      settlementTransportMode: "disabled",
      settlementTransportReady: false,
      paymongoAccountId: null,
      childAccountPresent: true,
      activationProfileComplete: true,
      identityVerificationStatus: "verified",
      gatewayLastStatusCode: null,
      updatedAt: null,
    },
    earnings: [],
    earningSummary: {
      pendingAmountInCentavos: 0,
      availableAmountInCentavos: 2_160_000,
      paidAmountInCentavos: 10_000,
      reversedAmountInCentavos: 0,
    },
    settlements: [],
    settlementSummary: {
      awaitingAvailabilityAmountInCentavos: 0,
      readyAmountInCentavos: 2_160_000,
      reservedAmountInCentavos: 0,
      paidOutAmountInCentavos: 10_000,
      reconciliationRequiredCount: 0,
    },
    mockWithdrawals: [],
    ...overrides,
  };
}

describe("provider earnings statement withdrawals panel", () => {
  it("shows Available for withdrawal, opens the Withdraw earnings dialog, and renders empty withdrawal history", async () => {
    const user = userEvent.setup();
    render(<ProviderStatementWithdrawalsPanel initialFinance={finance()} />);

    expect(
      screen.getByRole("heading", {name: "Available for withdrawal"}),
    ).toBeVisible();
    expect(screen.getByText("₱21,600.00")).toBeVisible();
    expect(
      screen.getByRole("heading", {name: "Withdrawal history"}),
    ).toBeVisible();
    expect(screen.getByText("No withdrawals recorded yet.")).toBeVisible();
    expect(screen.queryByText(/legacy escrow/i)).not.toBeInTheDocument();

    const withdrawButton = screen.getByRole("button", {
      name: "Withdraw earnings",
    });
    expect(withdrawButton).toBeEnabled();
    await user.click(withdrawButton);
    expect(
      screen.getByRole("heading", {name: "Withdraw earnings"}),
    ).toBeVisible();
  });

  it("disables Withdraw earnings when available balance is zero", () => {
    render(
      <ProviderStatementWithdrawalsPanel
        initialFinance={finance({
          earningSummary: {
            pendingAmountInCentavos: 0,
            availableAmountInCentavos: 0,
            paidAmountInCentavos: 10_000,
            reversedAmountInCentavos: 0,
          },
        })}
      />,
    );

    expect(
      screen.getByRole("button", {name: "Withdraw earnings"}),
    ).toBeDisabled();
  });

  it("lists recorded withdrawals with masked destination details", () => {
    render(
      <ProviderStatementWithdrawalsPanel
        initialFinance={finance({
          mockWithdrawals: [
            {
              withdrawalId: "mock_wd_history_001",
              amountInCentavos: 10_000,
              status: "succeeded",
              mode: "mock",
              destinationType: "gcash",
              accountName: "Bagong Provider",
              mobileMasked: "••••3450",
              bankName: null,
              accountNumberMasked: null,
              allocationCount: 1,
              createdAt: "2026-11-19T10:00:00.000Z",
              completedAt: "2026-11-19T10:00:00.000Z",
            },
          ],
        })}
      />,
    );

    const history = screen
      .getByRole("heading", {name: "Withdrawal history"})
      .closest("section");

    expect(history).not.toBeNull();
    expect(history).toHaveTextContent("1 withdrawal");
    expect(history).toHaveTextContent("₱100.00 total");
    expect(history).toHaveTextContent("₱100.00");
    expect(history).toHaveTextContent("GCash · ••••3450");
    expect(history).toHaveTextContent("Bagong Provider");
    expect(history).toHaveTextContent("Reference: mock_wd_history_001");
    expect(history).toHaveTextContent("Recorded");
    expect(
      screen.getByRole("button", {
        name: "Copy reference mock_wd_history_001",
      }),
    ).toBeVisible();
  });

  it("paginates withdrawal history 5 rows per page and supports bank destinations", async () => {
    const user = userEvent.setup();
    const mockWithdrawals = Array.from({length: 6}, (_, index) => ({
      withdrawalId: `mock_wd_${index + 1}`,
      amountInCentavos: (index + 1) * 100_000,
      status: "succeeded" as const,
      mode: "mock" as const,
      destinationType: index === 5 ? ("bank" as const) : ("gcash" as const),
      accountName: "Bagong Provider",
      mobileMasked: index === 5 ? null : "••••6789",
      bankName: index === 5 ? "BPI" : null,
      accountNumberMasked: index === 5 ? "••••1234" : null,
      allocationCount: 1,
      createdAt: `2026-11-2${index}T05:00:00.000Z`,
      completedAt: `2026-11-2${index}T05:00:00.000Z`,
    }));

    render(
      <ProviderStatementWithdrawalsPanel
        initialFinance={finance({mockWithdrawals})}
      />,
    );

    expect(screen.getByText("6 withdrawals")).toBeVisible();
    expect(screen.getByText("₱21,000.00 total")).toBeVisible();
    expect(screen.getByText("Showing 1–5 of 6 · Page 1 of 2")).toBeVisible();
    expect(screen.getAllByRole("row")).toHaveLength(6); // 1 header + 5 rows

    await user.click(screen.getByRole("button", {name: "Next"}));
    expect(screen.getByText("Showing 6–6 of 6 · Page 2 of 2")).toBeVisible();
    expect(screen.getAllByRole("row")).toHaveLength(2); // 1 header + 1 row
    expect(screen.getByText("Bank transfer · BPI · ••••1234")).toBeVisible();
  });
});
