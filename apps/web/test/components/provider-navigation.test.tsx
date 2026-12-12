import {render, screen, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {describe, expect, it, vi} from "vitest";

const navigation = vi.hoisted(() => ({
  pathname: "/provider",
  prefetch: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({prefetch: navigation.prefetch}),
}));

vi.mock("@/lib/auth/client-session", () => ({
  logoutWebSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/components/layout/notification-menu", () => ({
  NotificationMenu: () => <button type="button">Notifications menu</button>,
}));

import {ApplicationShell} from "@/components/layout/application-shell";
import {
  getRoleNavigation,
  groupNavigationItems,
  isNavigationItemActive,
  type NavigationLinkItem,
  type ProviderNavigationContext,
} from "@/components/layout/navigation";

type ProviderProfileNavigationContext = Extract<
  ProviderNavigationContext,
  {kind: "profile"}
>;

const approvedProvider: ProviderProfileNavigationContext = {
  kind: "profile",
  providerServiceType: "catering",
  verificationStatus: "approved",
  isActive: true,
  isSuspended: false,
  isDeleted: false,
};

function providerContext(
  overrides: Partial<ProviderProfileNavigationContext>,
): ProviderProfileNavigationContext {
  return {...approvedProvider, ...overrides};
}

function hrefs(context?: ProviderNavigationContext): string[] {
  return getRoleNavigation("provider", context)
    .filter((item): item is NavigationLinkItem => item.kind === "link")
    .map((item) => item.href);
}

describe("provider navigation configuration", () => {
  it("uses only canonical provider service capabilities", () => {
    expect(hrefs(approvedProvider)).toContain("/provider/packages");
    expect(hrefs(approvedProvider)).not.toContain("/provider/services");

    expect(hrefs(providerContext({providerServiceType: "addon"})))
      .toContain("/provider/services");
    expect(hrefs(providerContext({providerServiceType: "addon"})))
      .not.toContain("/provider/packages");

    const both = hrefs(providerContext({providerServiceType: "both"}));
    expect(both).toContain("/provider/packages");
    expect(both).not.toContain("/provider/services");
    expect(getRoleNavigation("provider", providerContext({providerServiceType: "both"})).find(item => item.kind === "link" && item.href === "/provider/packages")).toMatchObject({activeRouteAliases: ["/provider/services"]});
  });

  it("does not assume catering when provider context is missing", () => {
    expect(hrefs()).not.toContain("/provider/packages");
    expect(hrefs()).not.toContain("/provider/services");
    expect(hrefs({kind: "no-profile"})).not.toContain("/provider/packages");
    expect(hrefs({kind: "no-profile"})).not.toContain("/provider/services");
  });

  it("limits an email-unverified provider identity to dashboard and account", () => {
    expect(hrefs({kind: "identity-limited"})).toEqual([
      "/provider",
      "/provider/account",
    ]);
  });

  it("groups the approved provider workspace into the target sections", () => {
    const groups = groupNavigationItems(
      getRoleNavigation("provider", providerContext({providerServiceType: "both"})),
    );

    expect(groups.map((group) => group.label)).toEqual([
      null,
      "Bookings & Schedule",
      "My Business",
    ]);
    expect(hrefs(providerContext({providerServiceType: "both"})))
      .not.toContain("/provider/account");
    expect(hrefs(providerContext({providerServiceType: "both"})))
      .not.toContain("/provider/business-profile");
  });

  it("enables every implemented core provider destination", () => {
    const navigationItems = getRoleNavigation("provider", approvedProvider);
    const disabled = navigationItems.filter((item) => item.kind === "disabled");

    expect(disabled).toEqual([]);
    expect(hrefs(approvedProvider)).not.toContain("/provider/messages");
    expect(hrefs(approvedProvider)).not.toContain("/provider/business-profile");
    expect(hrefs(approvedProvider)).toContain("/provider/reviews");
    expect(hrefs(approvedProvider)).toContain("/provider/reports");
  });

  it("restricts navigation according to canonical provider state", () => {
    for (const verificationStatus of ["draft", "resubmission_required"] as const) {
      const draftHrefs = hrefs(providerContext({verificationStatus}));
      expect(draftHrefs).toEqual([
        "/provider/packages",
        "/provider/verification",
        "/provider/tax-profile",
        "/provider/account",
      ]);
    }

    for (const verificationStatus of [
      "submitted",
      "under_review",
      "rejected",
      "suspended",
    ] as const) {
      expect(hrefs(providerContext({verificationStatus}))).toEqual([
        "/provider/verification",
        "/provider/tax-profile",
        "/provider/account",
      ]);
    }

    expect(hrefs(providerContext({isActive: false}))).toEqual([
      "/provider/verification",
      "/provider/tax-profile",
      "/provider/account",
    ]);
    expect(hrefs(approvedProvider)).toContain("/provider/requests");
    expect(hrefs(approvedProvider)).toContain("/provider/refund-policy");
  });

  it("keeps active matching exact for the dashboard and nested for owned routes", () => {
    expect(isNavigationItemActive("/provider", "/provider")).toBe(true);
    expect(isNavigationItemActive("/provider/requests", "/provider")).toBe(false);
    expect(isNavigationItemActive("/provider/requests/example", "/provider/requests"))
      .toBe(true);
  });

  it("treats verification and status routes as one navigation destination", () => {
    const verification = getRoleNavigation("provider", providerContext({verificationStatus: "submitted"})).find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.label === "Verification",
    );

    expect(verification).toBeDefined();
    expect(verification?.href).toBe("/provider/verification");
    expect(isNavigationItemActive("/provider", verification!)).toBe(false);
    expect(isNavigationItemActive("/provider/verification", verification!)).toBe(true);
    expect(isNavigationItemActive(
      "/provider/verification?stage=review",
      verification!,
    )).toBe(true);
    expect(isNavigationItemActive(
      "/provider/verification/history",
      verification!,
    )).toBe(true);
    expect(isNavigationItemActive("/provider/status", verification!)).toBe(true);
    expect(isNavigationItemActive("/provider/status/history", verification!)).toBe(true);
  });

  it("only enables routes that exist in the provider application", () => {
    const existingRoutes = new Set([
      "/provider",
      "/provider/requests",
      "/provider/bookings",
      "/provider/bookings/walk-in",
      "/provider/calendar",
      "/provider/availability",
      "/provider/subscription",
      "/provider/reports",
      "/provider/payments",
      "/provider/refund-policy",
      "/provider/reviews",
      "/provider/messages",
      "/provider/business-profile",
      "/provider/packages",
      "/provider/services",
      "/provider/tax-profile",
      "/provider/verification",
      "/provider/status",
      "/provider/account",
    ]);

    for (const serviceType of ["catering", "addon", "both"] as const) {
      for (const href of hrefs(providerContext({providerServiceType: serviceType}))) {
        expect(existingRoutes.has(href), href).toBe(true);
      }
    }
  });
});

describe("provider navigation rendering", () => {
  it("renders only identity-safe navigation and hides notifications", () => {
    navigation.pathname = "/provider";
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={{kind: "identity-limited"}}
      >
        Limited provider content
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getAllByRole("link")).toHaveLength(2);
    expect(within(desktop).getByRole("link", {name: "Dashboard"}))
      .toHaveAttribute("href", "/provider");
    expect(within(desktop).getByRole("link", {name: "Settings"}))
      .toHaveAttribute("href", "/provider/account");
    expect(within(desktop).queryByText(/Packages|Bookings|Payments|Messages/u))
      .not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name: "Notifications menu"}))
      .not.toBeInTheDocument();

    const mobile = screen.getByRole("navigation", {
      name: "Provider mobile navigation",
    });
    expect(within(mobile).getAllByRole("link")).toHaveLength(2);
    expect(within(mobile).queryByRole("button", {
      name: "More provider navigation",
    })).not.toBeInTheDocument();
  });

  it("marks only Dashboard active on the provider home route", () => {
    navigation.pathname = "/provider";
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Provider content
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getByRole("link", {name: "Dashboard"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", {name: "Reports"}))
      .not.toHaveAttribute("aria-current");
    expect(within(desktop).queryByRole("link", {name: "Business Profile"}))
      .not.toBeInTheDocument();
  });

  it("renders sections, disabled states, and the correct active route", () => {
    navigation.pathname = "/provider/requests/example";
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={providerContext({providerServiceType: "both"})}
      >
        Provider content
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    for (const section of [
      "Bookings & Schedule",
      "My Business",
    ]) {
      expect(within(desktop).getByRole("heading", {name: section})).toBeVisible();
    }
    expect(within(desktop).queryByRole("heading", {name: "Account"}))
      .not.toBeInTheDocument();
    expect(within(desktop).queryByRole("link", {name: "Settings"}))
      .not.toBeInTheDocument();
    expect(within(desktop).queryByRole("link", {name: "Business Profile"}))
      .not.toBeInTheDocument();

    expect(within(desktop).getByRole("link", {name: "Booking Requests"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", {name: "Dashboard"}))
      .not.toHaveAttribute("aria-current");

    expect(within(desktop).getByRole("link", {name: "My Bookings"}))
      .toHaveAttribute("href", "/provider/bookings");
    expect(within(desktop).getByRole("link", {name: "Calendar"}))
      .toHaveAttribute("href", "/provider/calendar");
    expect(within(desktop).getByRole("link", {name: "Reports"}))
      .toHaveAttribute("href", "/provider/reports");
    expect(within(desktop).queryByRole("link", {name: "Refund Policy"})).not.toBeInTheDocument();
    expect(within(desktop).queryByText("Payments & Earnings"))
      .not.toBeInTheDocument();
    expect(within(desktop).queryByText("Coming soon")).not.toBeInTheDocument();
  });

  it("keeps bookings and booking requests as distinct active routes", () => {
    const items = getRoleNavigation("provider", approvedProvider);
    const bookings = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/bookings",
    );
    const requests = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/requests",
    );

    expect(bookings).toBeDefined();
    expect(requests).toBeDefined();
    expect(isNavigationItemActive("/provider/bookings", bookings!)).toBe(true);
    expect(isNavigationItemActive("/provider/bookings/history", bookings!)).toBe(true);
    const walkIns = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/bookings/walk-in",
    );
    expect(walkIns).toBeDefined();
    expect(isNavigationItemActive("/provider/bookings/walk-in/new", walkIns!)).toBe(true);
    expect(isNavigationItemActive("/provider/bookings/walk-in/new", bookings!)).toBe(false);
    expect(isNavigationItemActive("/provider/bookings", requests!)).toBe(false);
  });

  it("keeps availability distinct and active for nested workspace routes", () => {
    const items = getRoleNavigation("provider", approvedProvider);
    const availability = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/calendar",
    );
    const calendar = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/calendar",
    );

    expect(availability).toBeDefined();
    expect(isNavigationItemActive("/provider/availability", availability!)).toBe(true);
    expect(isNavigationItemActive("/provider/availability/rules", availability!))
      .toBe(true);
    expect(isNavigationItemActive("/provider/availability/rules", calendar!))
      .toBe(true);
  });

  it("keeps Payments & Payouts and Reports as distinct destinations with nested route matching", () => {
    const items = getRoleNavigation("provider", approvedProvider);
    const payments = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/payments",
    );
    const reports = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/reports",
    );
    const availability = items.find(
      (item): item is NavigationLinkItem =>
        item.kind === "link" && item.href === "/provider/calendar",
    );

    expect(payments).toBeDefined();
    expect(payments?.label).toBe("Payments & Payouts");
    expect(reports).toBeDefined();
    expect(reports?.label).toBe("Reports");
    const reviewsIndex = items.findIndex(
      (item) => item.kind === "link" && item.href === "/provider/reviews",
    );
    const paymentsIndex = items.findIndex(
      (item) => item.kind === "link" && item.href === "/provider/payments",
    );
    const reportsIndex = items.findIndex(
      (item) => item.kind === "link" && item.href === "/provider/reports",
    );
    expect(paymentsIndex).toBe(reviewsIndex + 1);
    expect(reportsIndex).toBe(paymentsIndex + 1);
    expect(isNavigationItemActive("/provider/reports", reports!)).toBe(true);
    expect(isNavigationItemActive("/provider/payments", reports!)).toBe(false);
    expect(isNavigationItemActive("/provider/payments", payments!)).toBe(true);
    expect(isNavigationItemActive("/provider/payments/statements", payments!)).toBe(true);
    expect(isNavigationItemActive("/provider/tax-profile", reports!)).toBe(false);
    expect(isNavigationItemActive("/provider/payments/statements", availability!))
      .toBe(false);
  });

  it("uses a small mobile bar and an accessible complete navigation drawer", async () => {
    navigation.pathname = "/provider";
    const user = userEvent.setup();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={providerContext({providerServiceType: "both"})}
      >
        Provider content
      </ApplicationShell>,
    );

    const mobile = screen.getByRole("navigation", {
      name: "Provider mobile navigation",
    });
    expect(within(mobile).getAllByRole("link")).toHaveLength(3);

    const more = within(mobile).getByRole("button", {
      name: "More provider navigation",
    });
    more.focus();
    await user.keyboard("{Enter}");

    const complete = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    expect(within(complete).getByRole("link", {name: "Packages & Services"}))
      .toBeVisible();
    expect(within(complete).getByRole("link", {name: "My Bookings"}))
      .toHaveAttribute("href", "/provider/bookings");
    expect(within(complete).getByRole("link", {name: "Calendar"}))
      .toHaveAttribute("href", "/provider/calendar");
    expect(within(complete).getByRole("link", {name: "Reports"}))
      .toHaveAttribute("href", "/provider/reports");
    expect(within(complete).queryByRole("link", {name: "Refund Policy"})).not.toBeInTheDocument();
    expect(within(complete).getByRole("link", {name: "Reviews"}))
      .toHaveAttribute("href", "/provider/reviews");
    expect(within(complete).queryByRole("link", {name: "Business Profile"}))
      .not.toBeInTheDocument();
    expect(within(complete).queryByRole("link", {name: "Messages"}))
      .not.toBeInTheDocument();
    expect(within(complete).queryByRole("link", {name: "Settings"}))
      .not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", {
      name: "Provider complete mobile navigation",
    })).not.toBeInTheDocument();
    expect(more).toHaveFocus();

    await user.click(more);
    const reopened = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    const preventDocumentNavigation = (event: MouseEvent) => {
      event.preventDefault();
    };
    document.addEventListener("click", preventDocumentNavigation);
    await user.click(within(reopened).getByRole("link", {
      name: "Reports",
    }));
    document.removeEventListener("click", preventDocumentNavigation);
    expect(screen.queryByRole("navigation", {
      name: "Provider complete mobile navigation",
    })).not.toBeInTheDocument();
  });

  it("marks Availability active in desktop and mobile More navigation", async () => {
    navigation.pathname = "/provider/availability/rules";
    const user = userEvent.setup();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Availability workspace
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getByRole("link", {name: "Calendar"}))
      .toHaveAttribute("aria-current", "page");

    await user.click(screen.getByRole("button", {
      name: "More provider navigation",
    }));
    const complete = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    expect(within(complete).getByRole("link", {name: "Calendar"}))
      .toHaveAttribute("aria-current", "page");
  });

  it("marks Payments & Payouts active in desktop and mobile More navigation for payment and statement routes", async () => {
    navigation.pathname = "/provider/payments/statements";
    const user = userEvent.setup();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Earnings statement
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getByRole("link", {name: "Payments & Payouts"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", {name: "Reports"}))
      .not.toHaveAttribute("aria-current");
    expect(within(desktop).getByRole("link", {name: "Calendar"}))
      .not.toHaveAttribute("aria-current");

    await user.click(screen.getByRole("button", {
      name: "More provider navigation",
    }));
    const complete = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    const payments = within(complete).getByRole("link", {
      name: "Payments & Payouts",
    });
    expect(payments).toHaveAttribute("aria-current", "page");

    const preventDocumentNavigation = (event: MouseEvent) => {
      event.preventDefault();
    };
    document.addEventListener("click", preventDocumentNavigation);
    await user.click(payments);
    document.removeEventListener("click", preventDocumentNavigation);
    expect(screen.queryByRole("navigation", {
      name: "Provider complete mobile navigation",
    })).not.toBeInTheDocument();
  });

  it("enables nested Reviews routes and closes mobile More on selection", async () => {
    navigation.pathname = "/provider/reviews/history";
    const user = userEvent.setup();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Review history
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getByRole("link", {name: "Reviews"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", {name: "Reports"}))
      .not.toHaveAttribute("aria-current");

    await user.click(screen.getByRole("button", {
      name: "More provider navigation",
    }));
    const complete = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    const reviews = within(complete).getByRole("link", {name: "Reviews"});
    expect(reviews).toHaveAttribute("href", "/provider/reviews");
    expect(reviews).toHaveAttribute("aria-current", "page");
    expect(within(complete).queryByRole("link", {name: "Messages"}))
      .not.toBeInTheDocument();

    const preventDocumentNavigation = (event: MouseEvent) => {
      event.preventDefault();
    };
    document.addEventListener("click", preventDocumentNavigation);
    await user.click(reviews);
    document.removeEventListener("click", preventDocumentNavigation);
    expect(screen.queryByRole("navigation", {
      name: "Provider complete mobile navigation",
    })).not.toBeInTheDocument();
  });

  it("omits Messages and Communication from navigation on Messages routes", async () => {
    navigation.pathname = "/provider/messages/conversation";
    const user = userEvent.setup();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Messages workspace
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).queryByRole("link", {name: "Messages"}))
      .not.toBeInTheDocument();
    expect(within(desktop).queryByRole("heading", {name: "COMMUNICATION"}))
      .not.toBeInTheDocument();

    await user.click(screen.getByRole("button", {
      name: "More provider navigation",
    }));
    const complete = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    expect(within(complete).queryByRole("link", {name: "Messages"}))
      .not.toBeInTheDocument();
    expect(within(complete).queryByRole("heading", {name: "COMMUNICATION"}))
      .not.toBeInTheDocument();
  });

  it("exposes Business profile, Tax profile, and Account settings in the top-right account menu for approved providers only", async () => {
    navigation.pathname = "/provider";
    const user = userEvent.setup();
    const {unmount} = render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Provider workspace
      </ApplicationShell>,
    );

    await user.click(screen.getByLabelText("Open account menu"));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", {name: "Business profile"}))
      .toHaveAttribute("href", "/provider/business-profile");
    expect(within(menu).getByRole("menuitem", {name: "Tax profile"}))
      .toHaveAttribute("href", "/provider/tax-profile");
    expect(within(menu).getByRole("menuitem", {name: "Account settings"}))
      .toHaveAttribute("href", "/provider/account");

    unmount();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={{kind: "identity-limited"}}
      >
        Limited workspace
      </ApplicationShell>,
    );

    await user.click(screen.getByLabelText("Open account menu"));
    const restrictedMenu = screen.getByRole("menu");
    expect(within(restrictedMenu).queryByRole("menuitem", {name: "Business profile"}))
      .not.toBeInTheDocument();
    expect(within(restrictedMenu).queryByRole("menuitem", {name: "Tax profile"}))
      .not.toBeInTheDocument();
    expect(within(restrictedMenu).getByRole("menuitem", {name: "Account settings"}))
      .toHaveAttribute("href", "/provider/account");
  });

  it("marks Bookings active in desktop and More navigation and closes More on selection", async () => {
    navigation.pathname = "/provider/bookings/history";
    const user = userEvent.setup();
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={approvedProvider}
      >
        Booking history
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getByRole("link", {name: "My Bookings"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", {name: "Booking Requests"}))
      .not.toHaveAttribute("aria-current");

    await user.click(screen.getByRole("button", {
      name: "More provider navigation",
    }));
    const complete = screen.getByRole("navigation", {
      name: "Provider complete mobile navigation",
    });
    const bookings = within(complete).getByRole("link", {name: "My Bookings"});
    expect(bookings).toHaveAttribute("aria-current", "page");

    const preventDocumentNavigation = (event: MouseEvent) => {
      event.preventDefault();
    };
    document.addEventListener("click", preventDocumentNavigation);
    await user.click(bookings);
    document.removeEventListener("click", preventDocumentNavigation);
    expect(screen.queryByRole("navigation", {
      name: "Provider complete mobile navigation",
    })).not.toBeInTheDocument();
  });

  it("marks Verification active on status routes in desktop and mobile navigation for non-approved providers", () => {
    navigation.pathname = "/provider/status";
    render(
      <ApplicationShell
        role="provider"
        accountLabel="provider@feasta.test"
        providerContext={providerContext({verificationStatus: "submitted"})}
      >
        Provider status
      </ApplicationShell>,
    );

    const desktop = screen.getByRole("navigation", {
      name: "Provider primary navigation",
    });
    expect(within(desktop).getByRole("link", {name: "Verification"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(desktop).getByRole("link", {name: "Tax Profile"}))
      .not.toHaveAttribute("aria-current");

    const mobile = screen.getByRole("navigation", {
      name: "Provider mobile navigation",
    });
    expect(within(mobile).getByRole("link", {name: "Verification"}))
      .toHaveAttribute("aria-current", "page");
    expect(within(mobile).getByRole("link", {name: "Tax Profile"}))
      .not.toHaveAttribute("aria-current");
  });
});
