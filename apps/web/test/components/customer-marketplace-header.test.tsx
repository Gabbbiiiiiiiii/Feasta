import userEvent from "@testing-library/user-event";
import {act, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {renderToString} from "react-dom/server";
import {hydrateRoot} from "react-dom/client";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {EventFinder} from "@/components/customer/layout/event-finder";
import {CustomerMarketplaceShell} from "@/components/customer/layout/customer-marketplace-shell";
import {CustomerMarketplaceHeader} from "@/components/customer/layout/customer-marketplace-header";
import {PublicProviderMarketplaceShell} from "@/components/customer/layout/public-provider-marketplace-shell";
import {ProviderIndustrySelector} from "@/components/customer/providers/provider-industry-selector";
import {TEST_SERVICE_CATEGORY_OPTIONS} from "../fixtures/service-category-options";

const mocks = vi.hoisted(() => ({push: vi.fn(), replace: vi.fn(), searchEventVenues: vi.fn(), getEventVenueDetails: vi.fn()}));

vi.mock("@/lib/customer/planning/event-venue-client", () => ({
  searchEventVenues: mocks.searchEventVenues,
  getEventVenueDetails: mocks.getEventVenueDetails,
}));
vi.mock("@/components/customer/providers/customer-login-modal", () => ({
  CustomerLoginModal: ({open, returnTo, initialMode}: {open: boolean; returnTo: string; initialMode: string}) =>
    open ? <div role="dialog" aria-label="Customer login" data-mode={initialMode} data-return-to={returnTo} /> : null,
}));

let pathname = "/customer/providers";
let query = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({push: mocks.push, replace: mocks.replace}),
  usePathname: () => pathname,
  useSearchParams: () => query,
}));

vi.mock("@/components/layout/notification-menu", () => ({
  NotificationMenu: () => (
    <a href="/customer/notifications" aria-label="Notifications">
      Notifications
    </a>
  ),
}));

vi.mock("@/components/auth/logout-button", () => ({
  LogoutButton: ({trigger}: {trigger?: import("react").ReactNode}) => trigger ?? <button type="button">Sign Out</button>,
}));

describe("customer marketplace header", () => {
  it("keeps Event List unavailable without an authenticated session across account changes", () => {
    const {rerender} = render(
      <CustomerMarketplaceHeader
        accountLabel="Alice"
        accountEmail="alice@example.test"
      />,
    );

    expect(screen.getByRole("button", {
      name: /Event List unavailable/,
    })).toBeDisabled();

    expect(
      screen.queryByRole("dialog", {name: "Event List"}),
    ).not.toBeInTheDocument();

    rerender(
      <CustomerMarketplaceHeader
        accountLabel="Bob"
        accountEmail="bob@example.test"
      />,
    );

    expect(screen.getByRole("button", {
      name: /Event List unavailable/,
    })).toBeDisabled();

    expect(
      screen.queryByRole("dialog", {name: "Event List"}),
    ).not.toBeInTheDocument();

    rerender(<CustomerMarketplaceHeader />);

    expect(screen.getByRole("button", {
      name: /Event List unavailable/,
    })).toBeDisabled();

    expect(
      document.getElementById("customer-event-list-panel"),
    ).toBeNull();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchEventVenues.mockResolvedValue([]);
    pathname = "/customer/providers";
    query = new URLSearchParams();
  });

  it("orders account links, selects only the active route, and supports keyboard navigation", async () => {
    pathname = "/customer/messages/thread-1";
    const user = userEvent.setup();
    render(<CustomerMarketplaceHeader accountLabel="customer" accountFirstName="Gabriel" accountLastName="Santos" accountEmail="gabriel@example.test" />);
    const trigger = screen.getByLabelText("Open customer account menu");
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    const menu = screen.getByRole("menu", {name: "Customer account"});
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["My Bookings", "Messages", "Favorites", "Account Settings", "Sign Out"]);
    expect(items.slice(0, 4).map((item) => item.getAttribute("href"))).toEqual(["/customer/bookings", "/customer/messages", "/customer/favorites", "/customer/account"]);
    expect(items[0]).toHaveFocus();
    expect(items[1]).toHaveAttribute("aria-current", "page");
    expect(items.filter((item) => item.hasAttribute("aria-current"))).toHaveLength(1);
    expect(within(menu).getByText("GS")).toHaveClass("rounded-full");
    expect(within(menu).getByText("gabriel@example.test")).toHaveClass("truncate");
    expect(menu).toHaveClass("max-w-[calc(100vw-2rem)]");
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
    for (const item of items) expect(item).toHaveClass("min-h-11", "hover:bg-primary-tint", "focus-visible:bg-primary-tint");
    await user.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    await user.keyboard("{End}");
    expect(items[4]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(items[0]).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(trigger.closest("details")).not.toHaveAttribute("open");
  });

  it("does not select an account link on the marketplace and closes on outside click", async () => {
    render(<CustomerMarketplaceHeader accountLabel="customer@example.test" />);
    fireEvent.click(screen.getByLabelText("Open customer account menu"));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").every((item) => !item.hasAttribute("aria-current"))).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(screen.getByLabelText("Open customer account menu").closest("details")).not.toHaveAttribute("open");
  });
  it("renders accessible marketplace navigation with separate search and planner", () => {
    query = new URLSearchParams("service=catering");

    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        authReturnTo="/customer/providers?service=catering"
      />,
    );

    expect(screen.getByRole("link", {name: "FEASTA home"}))
      .toHaveAttribute("href", "/customer/providers");

    expect(screen.getByRole("img", {name: "Feasta"}))
      .toHaveAttribute("src", expect.stringContaining("feasta_logo.svg"));

    const nav = screen.getByRole("navigation", {name: "Marketplace sections"});

    expect(nav).toHaveClass("justify-center");

    expect(within(nav).getByRole("link", {name: "Event Services"}))
      .toHaveAttribute("aria-current", "page");

    expect(within(nav).getByRole("link", {name: "Packages"}))
      .toHaveAttribute("href", "/customer/packages");

    expect(within(nav).getByRole("button", {name: "Plan your event"}))
      .toHaveAttribute("aria-expanded", "false");

    expect(screen.getByRole("button", {name: "Search providers"}))
      .toHaveAttribute("aria-controls", "marketplace-provider-search");

    fireEvent.click(screen.getByRole("button", {name: "Sign up"}));

    expect(screen.getByRole("dialog", {name: "Customer login"}))
      .toHaveAttribute("data-mode", "register");

    fireEvent.click(screen.getByRole("button", {name: "Log in"}));

    expect(screen.getByRole("dialog", {name: "Customer login"}))
      .toHaveAttribute("data-return-to", "/customer/providers?service=catering");
  });
  it("opens and closes the updated planner and independent provider search", () => {
    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
      />,
    );

    const nav = screen.getByRole("navigation", {name: "Marketplace sections"});

    const searchForm = document.getElementById("marketplace-provider-search");

    expect(searchForm).toHaveAttribute("inert");

    fireEvent.click(within(nav).getByRole("button", {name: "Plan your event"}));

    const finder = screen.getByRole("form", {name: "Event Finder"});

    expect(finder).toBeVisible();

    expect(within(finder).getByRole("heading", {name: "Plan your event"}))
      .toBeVisible();

    fireEvent.click(
      within(nav).getByRole("button", {name: "Plan your event, close planner"}),
    );

    expect(screen.queryByRole("form", {name: "Event Finder"}))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {name: "Search providers"}));

    expect(screen.getByRole("search", {name: "Marketplace provider search"}))
      .toBeVisible();

    expect(searchForm).not.toHaveAttribute("inert");

    const closeSearch = screen.getByRole("button", {name: "Close provider search"});
    expect(closeSearch.className).toMatch(/ml-auto/);
    expect(closeSearch.className).toMatch(/z-20/);

    fireEvent.click(closeSearch);

    expect(screen.queryByRole("search", {name: "Marketplace provider search"}))
      .not.toBeInTheDocument();

    expect(searchForm).toHaveAttribute("inert");
  });
  it("opens with the keyboard, exposes labeled fields, and closes on Escape with focus returned", async () => {
    const user = userEvent.setup();
    render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    const trigger = screen.getByRole("button", {name: "Plan your event"});
    trigger.focus();
    await user.keyboard("{Enter}");
    const finder = screen.getByRole("form", {name: "Event Finder"});
    expect(finder).toBeVisible();
    expect(within(finder).getByRole("heading", {name: "Plan your event"})).toBeVisible();
    expect(within(finder).getByRole("heading", {name: "What are you celebrating?"})).toBeVisible();
    expect(within(finder).getByRole("heading", {name: "Where is your event?"})).toBeVisible();
    expect(within(finder).getByRole("heading", {name: "Event schedule"})).toBeVisible();
    expect(within(finder).getByRole("heading", {name: "Budget range"})).toBeVisible();
    expect(within(finder).getByRole("heading", {name: "Services needed"})).toBeVisible();
    expect(within(finder).getByLabelText("Number of guests")).toHaveAttribute("type", "number");
    expect(within(finder).getByLabelText("Start time")).toHaveAttribute("type", "time");
    expect(within(finder).getByLabelText("End time")).toHaveAttribute("type", "time");
    expect(within(finder).getByLabelText(/^Maximum budget \(/u)).toHaveAttribute("type", "number");
    expect(within(finder).getByLabelText(/^Starting budget \(/u)).toHaveValue(null);
    expect(within(finder).getByLabelText(/^Maximum budget \(/u)).toHaveValue(null);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(within(finder).queryByLabelText("Service Type")).not.toBeInTheDocument();
    expect(within(finder).getByRole("checkbox", {name: "Select All"})).toBeChecked();
    expect(within(finder).getByRole("combobox", {name: "Location"})).toHaveAttribute("placeholder", "Enter where your event will take place");
    expect(within(finder).getByRole("button", {name: "Choose on map"})).toHaveAttribute("aria-expanded", "false");
    expect(within(finder).getByLabelText("Event Date")).toHaveAttribute("type", "date");
    expect(within(finder).getByText("Select event date")).toBeVisible();
    expect(within(finder).queryByRole("combobox", {name: "Type of Service"})).not.toBeInTheDocument();
    const eventType = within(finder).getByRole("combobox", {name: "Event type"});
    eventType.focus();
    expect(eventType).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("form", {name: "Event Finder"})).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
  });

  it("opens the existing map picker for the event location", () => {
    render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    fireEvent.click(screen.getByRole("button", {name: "Choose on map"}));
    expect(screen.getByRole("button", {name: "Close map"})).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Adjust event location map")).toBeVisible();
    expect(screen.getByRole("button", {name: "Locate me"})).toBeVisible();
    expect(screen.getByRole("button", {name: "Confirm this location"})).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name: "Cancel"}));
    expect(screen.queryByLabelText("Adjust event location map")).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Choose on map"})).toHaveAttribute("aria-expanded", "false");
  });

  it.each(["guest", "customer"] as const)("hydrates deterministic %s header markup without attribute warnings", async (account) => {
    query = new URLSearchParams("category=photographer&eventDate=2099-09-10");
    const tree = account === "guest"
      ? <PublicProviderMarketplaceShell authReturnTo="/customer/providers" serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}><p>Marketplace</p></PublicProviderMarketplaceShell>
      : <CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} accountLabel="customer-account" accountFirstName="Gabriel" accountLastName="Santos" />;
    const markup = renderToString(tree);
    expect(renderToString(tree)).toBe(markup);
    const container = document.createElement("div");
    container.innerHTML = markup;
    document.body.appendChild(container);
    const guestMarkup = account === "guest"
      ? within(container).getByRole("navigation", {name: "Guest marketplace account"}).outerHTML
      : null;
    const errors = vi.spyOn(console, "error");
    const warnings = vi.spyOn(console, "warn");
    const onRecoverableError = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => { root = hydrateRoot(container, tree, {onRecoverableError}); });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      expect(warnings).not.toHaveBeenCalled();
      if (guestMarkup) {
        expect(within(container).getByRole("navigation", {name: "Guest marketplace account"}).outerHTML).toBe(guestMarkup);
      } else {
        expect(within(container).getByLabelText("Open customer account menu")).toBeVisible();
      }
      expect(within(container).getByRole("button", {name: "Plan your event"})).toHaveAttribute("aria-expanded", "false");
      expect(within(container).queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      await act(async () => root?.unmount());
      container.remove();
      errors.mockRestore();
      warnings.mockRestore();
    }
  });

  it("uses the real category catalog and preserves drafts when toggled closed", () => {
    query = new URLSearchParams("category=photographer");
    render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    expect(screen.getByRole("checkbox", {name: "Photography"})).toBeChecked();
    expect(screen.getByRole("checkbox", {name: "Select All"})).not.toBeChecked();

    for (const option of TEST_SERVICE_CATEGORY_OPTIONS) {
      expect(screen.getByRole("checkbox", {name: option.name})).toBeInTheDocument();
    }
    expect(screen.getByRole("link", {name: "Event Services"})).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("checkbox", {name: "Venue Provider"}));
    fireEvent.click(screen.getByRole("button", {name: "Plan your event, close planner"}));
    expect(screen.queryByRole("search", {name: "Event Finder"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    expect(screen.getByRole("checkbox", {name: "Venue Provider"})).toBeChecked();
  });

  it("allows Select All to check and uncheck every category", () => {
    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {name: "Plan your event"}),
    );

    const selectAll = screen.getByRole("checkbox", {
      name: "Select All",
    });

    expect(selectAll).toBeChecked();

    // Clicking Select All again must uncheck everything.
    fireEvent.click(selectAll);

    expect(selectAll).not.toBeChecked();

    for (const option of TEST_SERVICE_CATEGORY_OPTIONS) {
      expect(
        screen.getByRole("checkbox", {name: option.name}),
      ).not.toBeChecked();
    }

    expect(
      screen.getByRole("button", {name: "Find Services"}),
    ).toBeDisabled();

    expect(
      screen.getByText("Select at least one service before searching."),
    ).toBeVisible();

    // Choosing an individual category enables searching.
    fireEvent.click(
      screen.getByRole("checkbox", {name: "Photography"}),
    );

    expect(
      screen.getByRole("checkbox", {name: "Photography"}),
    ).toBeChecked();

    expect(
      screen.getByRole("button", {name: "Find Services"}),
    ).toBeEnabled();

    // Unchecking the last category leaves nothing selected.
    fireEvent.click(
      screen.getByRole("checkbox", {name: "Photography"}),
    );

    expect(
      screen.getByRole("checkbox", {name: "Photography"}),
    ).not.toBeChecked();

    expect(
      screen.getByRole("button", {name: "Find Services"}),
    ).toBeDisabled();

    // Select All restores every category.
    fireEvent.click(selectAll);

    expect(selectAll).toBeChecked();

    for (const option of TEST_SERVICE_CATEGORY_OPTIONS) {
      expect(
        screen.getByRole("checkbox", {name: option.name}),
      ).toBeChecked();
    }

    expect(
      screen.getByRole("button", {name: "Find Services"}),
    ).toBeEnabled();
  });
  it("Select All checks every service category", () => {
    query = new URLSearchParams("category=photographer");

    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {name: "Plan your event"}),
    );

    expect(
      screen.getByRole("checkbox", {name: "Photography"}),
    ).toBeChecked();

    fireEvent.click(
      screen.getByRole("checkbox", {name: "Select All"}),
    );

    expect(
      screen.getByRole("checkbox", {name: "Select All"}),
    ).toBeChecked();

    for (const option of TEST_SERVICE_CATEGORY_OPTIONS) {
      expect(
        screen.getByRole("checkbox", {name: option.name}),
      ).toBeChecked();
    }

    fireEvent.click(
      screen.getByRole("button", {name: "Find Services"}),
    );

    expect(mocks.push).toHaveBeenLastCalledWith(
      "/customer/providers",
    );
  });
  it("submits canonical category and date state, preserves existing filters, and resets pagination", () => {
    query = new URLSearchParams("q=flowers&service=addon&cursor=old_page&eventType=wedding&guestCount=50");
    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        occasionOptions={[{id: "wedding", label: "Wedding"}]}
      />,
    );
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    fireEvent.change(screen.getByLabelText("Event Date"), {target: {value: "2099-09-10"}});
    fireEvent.click(screen.getByRole("checkbox", {name: "Select All"}));
    fireEvent.click(screen.getByRole("checkbox", {name: "Photography"}));
    fireEvent.click(screen.getByRole("button", {name: "Find Services"}));
    const url = new URL(mocks.push.mock.calls[0][0], "https://feasta.test");
    expect(url.pathname).toBe("/customer/providers");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "flowers", service: "addon", category: "photographer", eventType: "wedding", guestCount: "50", eventDate: "2099-09-10",
    });
    expect(url.searchParams.has("eventTime")).toBe(false);
    expect(screen.queryByRole("search", {name: "Event Finder"})).not.toBeInTheDocument();
  });

  it("reuses real venue selection and clears it without retaining stale URL coordinates", async () => {
    mocks.searchEventVenues.mockResolvedValue([{
      placeId: "ChIJ_superdome1234", mainText: "Ormoc City Superdome", secondaryText: "Ormoc City, Leyte", fullAddress: "Superdome, Ormoc City, Leyte",
    }]);
    mocks.getEventVenueDetails.mockResolvedValue({address: "Superdome, Ormoc City, Leyte", city: "Ormoc City", province: "Leyte", latitude: 11.005, longitude: 124.608});
    const view = render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    fireEvent.change(screen.getByRole("combobox", {name: "Location"}), {target: {value: "Superdome"}});
    fireEvent.click(await screen.findByRole("option", {name: /Ormoc City Superdome/}));
    await waitFor(() => expect(screen.getByText(/Event venue selected:/)).toBeVisible());
    fireEvent.click(screen.getByRole("button", {name: "Find Services"}));
    query = new URL(mocks.push.mock.calls[0][0], "https://feasta.test").searchParams;
    expect(query.get("eventVenuePlaceId")).toBe("ChIJ_superdome1234");
    expect(query.get("eventVenueLat")).toBe("11.005");
    expect(query.get("eventVenueLng")).toBe("124.608");
    view.rerender(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    expect(screen.getByRole("combobox", {name: "Location"})).toHaveValue("Superdome, Ormoc City, Leyte");
    fireEvent.click(screen.getByRole("button", {name: "Clear event venue"}));
    fireEvent.click(screen.getByRole("button", {name: "Find Services"}));
    expect(mocks.push).toHaveBeenLastCalledWith("/customer/providers");
  });

  it("preserves an existing complete availability context when the date changes", () => {
    query = new URLSearchParams("eventDate=2099-09-10&eventTime=18%3A00&eventEndTime=22%3A00&guestCount=100&category=photographer");
    render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    expect(screen.getByLabelText("Event Date")).toHaveValue("2099-09-10");
    fireEvent.change(screen.getByLabelText("Event Date"), {target: {value: "2099-09-11"}});
    fireEvent.click(screen.getByRole("button", {name: "Find Services"}));
    const url = new URL(mocks.push.mock.calls[0][0], "https://feasta.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({eventDate: "2099-09-11", eventTime: "18:00", eventEndTime: "22:00", guestCount: "100", category: "photographer"});
  });

  it("preserves the existing keyword and provider type when planning services", () => {
    query = new URLSearchParams("q=garden+venue&service=addon");

    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {name: "Plan your event"}),
    );

    expect(screen.queryByText("More filters")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", {name: "Provider Type"}))
      .not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", {name: "Select All"}),
    );

    fireEvent.click(
      screen.getByRole("checkbox", {name: "Venue Provider"}),
    );

    fireEvent.click(
      screen.getByRole("button", {name: "Find Services"}),
    );

    expect(mocks.push).toHaveBeenCalledTimes(1);

    const url = new URL(
      mocks.push.mock.calls[0][0],
      "https://feasta.test",
    );

    expect(url.pathname).toBe("/customer/providers");
    expect(url.searchParams.get("q")).toBe("garden venue");
    expect(url.searchParams.get("service")).toBe("addon");
    expect(url.searchParams.get("category")).toBe("venue_provider");
    expect(url.searchParams.has("cursor")).toBe(false);
  });
  it("preserves planning context and current filters while resetting pagination", () => {
    query = new URLSearchParams("q=garden&service=addon&category=venue_provider&cursor=old&eventDate=2099-09-10&eventTime=18%3A00&eventEndTime=22%3A00&guestCount=100");
    render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    fireEvent.click(screen.getByRole("button", {name: "Find Services"}));
    const url = new URL(mocks.push.mock.calls[0][0], "https://feasta.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: "garden",
      service: "addon",
      category: "venue_provider",
      eventDate: "2099-09-10",
      eventTime: "18:00",
      eventEndTime: "22:00",
      guestCount: "100",
    });
    expect(url.searchParams.has("cursor")).toBe(false);
  });

  it("keeps provider keyword search separate and removes stale pagination", () => {
    query = new URLSearchParams(
      "q=old&service=addon&category=venue_provider&cursor=stale",
    );

    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {name: "Search providers"}),
    );

    const form = screen.getByRole("search", {
      name: "Marketplace provider search",
    }) as HTMLFormElement;

    expect(form).toBeVisible();
    expect(form.action).toContain("/customer/providers");
    expect(form.method.toLowerCase()).toBe("get");

    const keyword = within(form).getByRole("searchbox", {
      name: "Search by provider or service name",
    });

    expect(keyword).toHaveAttribute("minlength", "2");
    expect(keyword).toHaveAttribute("maxlength", "80");
    expect(keyword).toHaveValue("old");

    fireEvent.change(keyword, {
      target: {value: "garden venue"},
    });

    const values = new FormData(form);

    expect(values.get("q")).toBe("garden venue");
    expect(values.get("service")).toBe("addon");
    expect(values.get("category")).toBe("venue_provider");
    expect(values.has("cursor")).toBe(false);

    expect(
      within(form).getByRole("button", {name: "Search"}),
    ).toBeVisible();

    fireEvent.keyDown(form, {key: "Escape"});

    expect(
      screen.getByRole("button", {name: "Search providers"}),
    ).toHaveFocus();
  });

  it("submits event planning without delayed keyword navigation", () => {
    vi.useFakeTimers();

    try {
      render(
        <EventFinder
          query="q=garden&service=addon&category=venue_provider&cursor=old&eventDate=2099-09-10&eventTime=18%3A00&eventEndTime=22%3A00&guestCount=100"
          onFind={() => {}}
          serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        />,
      );

      expect(
        screen.queryByRole("searchbox", {
          name: "Search providers or services",
        }),
      ).not.toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("button", {name: "Find Services"}),
      );

      act(() => vi.advanceTimersByTime(1000));

      expect(mocks.push).toHaveBeenCalledTimes(1);
      expect(mocks.replace).not.toHaveBeenCalled();

      const url = new URL(
        mocks.push.mock.calls[0][0],
        "https://feasta.test",
      );

      expect(url.searchParams.has("cursor")).toBe(false);
      expect(url.searchParams.get("q")).toBe("garden");
      expect(url.searchParams.get("service")).toBe("addon");
      expect(url.searchParams.get("category")).toBe("venue_provider");
      expect(url.searchParams.get("eventTime")).toBe("18:00");
      expect(url.searchParams.get("eventEndTime")).toBe("22:00");
      expect(url.searchParams.get("guestCount")).toBe("100");
    } finally {
      vi.useRealTimers();
    }
  });
  it("resets disclosure and defaults after route or URL navigation", () => {
    const view = render(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    query = new URLSearchParams("category=venue_provider&eventDate=2099-09-12");
    view.rerender(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    expect(screen.queryByRole("search", {name: "Event Finder"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
    expect(screen.getByRole("checkbox", {name: "Venue Provider"})).toBeChecked();
    expect(screen.getByLabelText("Event Date")).toHaveValue("2099-09-12");
    pathname = "/customer/packages";
    query = new URLSearchParams();
    view.rerender(<CustomerMarketplaceHeader serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS} />);
    expect(screen.getByRole("link", {name: "Packages"})).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("search", {name: "Event Finder"})).not.toBeInTheDocument();
  });

  it("uses trusted profile names, keeps utility favorites, and avoids duplicate menu destinations", () => {
    render(
      <CustomerMarketplaceHeader
        accountLabel="customer-account"
        accountFirstName="Sophia"
        accountLastName="Ranalan"
        accountEmail="sophiaranalan16@gmail.com"
      />,
    );

    expect(screen.getByText("Sophia")).toBeVisible();
    const accountSummary = screen.getByLabelText("Open customer account menu");
    fireEvent.click(accountSummary);
    expect(screen.getByText("Sophia R.")).toBeVisible();
    expect(screen.getByText("sophiaranalan16@gmail.com")).toBeVisible();
    expect(screen.queryByRole("link", {name: "Favorites"})).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", {name: "Account Settings"}))
      .toHaveAttribute("href", "/customer/account");
    expect(screen.getByRole("menuitem", {name: "My Bookings"}))
      .toHaveAttribute("href", "/customer/bookings");
    expect(screen.getByRole("menuitem", {name: "Favorites"}))
      .toHaveAttribute("href", "/customer/favorites");
    expect(screen.getByRole("menuitem", {name: "Messages"}))
      .toHaveAttribute("href", "/customer/messages");
    const menuItems = screen.getAllByRole("menuitem");
    const bookingsIndex = menuItems.indexOf(screen.getByRole("menuitem", {name: "My Bookings"}));
    expect(menuItems.indexOf(screen.getByRole("menuitem", {name: "Favorites"})))
      .toBe(bookingsIndex + 2);
    expect(menuItems.indexOf(screen.getByRole("menuitem", {name: "Messages"})))
      .toBe(bookingsIndex + 1);
    expect(screen.getByRole("menuitem", {name: "Sign Out"})).toBeInTheDocument();
    expect(screen.getByRole("link", {name: "Notifications"}))
      .toHaveAttribute("href", "/customer/notifications");
    expect(screen.getByLabelText("Open customer account menu")).not.toHaveTextContent(
      "sophiaranalan16@gmail.com",
    );
    accountSummary.focus();
    fireEvent.keyDown(accountSummary, {key: "Escape"});
    expect(accountSummary.closest("details")).not.toHaveAttribute("open");
    expect(accountSummary).toHaveFocus();
  });

  it("derives profile identity through the trusted customer layout instead of hardcoding it", () => {
    const layout = readFileSync(join(process.cwd(), "src/app/customer/layout.tsx"), "utf8");
    const header = readFileSync(join(
      process.cwd(),
      "src/components/customer/layout/customer-marketplace-header.tsx",
    ), "utf8");
    expect(layout).toContain("loadAccountManagementProfile");
    expect(layout).toContain("accountFirstName: profile?.firstName");
    expect(header).not.toContain("Sophia");
  });

  it("marks Packages active and keeps public and authenticated shells responsive", () => {
    pathname = "/customer/packages/package_12345678";
    const {rerender} = render(
      <PublicProviderMarketplaceShell authReturnTo="/customer/packages">
        <p>Public marketplace content</p>
      </PublicProviderMarketplaceShell>,
    );

    expect(screen.getByRole("link", {name: "Packages"}))
      .toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Public marketplace content")).toBeVisible();

    rerender(
      <CustomerMarketplaceShell accountLabel="customer@example.test">
        <p>Authenticated marketplace content</p>
      </CustomerMarketplaceShell>,
    );
    expect(screen.getByText("Authenticated marketplace content")).toBeVisible();
    const mobileNavigation = screen.getByRole("navigation", {name: "Customer mobile navigation"});
    expect(within(mobileNavigation).queryByRole("link", {name: "Home"}))
      .not.toBeInTheDocument();
    expect(within(mobileNavigation).getByRole("link", {name: "Event Services"}))
      .toHaveAttribute("href", "/customer/providers");
    expect(within(mobileNavigation).getByRole("link", {name: "Packages"}))
      .toHaveAttribute("href", "/customer/packages");
    expect(within(mobileNavigation).getByRole("link", {name: "Bookings"}))
      .toHaveAttribute("href", "/customer/bookings");
    expect(within(mobileNavigation).getByRole("link", {name: "Favorites"}))
      .toHaveAttribute("href", "/customer/favorites");
  });

  it("sticks provider industries below the measured header in both event-finder states", () => {
    const heights = {header: 96};
    const notifications: Array<() => void> = [];
    const rect = (height: number): DOMRect => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: height,
      width: 0,
      height,
      toJSON() {
        return {};
      },
    });
    const rectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        return rect(this.tagName === "HEADER" ? heights.header : 0);
      });

    class HeaderResizeObserver {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() {
        const notify = () => this.callback([], this as unknown as ResizeObserver);
        notifications.push(notify);
        notify();
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", HeaderResizeObserver);

    try {
      render(
        <PublicProviderMarketplaceShell
          authReturnTo="/customer/providers"
          serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        >
          <ProviderIndustrySelector
            filters={{
              search: "",
              serviceType: "all",
              category: "all",
              cursor: null,
            }}
            serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
          />
        </PublicProviderMarketplaceShell>,
      );

      const shell = document.querySelector<HTMLElement>(
        "[data-public-provider-marketplace-shell]",
      );
      expect(shell).not.toBeNull();
      expect(shell).toHaveStyle({"--feasta-marketplace-header-height": "96px"});
      const industries = screen.getByRole("navigation", {name: "Provider industries"});
      expect(industries).toHaveClass("sticky");
      expect(industries).toHaveStyle({
        top: "var(--feasta-marketplace-header-height, 0px)",
      });
      expect(industries.className).not.toContain("4.75rem");
      expect(screen.getByRole("link", {name: "All services"})).toHaveAttribute("aria-current", "page");

      fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));
      expect(screen.getByRole("button", {name: "Plan your event, close planner"}))
        .toHaveAttribute("aria-expanded", "true");
      heights.header = 247.2;
      act(() => {
        for (const notify of notifications) notify();
      });
      expect(shell).toHaveStyle({"--feasta-marketplace-header-height": "248px"});
      expect(screen.getByRole("navigation", {name: "Provider industries"}))
        .toHaveStyle({top: "var(--feasta-marketplace-header-height, 0px)"});
    } finally {
      rectSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it("renders a newly approved occasion in Event Finder", () => {
    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        occasionOptions={[
          {id: "birthday", label: "Birthday"},
          {id: "baby_shower", label: "Baby Shower"},
        ]}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));

    const selector = screen.getByRole("combobox", {name: "Event type"});

    expect(within(selector).getByRole("option", {name: "Baby Shower"}))
      .toHaveValue("baby_shower");

    fireEvent.change(selector, {target: {value: "baby_shower"}});
    fireEvent.click(screen.getByRole("button", {name: "Find Services"}));

    const url = new URL(mocks.push.mock.calls[0][0], "https://feasta.test");
    expect(url.searchParams.get("eventType")).toBe("baby_shower");
  });

  it("does not select an unknown occasion from the URL", () => {
    query = new URLSearchParams("eventType=unapproved_occasion");

    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        occasionOptions={[{id: "birthday", label: "Birthday"}]}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));

    const selector = screen.getByRole("combobox", {name: "Event type"});

    expect(selector).toHaveValue("");
    expect(within(selector).queryByRole("option", {name: "Unapproved Occasion"}))
      .not.toBeInTheDocument();
  });

  it("keeps the occasion selector empty when the verified catalog has no options", () => {
    render(
      <CustomerMarketplaceHeader
        serviceCategoryOptions={TEST_SERVICE_CATEGORY_OPTIONS}
        occasionOptions={[]}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Plan your event"}));

    const selector = screen.getByRole("combobox", {name: "Event type"});

    expect(selector).toHaveValue("");
    expect(within(selector).getAllByRole("option")).toHaveLength(1);
    expect(within(selector).getByRole("option", {name: "Choose your occasion"}))
      .toHaveValue("");
  });
});
