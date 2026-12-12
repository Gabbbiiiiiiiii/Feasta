import {render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {renderToString} from "react-dom/server";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  submitReview: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  createRecaptcha: vi.fn(),
  requestPhone: vi.fn(),
  confirmPhone: vi.fn(),
}));

let pathname = "/customer/providers";
const query = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mocks.push,
    replace: mocks.replace,
    refresh: mocks.refresh,
  }),
  usePathname: () => pathname,
  useSearchParams: () => query,
}));

vi.mock("@/lib/customer/reviews/customer-review-client", () => ({
  submitCustomerReview: mocks.submitReview,
}));

vi.mock("@/lib/auth/customer-phone-client", () => ({
  createCustomerPhoneRecaptcha: mocks.createRecaptcha,
  requestCustomerPhoneVerification: mocks.requestPhone,
  confirmCustomerPhoneVerification: mocks.confirmPhone,
}));

vi.mock("@/components/feedback/toast", () => ({
  feastaToast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("@/components/layout/notification-menu", () => ({
  NotificationMenu: () => <a href="/customer/notifications">Notifications</a>,
}));

vi.mock("@/components/auth/logout-button", () => ({
  LogoutButton: ({trigger}: {trigger?: import("react").ReactNode}) =>
    trigger ?? <button type="button">Sign Out</button>,
}));

vi.mock("@/lib/customer/planning/event-venue-client", () => ({
  searchEventVenues: vi.fn().mockResolvedValue([]),
  getEventVenueDetails: vi.fn(),
}));

import {CustomerMarketplaceShell} from "@/components/customer/layout/customer-marketplace-shell";
import {resetCustomerPhonePromptDismissal} from "@/lib/auth/customer-phone-prompt";
import {
  resetCustomerReviewPromptStoreForTesting,
  type PendingCustomerReviewPrompt,
} from "@/lib/customer/reviews/customer-review-prompt";

function samplePrompt(
  overrides: Partial<PendingCustomerReviewPrompt> = {},
): PendingCustomerReviewPrompt {
  return {
    providerRequestId: "request-completed-1",
    bookingId: "booking-completed-1",
    bookingCode: "FEASTA-2026-009",
    providerName: "Golden Spoon Catering",
    serviceName: "Grand Fiesta Buffet",
    eventType: "birthday",
    eventDate: "2026-08-16T00:00:00.000Z",
    completedAt: "2026-08-16T06:00:00.000Z",
    ...overrides,
  };
}

describe("customer post-completion review popup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
    pathname = "/customer/providers";
    resetCustomerPhonePromptDismissal();
    resetCustomerReviewPromptStoreForTesting();
    mocks.submitReview.mockResolvedValue({created: true});
    mocks.createRecaptcha.mockReturnValue({clear: vi.fn()});
  });

  it("does not render the review dialog during SSR", () => {
    const html = renderToString(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="customer@example.test"
        isPhoneVerified
        pendingReviewPrompts={[samplePrompt()]}
      >
        <p>Providers</p>
      </CustomerMarketplaceShell>,
    );

    expect(html).not.toContain("How was Golden Spoon Catering?");
  });

  it("opens automatically for completed unreviewed bookings, validates, submits, and suppresses re-display", async () => {
    const user = userEvent.setup();
    const prompt = samplePrompt();

    const {unmount} = render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="customer@example.test"
        isPhoneVerified
        pendingReviewPrompts={[prompt]}
      >
        <p>Providers</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "How was Golden Spoon Catering?",
    });
    expect(within(dialog).getByText("Event completed")).toBeVisible();
    expect(within(dialog).getByText("Grand Fiesta Buffet")).toBeVisible();

    // Validation catches missing star rating and short comment.
    await user.click(within(dialog).getByRole("button", {name: "Submit review"}));
    expect(
      within(dialog).getByText("Choose a rating from 1 to 5 stars."),
    ).toBeVisible();
    expect(
      within(dialog).getByText("Enter at least 2 characters."),
    ).toBeVisible();
    expect(mocks.submitReview).not.toHaveBeenCalled();

    // Fill rating and review text and submit.
    await user.click(within(dialog).getByRole("radio", {name: "5 stars"}));
    expect(within(dialog).getByText("5/5 · Excellent")).toBeVisible();

    await user.type(
      within(dialog).getByLabelText("Your review (required)"),
      "Warm team and delicious buffet.",
    );
    await user.click(within(dialog).getByRole("button", {name: "Submit review"}));

    await waitFor(() => {
      expect(mocks.submitReview).toHaveBeenCalledWith({
        providerRequestId: "request-completed-1",
        rating: 5,
        comment: "Warm team and delicious buffet.",
      });
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Your review for Golden Spoon Catering was submitted.",
    );
    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    // Re-mounting with the same server prompt does not re-open because it is persisted handled.
    unmount();
    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="customer@example.test"
        isPhoneVerified
        pendingReviewPrompts={[prompt]}
      >
        <p>Providers</p>
      </CustomerMarketplaceShell>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("steps through multiple completed providers and supports skipping with Maybe later", async () => {
    const user = userEvent.setup();
    const prompts = [
      samplePrompt({
        providerRequestId: "req-1",
        providerName: "Fiesta Caterers",
        serviceName: "Wedding Package",
      }),
      samplePrompt({
        providerRequestId: "req-2",
        providerName: "Lens Studio",
        serviceName: "Photo Coverage",
      }),
    ];

    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="customer@example.test"
        isPhoneVerified
        pendingReviewPrompts={prompts}
      >
        <p>Providers</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "How was Fiesta Caterers?",
    });
    expect(within(dialog).getByText("2 providers to review")).toBeVisible();

    await user.click(within(dialog).getByRole("radio", {name: "4 stars"}));
    await user.type(
      within(dialog).getByLabelText("Your review (required)"),
      "Great presentation and timely setup.",
    );
    await user.click(within(dialog).getByRole("button", {name: "Submit review"}));

    await screen.findByRole("dialog", {name: "How was Lens Studio?"});
    expect(
      screen.getByText("Review submitted for Fiesta Caterers."),
    ).toBeVisible();

    await user.click(screen.getByRole("button", {name: "Maybe later"}));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("defers the review popup while phone verification modal is open", async () => {
    const user = userEvent.setup();

    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="customer@example.test"
        isPhoneVerified={false}
        initialPhoneNumber=""
        pendingReviewPrompts={[samplePrompt()]}
      >
        <p>Providers</p>
      </CustomerMarketplaceShell>,
    );

    // Phone verification has priority.
    const phoneDialog = await screen.findByRole("dialog", {
      name: "Verify your mobile number",
    });
    expect(
      screen.queryByRole("dialog", {name: "How was Golden Spoon Catering?"}),
    ).not.toBeInTheDocument();

    // After dismissing phone verification, the review popup appears cleanly.
    await user.click(
      within(phoneDialog).getByRole("button", {name: "Verify later"}),
    );

    expect(
      await screen.findByRole("dialog", {
        name: "How was Golden Spoon Catering?",
      }),
    ).toBeVisible();
  });
});
