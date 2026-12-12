import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  completeSandboxCheckout: vi.fn(),
}));

vi.mock("@/app/provider/subscription/actions", () => ({
  completeProviderSubscriptionSandboxCheckoutAction: mocks.completeSandboxCheckout,
}));

import {ProviderSubscriptionSandboxCheckoutClient} from "@/components/provider/subscription/provider-subscription-sandbox-checkout-client";

const defaultProps = {
  paymentId: "psub_1234567890abcdef",
  checkoutSessionId: "cs_sandbox_1234567890abcdef",
  amountFormatted: "₱499.00",
  regularAmountFormatted: "₱999.00",
  discountFormatted: "₱500.00",
  usingIntro: true,
  billingPeriodDays: 30,
  gracePeriodDays: 7,
  premiumGalleryLimit: 10,
  status: "pending",
  billingProfile: {
    name: "Sabuya Catering Services",
    address: "Brgy. Nadongholan",
    city: "Ormoc City",
    province: "Leyte",
    phone: "0917 123 4567",
    tin: "123-456-789-000",
  },
};

beforeEach(() => {
  mocks.completeSandboxCheckout.mockReset();
});

describe("ProviderSubscriptionSandboxCheckoutClient", () => {
  it("renders Configure your plan with GCash, Bank / Card, and Maya only (no Apple Pay or Google Pay)", () => {
    render(<ProviderSubscriptionSandboxCheckoutClient {...defaultProps} />);

    expect(
      screen.getByRole("heading", {name: "Configure your plan"}),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", {name: "FEASTA Premium"}),
    ).toBeVisible();

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(3);
    expect(screen.getByRole("radio", {name: "GCash"})).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", {name: "Bank / Card"})).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByRole("radio", {name: "Maya"})).toHaveAttribute(
      "aria-checked",
      "false",
    );

    expect(screen.queryByText(/apple pay/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/google pay/i)).not.toBeInTheDocument();
    expect(screen.getByText("Unlimited published packages")).toBeVisible();
    expect(screen.queryByText(/add-?on/i)).not.toBeInTheDocument();

    expect(screen.getByText("Sabuya Catering Services")).toBeVisible();
    expect(screen.getByText("Due today")).toBeVisible();
    expect(screen.getByText("₱499.00")).toBeVisible();
    expect(screen.getByText("−₱500.00")).toBeVisible();
    expect(screen.getByRole("button", {name: "Subscribe"})).toBeEnabled();
  });

  it("switches payment methods, updates billing address, and reveals Tax ID input", () => {
    render(<ProviderSubscriptionSandboxCheckoutClient {...defaultProps} />);

    fireEvent.click(screen.getByRole("radio", {name: "Bank / Card"}));
    expect(screen.getByText(/•••• 4242/u)).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name: "Switch"}));
    expect(screen.getByText(/•••• 5555/u)).toBeVisible();

    fireEvent.click(screen.getByRole("radio", {name: "Maya"}));
    expect(screen.getByText("Maya Wallet")).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: "Update"}));
    const nameInput = screen.getByLabelText("Business or full name");
    fireEvent.change(nameInput, {target: {value: "FEASTA Events Co."}});
    fireEvent.click(screen.getByRole("button", {name: "Done"}));
    expect(screen.getByText("FEASTA Events Co.")).toBeVisible();

    expect(screen.queryByLabelText("BIR TIN / Tax ID")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", {name: "Add tax ID"}));
    expect(screen.getByLabelText("BIR TIN / Tax ID")).toHaveValue(
      "123-456-789-000",
    );
  });

  it("completes sandbox subscription when clicking Subscribe", async () => {
    mocks.completeSandboxCheckout.mockResolvedValueOnce({
      paymentId: defaultProps.paymentId,
      outcome: "paid",
      applied: true,
      duplicate: false,
      tier: "premium",
    });

    render(<ProviderSubscriptionSandboxCheckoutClient {...defaultProps} />);

    fireEvent.click(screen.getByRole("button", {name: "Subscribe"}));

    await waitFor(() => {
      expect(mocks.completeSandboxCheckout).toHaveBeenCalledWith({
        paymentId: defaultProps.paymentId,
        outcome: "paid",
        paymentMethod: "gcash",
      });
    });
  });

  it("records simulated payment failure and offers return link", async () => {
    mocks.completeSandboxCheckout.mockResolvedValueOnce({
      paymentId: defaultProps.paymentId,
      outcome: "failed",
      applied: true,
      duplicate: false,
      tier: "basic",
    });

    render(<ProviderSubscriptionSandboxCheckoutClient {...defaultProps} />);

    fireEvent.click(
      screen.getByRole("button", {name: "Simulate failed payment"}),
    );

    await waitFor(() => {
      expect(mocks.completeSandboxCheckout).toHaveBeenCalledWith({
        paymentId: defaultProps.paymentId,
        outcome: "failed",
        paymentMethod: "gcash",
      });
      expect(screen.getByRole("status")).toHaveTextContent(
        "Simulated payment declined.",
      );
    });
    expect(
      screen.getByRole("link", {name: "Return to subscription"}),
    ).toHaveAttribute("href", "/provider/subscription");
  });

  it("shows already-paid status when payment is settled", () => {
    render(
      <ProviderSubscriptionSandboxCheckoutClient
        {...defaultProps}
        status="paid"
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "This checkout is already paid.",
    );
    expect(
      screen.queryByRole("button", {name: "Subscribe"}),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", {name: "View active subscription"}),
    ).toHaveAttribute("href", "/provider/subscription?upgraded=1");
  });
});
