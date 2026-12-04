import {act, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {hydrateRoot} from "react-dom/client";
import {renderToString} from "react-dom/server";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  clear: vi.fn(),
  createRecaptcha: vi.fn(),
  request: vi.fn(),
  confirm: vi.fn(),
  toastSuccess: vi.fn(),
}));

let pathname = "/customer/providers";
let query = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mocks.push,
    replace: mocks.replace,
    refresh: mocks.refresh,
  }),
  usePathname: () => pathname,
  useSearchParams: () => query,
}));

vi.mock("@/lib/auth/customer-phone-client", () => ({
  createCustomerPhoneRecaptcha: mocks.createRecaptcha,
  requestCustomerPhoneVerification: mocks.request,
  confirmCustomerPhoneVerification: mocks.confirm,
}));

vi.mock("@/components/feedback/toast", () => ({
  feastaToast: {
    success: mocks.toastSuccess,
    error: vi.fn(),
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

import {AccountManagementPanel} from "@/components/account/account-management-panel";
import {CustomerMarketplaceShell} from "@/components/customer/layout/customer-marketplace-shell";
import {resetCustomerPhonePromptDismissal} from "@/lib/auth/customer-phone-prompt";

describe("customer post-login mobile verification modal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    pathname = "/customer/providers";
    query = new URLSearchParams();
    mocks.createRecaptcha.mockReturnValue({clear: mocks.clear});
    mocks.request.mockResolvedValue({
      verificationId: "verification-1",
      phoneNumber: "+639171234567",
      uid: "customer-1",
    });
    mocks.confirm.mockResolvedValue({
      role: "customer",
      destination: "/customer/providers",
    });
  });

  it("opens automatically after login when the customer is not phone verified and allows dismissal", async () => {
    const user = userEvent.setup();
    const {unmount} = render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
        initialPhoneNumber=""
      >
        <p>Marketplace providers</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Verify your mobile number",
    });
    expect(dialog).toBeVisible();
    expect(within(dialog).getByLabelText(/^Mobile number/)).toBeVisible();

    await user.click(within(dialog).getByRole("button", {name: "Verify later"}));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("Marketplace providers")).toBeVisible();

    // Navigating or remounting within the same login session keeps it dismissed.
    unmount();
    pathname = "/customer/packages";
    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
        initialPhoneNumber=""
      >
        <p>Marketplace packages</p>
      </CustomerMarketplaceShell>,
    );
    await waitFor(() =>
      expect(screen.getByText("Marketplace packages")).toBeVisible(),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Resetting dismissal on a new login/logout shows the prompt again.
    resetCustomerPhonePromptDismissal();
  });

  it("re-opens after dismissal is cleared on a fresh login", async () => {
    const user = userEvent.setup();
    const view = render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
      >
        <p>Marketplace</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Verify your mobile number",
    });
    await user.click(
      within(dialog).getByRole("button", {name: "Close mobile verification"}),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    view.unmount();

    resetCustomerPhonePromptDismissal();

    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
      >
        <p>Marketplace</p>
      </CustomerMarketplaceShell>,
    );

    expect(
      await screen.findByRole("dialog", {name: "Verify your mobile number"}),
    ).toBeVisible();
  });

  it("does not open when the customer is already phone verified or already on /customer/verify-phone", async () => {
    const {rerender} = render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="verified@example.test"
        isPhoneVerified={true}
        initialPhoneNumber="+639171234567"
      >
        <p>Verified customer</p>
      </CustomerMarketplaceShell>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    pathname = "/customer/verify-phone";
    rerender(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="unverified@example.test"
        isPhoneVerified={false}
        initialPhoneNumber=""
      >
        <p>Dedicated verify phone page</p>
      </CustomerMarketplaceShell>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("validates phone input, sends SMS, resends with the entered number, confirms OTP, and refreshes", async () => {
    const user = userEvent.setup();
    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
        initialPhoneNumber=""
      >
        <p>Marketplace</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Verify your mobile number",
    });

    await user.type(within(dialog).getByLabelText(/^Mobile number/), "12345");
    await user.click(
      within(dialog).getByRole("button", {name: "Send verification code"}),
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Enter a valid Philippine mobile number.",
    );
    expect(mocks.request).not.toHaveBeenCalled();

    const phoneInput = within(dialog).getByLabelText(/^Mobile number/);
    await user.clear(phoneInput);
    await user.type(phoneInput, "0917-123-4567");
    await user.click(
      within(dialog).getByRole("button", {name: "Send verification code"}),
    );

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        expect.anything(),
        "+639171234567",
      ),
    );

    const firstDigit = await within(dialog).findByRole("textbox", {
      name: "Verification code digit 1 of 6",
    });
    expect(within(dialog).getByText(/\+63 917 ••• ••67/u)).toBeVisible();
    await user.type(firstDigit, "123456");

    await user.click(
      within(dialog).getByRole("button", {name: "Verify mobile number"}),
    );

    await waitFor(() =>
      expect(mocks.confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          verificationId: "verification-1",
          phoneNumber: "+639171234567",
          uid: "customer-1",
        }),
        "123456",
        "/customer/providers",
      ),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Your mobile number is verified.",
    );
    expect(mocks.refresh).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("resends OTP using the entered mobile number when the customer had no saved phone", async () => {
    vi.useFakeTimers({shouldAdvanceTime: true});
    try {
      const user = userEvent.setup({
        advanceTimers: vi.advanceTimersByTime.bind(vi),
      });
      render(
        <CustomerMarketplaceShell
          accountUid="customer-1"
          accountLabel="new.customer@example.test"
          isPhoneVerified={false}
          initialPhoneNumber=""
        >
          <p>Marketplace</p>
        </CustomerMarketplaceShell>,
      );

      const dialog = await screen.findByRole("dialog", {
        name: "Verify your mobile number",
      });
      await user.type(
        within(dialog).getByLabelText(/^Mobile number/),
        "09171234567",
      );
      await user.click(
        within(dialog).getByRole("button", {name: "Send verification code"}),
      );

      await within(dialog).findByRole("textbox", {
        name: "Verification code digit 1 of 6",
      });
      expect(
        within(dialog).getByRole("button", {name: "Resend available in 60s"}),
      ).toBeDisabled();

      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });

      const resend = within(dialog).getByRole("button", {
        name: "Resend verification code",
      });
      expect(resend).toBeEnabled();
      await user.click(resend);

      await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
      expect(mocks.request).toHaveBeenLastCalledWith(
        expect.anything(),
        "+639171234567",
      );
      expect(await within(dialog).findByRole("status")).toHaveTextContent(
        "A new verification code was sent to +63 917 ••• ••67.",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("blocks closing while an OTP verification request is in flight", async () => {
    let resolveRequest!: (value: {
      verificationId: string;
      phoneNumber: string;
      uid: string;
    }) => void;
    mocks.request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        }),
    );

    const user = userEvent.setup();
    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
      >
        <p>Marketplace</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Verify your mobile number",
    });
    await user.type(within(dialog).getByLabelText(/^Mobile number/), "09171234567");
    await user.click(
      within(dialog).getByRole("button", {name: "Send verification code"}),
    );

    expect(
      within(dialog).getByRole("button", {name: "Close mobile verification"}),
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", {name: "Verify later"}),
    ).toBeDisabled();

    fireEvent.keyDown(dialog, {key: "Escape"});
    expect(screen.getByRole("dialog")).toBeVisible();

    await act(async () => {
      resolveRequest({
        verificationId: "verification-2",
        phoneNumber: "+639171234567",
        uid: "customer-1",
      });
    });

    expect(
      await within(dialog).findByRole("textbox", {
        name: "Verification code digit 1 of 6",
      }),
    ).toBeVisible();
  });

  it("redirects to /login?next=... when client authentication expired", async () => {
    mocks.request.mockRejectedValueOnce({reason: "session_expired"});
    const user = userEvent.setup();
    pathname = "/customer/bookings";

    render(
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
      >
        <p>Bookings</p>
      </CustomerMarketplaceShell>,
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Verify your mobile number",
    });
    await user.type(within(dialog).getByLabelText(/^Mobile number/), "09171234567");
    await user.click(
      within(dialog).getByRole("button", {name: "Send verification code"}),
    );

    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        "/login?next=%2Fcustomer%2Fbookings",
      ),
    );
  });

  it("hydrates cleanly without mismatch before opening the phone modal on the client", async () => {
    const tree = (
      <CustomerMarketplaceShell
        accountUid="customer-1"
        accountLabel="new.customer@example.test"
        isPhoneVerified={false}
      >
        <p>Hydrated marketplace</p>
      </CustomerMarketplaceShell>
    );

    const markup = renderToString(tree);
    const container = document.createElement("div");
    container.innerHTML = markup;
    document.body.appendChild(container);

    const errors = vi.spyOn(console, "error");
    const warnings = vi.spyOn(console, "warn");
    const onRecoverableError = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;

    try {
      await act(async () => {
        root = hydrateRoot(container, tree, {onRecoverableError});
      });

      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      expect(warnings).not.toHaveBeenCalled();
      expect(
        await screen.findByRole("dialog", {name: "Verify your mobile number"}),
      ).toBeVisible();
    } finally {
      await act(async () => root?.unmount());
      container.remove();
      errors.mockRestore();
      warnings.mockRestore();
    }
  });

  it("wires server phone verification state through customer layout and exposes a verify link on Account Settings", () => {
    const layout = readFileSync(
      join(process.cwd(), "src/app/customer/layout.tsx"),
      "utf8",
    );
    expect(layout).toContain("isPhoneVerified={account.isPhoneVerified}");
    expect(layout).toContain("isPhoneVerified={user.isPhoneVerified}");
    expect(layout).toContain("initialPhoneNumber={account.phoneNumber}");
    expect(layout).toContain("initialPhoneNumber={user.phoneNumber}");

    render(
      <AccountManagementPanel
        profile={{
          role: "customer",
          email: "customer@example.test",
          firstName: "Ada",
          lastName: "Lovelace",
          supportsPasswordChanges: true,
          marketingConsent: false,
          pushNotificationsEnabled: true,
          emailNotificationsEnabled: true,
          termsPolicyVersion: "1.0",
          privacyPolicyVersion: "1.0",
          customer: {
            phoneNumber: "",
            phoneVerified: false,
            address: "",
            city: "Ormoc City",
            province: "Leyte",
          },
          provider: null,
        }}
      />,
    );

    expect(
      screen.getByRole("link", {name: "Verify mobile number"}),
    ).toHaveAttribute(
      "href",
      "/customer/verify-phone?returnTo=%2Fcustomer%2Faccount",
    );
  });
});
