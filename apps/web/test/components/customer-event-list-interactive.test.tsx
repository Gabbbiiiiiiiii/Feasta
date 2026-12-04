import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {DropOffQuantityStepper} from "@/components/customer/event-list/drop-off-quantity-stepper";
import {EventListDateCheckDialog} from "@/components/customer/event-list/event-list-date-check-dialog";
import {
  EventListDrawerCardSkeleton,
  EventListDrawerItemRowSkeleton,
  EventListReviewCardSkeleton,
  EventListReviewItemSkeleton,
} from "@/components/customer/event-list/event-list-deleting-skeleton";
import {EventListPlanBar} from "@/components/customer/event-list/event-list-plan-bar";
import type {
  CustomerEventListConfiguration,
  CustomerPackageEventListItem,
} from "@/lib/customer/event-list/customer-event-list";
import {
  activeEventListPlan,
  canAdjustDropOffOrderQuantity,
  dropOffOrderLimitForConfiguration,
  effectiveDropOffOrderQuantity,
  recalculateDropOffConfiguration,
} from "@/lib/customer/event-list/event-list-interactive-helpers";
import * as readinessModule from "@/lib/customer/event-list/event-list-provider-readiness";

function dropOffConfig(
  overrides: Partial<CustomerEventListConfiguration> = {},
): CustomerEventListConfiguration {
  return {
    serviceTier: "drop_off",
    orderQuantity: 1,
    event: {
      eventType: "birthday",
      eventDate: "2030-12-01",
      eventTime: "17:50",
      eventEndTime: "18:50",
      guestCount: 20,
      eventLocation: "Ormoc City",
      eventAddress: "Brgy. Cogon, Ormoc City",
      specialRequest: "",
    },
    selectedFoods: [],
    selectedDecorations: [],
    selectedFurniture: [],
    selectedEventServices: [],
    willArrangeOwnAddOns: false,
    customerArrangedAddOnsNote: "",
    estimatedTotal: 5100,
    pricingContext: {
      currency: "PHP",
      pricingModel: "per_bundle",
      displayedServicePrice: 5100,
      maxDropOffOrderQuantity: 3,
    },
    ...overrides,
  };
}

describe("Drop-Off quantity domain helpers", () => {
  it("enables quantity adjustment ONLY for Drop-Off packages with limit > 1", () => {
    expect(canAdjustDropOffOrderQuantity(dropOffConfig())).toBe(true);
    expect(dropOffOrderLimitForConfiguration(dropOffConfig())).toBe(3);

    expect(
      canAdjustDropOffOrderQuantity(
        dropOffConfig({serviceTier: "buffet_setup"}),
      ),
    ).toBe(false);
    expect(
      canAdjustDropOffOrderQuantity(
        dropOffConfig({serviceTier: "full_service"}),
      ),
    ).toBe(false);
    expect(
      canAdjustDropOffOrderQuantity(
        dropOffConfig({
          pricingContext: {
            currency: "PHP",
            pricingModel: "per_pax",
            displayedServicePrice: 300,
            maxDropOffOrderQuantity: 5,
          },
        }),
      ),
    ).toBe(false);
    expect(
      canAdjustDropOffOrderQuantity(
        dropOffConfig({
          pricingContext: {
            currency: "PHP",
            pricingModel: "per_bundle",
            displayedServicePrice: 5100,
            maxDropOffOrderQuantity: 1,
          },
        }),
      ),
    ).toBe(false);
  });

  it("recalculates Drop-Off subtotal cleanly and rejects quantities above provider threshold", () => {
    const base = dropOffConfig();
    const updated = recalculateDropOffConfiguration(base, 3);
    expect(updated?.orderQuantity).toBe(3);
    expect(updated?.estimatedTotal).toBe(15300);
    expect(effectiveDropOffOrderQuantity(updated)).toBe(3);

    expect(recalculateDropOffConfiguration(base, 4)).toBeNull();
    expect(recalculateDropOffConfiguration(base, 0)).toBeNull();
  });

  it("detects active shared plan and date mismatches", () => {
    const itemA: CustomerPackageEventListItem = {
      type: "package",
      packageId: "pkg_a",
      providerId: "prov_a",
      packageName: "Lechon Belly Package",
      providerName: "bagong business",
      price: 5100,
      imageUrl: null,
      packageHref: "/customer/packages/pkg_a",
      configuration: dropOffConfig(),
    };
    const itemB: CustomerPackageEventListItem = {
      ...itemA,
      packageId: "pkg_b",
      providerId: "prov_b",
      providerName: "SB",
      configuration: dropOffConfig({
        event: {...dropOffConfig().event, eventDate: "2030-12-08"},
      }),
    };

    const aligned = activeEventListPlan([itemA], null);
    expect(aligned?.eventDate).toBe("2030-12-01");
    expect(aligned?.hasDateMismatch).toBe(false);

    const mismatched = activeEventListPlan([itemA, itemB], null);
    expect(mismatched?.hasDateMismatch).toBe(true);
    expect(mismatched?.distinctDates).toEqual(["2030-12-01", "2030-12-08"]);
  });
});

describe("DropOffQuantityStepper", () => {
  it("shows provider max threshold and disables + with notice at threshold", () => {
    const onChange = vi.fn();
    const {rerender} = render(
      <DropOffQuantityStepper
        quantity={1}
        maxQuantity={3}
        packageName="Lechon Belly Package"
        onChange={onChange}
      />,
    );

    expect(screen.getByText(/Drop-Off · Max 3 per order/i)).toBeTruthy();
    const minus = screen.getByRole("button", {
      name: /Decrease quantity for Lechon Belly Package/i,
    });
    const plus = screen.getByRole("button", {
      name: /Increase quantity for Lechon Belly Package/i,
    });
    expect(minus.hasAttribute("disabled")).toBe(true);
    expect(plus.hasAttribute("disabled")).toBe(false);

    fireEvent.click(plus);
    expect(onChange).toHaveBeenCalledWith(2);

    rerender(
      <DropOffQuantityStepper
        quantity={3}
        maxQuantity={3}
        packageName="Lechon Belly Package"
        onChange={onChange}
      />,
    );
    expect(
      screen
        .getByRole("button", {name: /Increase quantity for Lechon Belly Package/i})
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(screen.getByText(/Max 3 packages per order reached\./i)).toBeTruthy();
  });
});

describe("EventListDateCheckDialog & EventListPlanBar", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const basePlan = {
    eventDate: "2030-12-01",
    eventTime: "17:50",
    eventLocation: "Ormoc City",
    hasDateMismatch: false,
    distinctDates: ["2030-12-01"],
    configuredProviders: [
      {
        providerId: "prov_sb",
        providerName: "SB",
        packageId: "pkg_sb",
        eventDate: "2030-12-01",
        eventLocation: "Ormoc City",
      },
    ],
  };

  it("allows adding on Same date or Different date without Book separately or overwriting existing dates", async () => {
    vi.spyOn(readinessModule, "checkProviderEventDateReadiness").mockResolvedValue({
      providerId: "prov_new",
      eventDate: "2030-12-01",
      status: "available",
      available: true,
      areaCovered: true,
      label: "Available · Serves Ormoc City",
      detail: "bagong business is open on this date and serves your event area.",
    });

    const onConfirmAdd = vi.fn().mockResolvedValue(undefined);

    render(
      <EventListDateCheckDialog
        open
        onOpenChange={() => {}}
        targetProviderId="prov_new"
        targetProviderName="bagong business"
        targetPackageId="pkg_lechon"
        targetPackageName="Lechon Belly Package"
        activePlan={basePlan}
        onConfirmAdd={onConfirmAdd}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Available · Serves Ormoc City/i)).toBeTruthy();
    });

    const addButton = screen.getByRole("button", {name: /Add to Event List/i});
    expect(addButton.hasAttribute("disabled")).toBe(false);

    // Selecting Different date keeps Add enabled and hides Book separately
    fireEvent.click(screen.getByRole("radio", {name: /Different date/i}));
    expect(addButton.hasAttribute("disabled")).toBe(false);
    expect(screen.queryByText(/Book separately/i)).toBeNull();
    expect(screen.queryByText(/Continue booking separately/i)).toBeNull();

    // Clicking Add under Different date proceeds without overwriting existing dates
    fireEvent.click(addButton);
    await waitFor(() => {
      expect(onConfirmAdd).toHaveBeenCalledWith(null);
    });
  });

  it("disables Same date automatically when target provider is out of coverage", async () => {
    vi.spyOn(readinessModule, "checkProviderEventDateReadiness").mockResolvedValue({
      providerId: "prov_far",
      eventDate: "2030-12-01",
      status: "out_of_coverage",
      available: false,
      areaCovered: false,
      label: "Outside Far Caterer's service area",
      detail: "Far Caterer does not serve Ormoc City, Leyte.",
    });

    render(
      <EventListDateCheckDialog
        open
        onOpenChange={() => {}}
        targetProviderId="prov_far"
        targetProviderName="Far Caterer"
        targetPackageId="pkg_far"
        targetPackageName="Far Package"
        activePlan={basePlan}
        onConfirmAdd={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Outside Far Caterer's service area/i)).toBeTruthy();
    });
    expect(
      screen.getByRole("radio", {name: /Same date/i}).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      (screen.getByRole("radio", {name: /^Different date/i}) as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      screen.getByRole("button", {name: /Add to Event List/i}).hasAttribute("disabled"),
    ).toBe(false);
  });

  it("renders EventListPlanBar and toggles inline date editor", async () => {
    vi.spyOn(readinessModule, "checkProviderEventDateReadiness").mockResolvedValue({
      providerId: "prov_sb",
      eventDate: "2030-12-01",
      status: "available",
      available: true,
      areaCovered: true,
      label: "Available · Serves Ormoc City",
      detail: "SB is open.",
    });

    render(
      <EventListPlanBar
        plan={basePlan}
        onRescheduleDate={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByText(/Dec 1, 2030/i)).toBeTruthy();
    expect(screen.getByText(/Ormoc City/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: /Change/i}));
    expect(screen.getByText(/Shared event date/i)).toBeTruthy();
  });

  it("renders accessible deleting skeletons for drawer and full review cards and rows", () => {
    const {rerender} = render(
      <EventListDrawerCardSkeleton label="Removing bagong business from Event List" />,
    );
    expect(screen.getByTestId("event-list-deleting-skeleton").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText(/Removing…/i)).toBeTruthy();

    rerender(<EventListDrawerItemRowSkeleton />);
    expect(screen.getByTestId("event-list-item-deleting-skeleton").getAttribute("aria-busy")).toBe("true");

    rerender(<EventListReviewCardSkeleton />);
    expect(screen.getByTestId("event-list-review-deleting-skeleton").getAttribute("aria-busy")).toBe("true");

    rerender(<EventListReviewItemSkeleton />);
    expect(screen.getByTestId("event-list-review-item-deleting-skeleton").getAttribute("aria-busy")).toBe("true");
  });
});
