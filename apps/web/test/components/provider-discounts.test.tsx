import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  createDiscount: vi.fn(),
  updateDiscount: vi.fn(),
  setStatus: vi.fn(),
  deleteDiscount: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({refresh: mocks.refresh}),
}));

vi.mock("@/lib/provider/discounts/provider-discount-client", () => ({
  createProviderDiscount: mocks.createDiscount,
  updateProviderDiscount: mocks.updateDiscount,
  setProviderDiscountStatus: mocks.setStatus,
  deleteProviderDiscount: mocks.deleteDiscount,
}));

import {ProviderDiscountsClient} from "@/app/provider/discounts/provider-discounts-client";
import {PublicPackageCard} from "@/components/customer/packages/public-package-card";
import {BookingDiscountSummary} from "@/components/shared/booking-discount-summary";
import {
  computeBookingSubtotalDiscountPreview,
  resolveOfferingPricePresentation,
} from "@/lib/customer/discovery/offering-discount-display";
import type {ProviderDiscountsWorkspace} from "@/lib/provider/discounts/provider-discount-types";
import type {PublicPackage} from "@/lib/customer/discovery/marketplace-types";

const ACTIVE_WINDOW = {
  startsAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  endsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
};

function workspaceFixture(): ProviderDiscountsWorkspace {
  return {
    providerId: "prov-001",
    providerServiceType: "both",
    discounts: [
      {
        id: "disc-xmas",
        providerId: "prov-001",
        title: "Christmas Feast Promo",
        discountType: "percentage",
        discountPercentage: 10,
        discountAmountInCentavos: null,
        startsAt: ACTIVE_WINDOW.startsAt,
        endsAt: ACTIVE_WINDOW.endsAt,
        status: "active",
        targetPackageIds: ["pkg-1"],
        targetAddonIds: [],
        maxBookings: 10,
        usedBookings: 3,
        createdAt: ACTIVE_WINDOW.startsAt,
        updatedAt: ACTIVE_WINDOW.startsAt,
        endedAt: null,
      },
    ],
    packages: [
      {
        targetType: "package",
        id: "pkg-1",
        name: "Holiday Buffet",
        pricingLabel: "₱15,000.00",
        minSubtotalInCentavos: 1_500_000,
        unitPriceInCentavos: 1_500_000,
        isPerPax: false,
        minimumGuests: 30,
        activeDiscount: {
          schemaVersion: 1,
          discountId: "disc-xmas",
          title: "Christmas Feast Promo",
          discountType: "percentage",
          discountPercentage: 10,
          discountAmountInCentavos: null,
          startsAt: ACTIVE_WINDOW.startsAt,
          endsAt: ACTIVE_WINDOW.endsAt,
          maxBookings: 10,
          usedBookings: 3,
        },
      },
      {
        targetType: "package",
        id: "pkg-2",
        name: "Family Platter",
        pricingLabel: "₱5,000.00",
        minSubtotalInCentavos: 500_000,
        unitPriceInCentavos: 500_000,
        isPerPax: false,
        minimumGuests: 15,
        activeDiscount: null,
      },
    ],
    addons: [
      {
        targetType: "addon",
        id: "addon-1",
        name: "Event Photography",
        pricingLabel: "₱8,000.00",
        minSubtotalInCentavos: 800_000,
        unitPriceInCentavos: 800_000,
        isPerPax: false,
        minimumGuests: null,
        activeDiscount: null,
      },
    ],
  };
}

describe("ProviderDiscountsClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders active promos, hides Delete when usedBookings > 0, and pauses through callable", async () => {
    mocks.setStatus.mockResolvedValueOnce({
      discountId: "disc-xmas",
      status: "paused",
    });

    render(<ProviderDiscountsClient workspace={workspaceFixture()} />);

    expect(screen.getByText("Christmas Feast Promo")).toBeVisible();
    expect(screen.getByText("10% OFF")).toBeVisible();
    expect(screen.getByText("3 / 10 bookings used")).toBeVisible();
    expect(
      screen.queryByRole("button", {name: /^delete$/iu}),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {name: /pause/iu}));

    await waitFor(() =>
      expect(mocks.setStatus).toHaveBeenCalledWith({
        discountId: "disc-xmas",
        action: "pause",
      }),
    );
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it("disables offerings already in another promo and submits a new discount with packages and addons", async () => {
    mocks.createDiscount.mockResolvedValueOnce({
      discountId: "disc-ny",
      status: "active",
    });

    render(<ProviderDiscountsClient workspace={workspaceFixture()} />);

    fireEvent.click(screen.getByRole("button", {name: /new discount/iu}));

    expect(screen.getByText(/In “Christmas Feast Promo”/u)).toBeVisible();
    const pkg1Checkbox = screen.getByLabelText(/Holiday Buffet/iu);
    expect(pkg1Checkbox).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^promo name$/iu), {
      target: {value: "New Year Bundle Promo"},
    });
    fireEvent.change(screen.getByLabelText(/maximum bookings/iu), {
      target: {value: "5"},
    });

    // Starts and Ends begin empty with placeholder-gray styling until set
    const startsInput = screen.getByLabelText(/starts \(manila time/iu);
    const endsInput = screen.getByLabelText(/ends \(manila time/iu);
    expect(startsInput).toHaveValue("");
    expect(endsInput).toHaveValue("");
    expect(startsInput).toHaveClass("text-placeholder");
    expect(endsInput).toHaveClass("text-placeholder");

    fireEvent.change(startsInput, {target: {value: "2026-12-15T09:00"}});
    fireEvent.change(endsInput, {target: {value: "2026-12-30T23:59"}});
    expect(startsInput).not.toHaveClass("text-placeholder");
    expect(endsInput).not.toHaveClass("text-placeholder");

    // Select all available toggles to Unselect all and back cleanly
    fireEvent.click(screen.getByRole("button", {name: /select all available \(2\)/iu}));
    expect(screen.getByLabelText(/Family Platter/iu)).toBeChecked();
    expect(screen.getByLabelText(/Event Photography/iu)).toBeChecked();
    fireEvent.click(screen.getByRole("button", {name: /^unselect all$/iu}));
    expect(screen.getByLabelText(/Family Platter/iu)).not.toBeChecked();
    expect(screen.getByLabelText(/Event Photography/iu)).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", {name: /select all available \(2\)/iu}));
    fireEvent.click(screen.getByRole("button", {name: /create discount/iu}));

    await waitFor(() => expect(mocks.createDiscount).toHaveBeenCalledTimes(1));
    expect(mocks.createDiscount.mock.calls[0][0]).toMatchObject({
      title: "New Year Bundle Promo",
      discountType: "percentage",
      discountPercentage: 10,
      discountAmountInCentavos: null,
      maxBookings: 5,
      targetPackageIds: ["pkg-2"],
      targetAddonIds: ["addon-1"],
    });
  });

  it("uses FEASTA ConfirmationDialog for Delete instead of window.confirm", async () => {
    const windowConfirmSpy = vi.spyOn(window, "confirm");
    mocks.deleteDiscount.mockResolvedValueOnce({deleted: true});

    const fixture = workspaceFixture();
    fixture.discounts = [
      {
        ...fixture.discounts[0],
        id: "disc-summer",
        title: "Summer Sale",
        usedBookings: 0,
      },
    ];

    render(<ProviderDiscountsClient workspace={fixture} />);

    fireEvent.click(screen.getByRole("button", {name: /^delete$/iu}));

    expect(windowConfirmSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByText("Delete discount?")).toBeVisible();
    expect(
      screen.getByText(
        /"Summer Sale" has no bookings yet and will be permanently removed\./u,
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: /^cancel$/iu}));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.deleteDiscount).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", {name: /^delete$/iu}));
    fireEvent.click(screen.getByRole("button", {name: /^delete discount$/iu}));

    await waitFor(() =>
      expect(mocks.deleteDiscount).toHaveBeenCalledWith("disc-summer"),
    );
    expect(mocks.refresh).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent('Deleted "Summer Sale".');
    windowConfirmSpy.mockRestore();
  });

  it("uses FEASTA ConfirmationDialog for End instead of window.confirm", async () => {
    const windowConfirmSpy = vi.spyOn(window, "confirm");
    mocks.setStatus.mockResolvedValueOnce({
      discountId: "disc-xmas",
      status: "ended",
    });

    render(<ProviderDiscountsClient workspace={workspaceFixture()} />);

    fireEvent.click(screen.getByRole("button", {name: /^end$/iu}));

    expect(windowConfirmSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByText("End discount?")).toBeVisible();
    expect(
      screen.getByText(
        /"Christmas Feast Promo" will stop applying to new bookings/u,
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        /You can activate it again or delete it later from the Ended tab\./u,
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: /^end discount$/iu}));

    await waitFor(() =>
      expect(mocks.setStatus).toHaveBeenCalledWith({
        discountId: "disc-xmas",
        action: "end",
      }),
    );
    expect(mocks.refresh).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(
      'Ended "Christmas Feast Promo".',
    );
    windowConfirmSpy.mockRestore();
  });

  it("surfaces delete errors inside FEASTA ConfirmationDialog without losing context", async () => {
    mocks.deleteDiscount.mockRejectedValueOnce(
      new Error("This discount already has bookings and cannot be deleted."),
    );

    const fixture = workspaceFixture();
    fixture.discounts = [
      {
        ...fixture.discounts[0],
        id: "disc-summer",
        title: "Summer Sale",
        usedBookings: 0,
      },
    ];

    render(<ProviderDiscountsClient workspace={fixture} />);

    fireEvent.click(screen.getByRole("button", {name: /^delete$/iu}));
    fireEvent.click(screen.getByRole("button", {name: /^delete discount$/iu}));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This discount already has bookings and cannot be deleted.",
    );
    expect(screen.getByRole("dialog")).toBeVisible();
  });

  it("allows 1-click Activate again and Delete on an ended promo even when usedBookings > 0", async () => {
    mocks.setStatus.mockResolvedValueOnce({
      discountId: "disc-ended",
      status: "active",
    });
    mocks.deleteDiscount.mockResolvedValueOnce({
      discountId: "disc-ended",
      deleted: true,
    });

    const fixture = workspaceFixture();
    fixture.discounts = [
      {
        ...fixture.discounts[0],
        id: "disc-ended",
        title: "Holiday Ended Promo",
        status: "ended",
        targetPackageIds: ["pkg-2"],
        targetAddonIds: [],
        maxBookings: 10,
        usedBookings: 4,
        endedAt: ACTIVE_WINDOW.startsAt,
      },
    ];

    render(<ProviderDiscountsClient workspace={fixture} />);

    fireEvent.click(screen.getByRole("tab", {name: /^ended$/iu}));
    expect(screen.getByText("Holiday Ended Promo")).toBeVisible();
    expect(
      screen.queryByRole("button", {name: /^edit$/iu}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: /^end$/iu}),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {name: /activate again/iu}));

    await waitFor(() =>
      expect(mocks.setStatus).toHaveBeenCalledWith({
        discountId: "disc-ended",
        action: "reactivate",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      'Activated "Holiday Ended Promo" again.',
    );

    fireEvent.click(screen.getByRole("button", {name: /^delete$/iu}));
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(
      screen.getByText(
        /The 4 existing bookings that used this promo will keep their locked discounted price\./u,
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: /^delete discount$/iu}));

    await waitFor(() =>
      expect(mocks.deleteDiscount).toHaveBeenCalledWith("disc-ended"),
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      'Deleted "Holiday Ended Promo".',
    );
  });

  it("opens guided Activate discount again modal for expired promos and sends reactivate: true", async () => {
    mocks.updateDiscount.mockResolvedValueOnce({
      discountId: "disc-expired",
      status: "active",
    });

    const pastStart = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const pastEnd = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const futureEndInput = new Date(
      Date.now() + 14 * 24 * 60 * 60 * 1000 + 8 * 60 * 60 * 1000,
    )
      .toISOString()
      .slice(0, 16);

    const fixture = workspaceFixture();
    fixture.discounts = [
      {
        ...fixture.discounts[0],
        id: "disc-expired",
        title: "Past Weekend Promo",
        status: "active",
        startsAt: pastStart,
        endsAt: pastEnd,
        targetPackageIds: ["pkg-2"],
        targetAddonIds: [],
        maxBookings: 5,
        usedBookings: 2,
      },
    ];

    render(<ProviderDiscountsClient workspace={fixture} />);

    // Expired promos expose Activate again and Delete (even with usedBookings > 0), without redundant End
    expect(screen.getByRole("button", {name: /^delete$/iu})).toBeVisible();
    expect(
      screen.queryByRole("button", {name: /^end$/iu}),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {name: /activate again/iu}));

    expect(screen.getByRole("dialog")).toBeVisible();
    expect(screen.getByText("Activate discount again")).toBeVisible();
    expect(
      screen.getByText(/end date has already passed/iu),
    ).toBeVisible();

    const submitBtn = screen.getByRole("button", {name: /^activate discount$/iu});
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/ends \(manila time/iu), {
      target: {value: futureEndInput},
    });
    expect(submitBtn).toBeEnabled();

    fireEvent.click(submitBtn);

    await waitFor(() => expect(mocks.updateDiscount).toHaveBeenCalledTimes(1));
    expect(mocks.updateDiscount.mock.calls[0][0]).toMatchObject({
      discountId: "disc-expired",
      title: "Past Weekend Promo",
      targetPackageIds: ["pkg-2"],
      reactivate: true,
    });
    expect(mocks.setStatus).not.toHaveBeenCalled();
  });

  it("enforces raising maxBookings when reactivating a limit-reached promo and deselects conflicting targets", async () => {
    mocks.updateDiscount.mockResolvedValueOnce({
      discountId: "disc-capped",
      status: "active",
    });

    const fixture = workspaceFixture();
    fixture.discounts.push({
      ...fixture.discounts[0],
      id: "disc-capped",
      title: "Early Bird Promo",
      status: "ended",
      targetPackageIds: ["pkg-1"],
      targetAddonIds: [],
      maxBookings: 5,
      usedBookings: 5,
      endedAt: ACTIVE_WINDOW.startsAt,
    });

    render(<ProviderDiscountsClient workspace={fixture} />);

    fireEvent.click(screen.getByRole("tab", {name: /^ended$/iu}));
    fireEvent.click(screen.getByRole("button", {name: /activate again/iu}));

    expect(screen.getByText("Activate discount again")).toBeVisible();
    // pkg-1 belongs to Christmas Feast Promo, so it is unchecked and disabled
    const conflictingCheckbox = screen.getByLabelText(/Holiday Buffet/iu);
    expect(conflictingCheckbox).toBeDisabled();
    expect(conflictingCheckbox).not.toBeChecked();

    // Must raise maxBookings above 5 and pick an available offering
    expect(
      screen.getByText(/Maximum bookings must be greater than 5 already used/u),
    ).toBeVisible();

    fireEvent.change(screen.getByLabelText(/maximum bookings/iu), {
      target: {value: "8"},
    });
    fireEvent.click(screen.getByLabelText(/Family Platter/iu));

    const submitBtn = screen.getByRole("button", {name: /^activate discount$/iu});
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() => expect(mocks.updateDiscount).toHaveBeenCalledTimes(1));
    expect(mocks.updateDiscount.mock.calls[0][0]).toMatchObject({
      discountId: "disc-capped",
      maxBookings: 8,
      targetPackageIds: ["pkg-2"],
      targetAddonIds: [],
      reactivate: true,
    });
  });
});

describe("Customer discount presentation & booking summary", () => {
  it("displays strikethrough original price and discounted price on PublicPackageCard", () => {
    const pkg: PublicPackage = {
      id: "pkg-1",
      providerId: "prov-001",
      providerName: "Maria's Catering",
      name: "Holiday Buffet",
      description: "Festive catering spread",
      eventType: "christmas",
      price: 15000,
      pricingModel: "per_bundle",
      imageUrl: null,
      minimumGuests: 30,
      maximumGuests: 80,
      inclusions: [],
      activeDiscount: {
        schemaVersion: 1,
        discountId: "disc-xmas",
        title: "Christmas Feast Promo",
        discountType: "percentage",
        discountPercentage: 10,
        discountAmountInCentavos: null,
        startsAt: ACTIVE_WINDOW.startsAt,
        endsAt: ACTIVE_WINDOW.endsAt,
        maxBookings: 10,
        usedBookings: 2,
      },
    };

    render(
      <PublicPackageCard
        packageRecord={pkg}
        marketplaceHref="/customer/packages"
      />,
    );

    expect(screen.getByText(/10% OFF · Christmas Feast Promo/u)).toBeVisible();
    expect(screen.getByText("₱13,500")).toBeVisible();
    expect(screen.getByText("₱15,000.00")).toBeVisible();
  });

  it("keeps per-pax unit price intact for fixed peso discounts and applies deduction once to booking subtotal", () => {
    const fixedDiscount = {
      schemaVersion: 1 as const,
      discountId: "disc-fixed",
      title: "Holiday ₱1,000 Off",
      discountType: "fixed_amount" as const,
      discountPercentage: null,
      discountAmountInCentavos: 100_000,
      startsAt: ACTIVE_WINDOW.startsAt,
      endsAt: ACTIVE_WINDOW.endsAt,
      maxBookings: null,
      usedBookings: 0,
    };

    const cardPresentation = resolveOfferingPricePresentation({
      amount: 400,
      activeDiscount: fixedDiscount,
      pricingModel: "per_pax",
    });
    expect(cardPresentation.isFixedTotalOnPerPax).toBe(true);
    expect(cardPresentation.discountedAmount).toBe(400);
    expect(cardPresentation.badgeLabel).toBe("₱1,000 OFF total");

    const subtotalPreview = computeBookingSubtotalDiscountPreview({
      originalSubtotal: 20_000, // 400/pax * 50 guests
      activeDiscount: fixedDiscount,
    });
    expect(subtotalPreview.discountAmount).toBe(1_000);
    expect(subtotalPreview.discountedSubtotal).toBe(19_000);
  });

  it("renders locked BookingDiscountSummary savings accurately", () => {
    render(
      <BookingDiscountSummary
        discountSnapshot={{
          schemaVersion: 1,
          appliedAt: ACTIVE_WINDOW.startsAt,
          originalServiceSubtotalInCentavos: 2_000_000,
          totalDiscountInCentavos: 200_000,
          discountedServiceSubtotalInCentavos: 1_800_000,
          items: [
            {
              targetType: "package",
              targetId: "pkg-1",
              targetName: "Holiday Buffet",
              discountId: "disc-xmas",
              title: "Christmas Feast Promo",
              discountType: "percentage",
              discountPercentage: 10,
              discountAmountInCentavos: 200_000,
              originalSubtotalInCentavos: 2_000_000,
              discountedSubtotalInCentavos: 1_800_000,
            },
          ],
          reservedDiscountIds: ["disc-xmas"],
          reservationState: "reserved",
          releasedAt: null,
          releaseReason: null,
        }}
      />,
    );

    expect(screen.getByText(/Christmas Feast Promo \(10% OFF\)/u)).toBeVisible();
    expect(screen.getByText("-₱2,000.00")).toBeVisible();
    expect(screen.getByText("₱20,000.00")).toBeVisible();
    expect(screen.getByText(/₱18,000\.00/u)).toBeVisible();
  });
});
