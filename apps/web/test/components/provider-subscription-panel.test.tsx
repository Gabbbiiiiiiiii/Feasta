import {
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  resolveEffectiveSubscriptionFeatures,
} from "@feasta/shared-types";
import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  createCheckout: vi.fn(),
  cancelSubscription: vi.fn(),
  resumeSubscription: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({push: mocks.push, refresh: mocks.refresh}),
}));

vi.mock("@/lib/provider/subscription/provider-subscription-client", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/provider/subscription/provider-subscription-client")
  >();
  return {
    ...actual,
    createProviderSubscriptionCheckout: mocks.createCheckout,
  };
});

vi.mock("@/app/provider/subscription/actions", () => ({
  cancelProviderSubscriptionAction: mocks.cancelSubscription,
  resumeProviderSubscriptionAction: mocks.resumeSubscription,
}));

import {ProviderSubscriptionPanel} from "@/components/provider/subscription/provider-subscription-panel";
import type {ProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

function buildWorkspace(
  overrides: Partial<ProviderSubscriptionWorkspace> = {},
): ProviderSubscriptionWorkspace {
  const catalog = {
    ...defaultProviderSubscriptionCatalog(),
    billingPeriodDays: 30,
    gracePeriodDays: 7,
    basic: {
      ...defaultProviderSubscriptionCatalog().basic,
      priceInCentavos: 0,
      maxPublishedPackages: 5,
      maxPublishedAddonServices: 5,
      maxPackageGalleryImages: 5,
    },
    premium: {
      ...defaultProviderSubscriptionCatalog().premium,
      priceInCentavos: 99_900,
      introPriceInCentavos: 49_900,
      maxPackageGalleryImages: 10,
    },
  };
  const entitlement = defaultProviderSubscriptionEntitlement("prov_1");
  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);

  const base: ProviderSubscriptionWorkspace = {
    catalog,
    entitlement,
    features,
    publishedPackageCount: 4,
    publishedPackageLimit: 5,
    canPublishMore: true,
    premiumActive: false,
    checkoutPriceInCentavos: 49_900,
    usingIntroPrice: true,
    promo: {
      providerId: "prov_1",
      showPremiumPromo: true,
      nearLimit: true,
      atLimit: false,
      publishedPackageCount: 4,
      publishedPackageLimit: 5,
      introPriceInCentavos: 49_900,
      regularPriceInCentavos: 99_900,
      checkoutPriceInCentavos: 49_900,
      usingIntroPrice: true,
      galleryLimit: 5,
      premiumGalleryLimit: 10,
    },
  };

  return {...base, ...overrides};
}

function buildActivePremiumWorkspace(
  entitlementOverrides: Partial<ProviderSubscriptionWorkspace["entitlement"]> = {},
): ProviderSubscriptionWorkspace {
  const base = buildWorkspace();
  const entitlement = {
    ...base.entitlement,
    tier: "premium" as const,
    status: "active" as const,
    currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
    currentPeriodEndAt: "2026-12-01T00:00:00.000Z",
    priceInCentavos: 49_900,
    introUsed: true,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    catalogVersionAtPurchase: 1,
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...entitlementOverrides,
  };
  return buildWorkspace({
    premiumActive: true,
    usingIntroPrice: false,
    entitlement,
    features: resolveEffectiveSubscriptionFeatures(
      base.catalog,
      entitlement,
      Date.parse("2026-11-15T00:00:00.000Z"),
    ),
  });
}

beforeEach(() => {
  mocks.push.mockReset();
  mocks.refresh.mockReset();
  mocks.createCheckout.mockReset();
  mocks.cancelSubscription.mockReset();
  mocks.resumeSubscription.mockReset();
});

describe("ProviderSubscriptionPanel", () => {
  it("renders Basic and Premium intro offer cards and refreshes status", () => {
    render(<ProviderSubscriptionPanel workspace={buildWorkspace()} />);

    expect(screen.getByRole("heading", {name: "Subscription"})).toBeVisible();
    expect(screen.getByRole("heading", {name: "Essential storefront"})).toBeVisible();
    expect(screen.getByRole("heading", {name: "Grow your storefront"})).toBeVisible();
    expect(screen.getByRole("button", {name: "Your current plan"})).toBeDisabled();
    expect(screen.getByText("50% OFF FIRST MONTH")).toBeVisible();
    expect(
      screen.getByRole("button", {name: "Try first month for only ₱499"}),
    ).toBeEnabled();
    expect(
      screen.getByText("₱499 for your first 30 days, then ₱999/mo · Cancel anytime"),
    ).toBeVisible();
    expect(
      screen.getByText("4 of 5 package slots currently published."),
    ).toBeVisible();
    expect(screen.getByText("Up to 5 published packages")).toBeVisible();
    expect(screen.getByText("Unlimited published packages")).toBeVisible();
    expect(screen.queryByText(/add-?on/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", {name: "Analytics"})).not.toBeInTheDocument();
    expect(screen.queryByText(/sandbox/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name: "Cancel plan"})).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", {name: "Refresh status"}));
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("shows regular pricing and CTA when intro offer has already been used", () => {
    render(
      <ProviderSubscriptionPanel
        workspace={buildWorkspace({usingIntroPrice: false})}
      />,
    );

    expect(screen.queryByText(/OFF FIRST MONTH/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Upgrade to Premium"})).toBeEnabled();
    expect(screen.getByText("Billed every 30 days · Cancel anytime")).toBeVisible();
  });

  it("navigates to the local sandbox checkout route when upgrade succeeds", async () => {
    mocks.createCheckout.mockResolvedValueOnce({
      paymentId: "psub_1234567890abcdef",
      checkoutId: "cs_sandbox_1234567890abcdef",
      checkoutUrl:
        "https://feasta-web.vercel.app/provider/subscription/sandbox-checkout?paymentId=psub_1234567890abcdef",
      amountInCentavos: 49_900,
      usingIntro: true,
      alreadyPremium: false,
      billingPeriodDays: 30,
    });

    render(<ProviderSubscriptionPanel workspace={buildWorkspace()} />);

    fireEvent.click(
      screen.getByRole("button", {name: "Try first month for only ₱499"}),
    );

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith(
        "/provider/subscription/sandbox-checkout?paymentId=psub_1234567890abcdef",
      );
    });
  });

  it("starts checkout on upgrade and surfaces checkout errors", async () => {
    mocks.createCheckout.mockRejectedValueOnce(
      new Error("Checkout temporarily unavailable."),
    );

    render(<ProviderSubscriptionPanel workspace={buildWorkspace()} />);

    fireEvent.click(
      screen.getByRole("button", {name: "Try first month for only ₱499"}),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Checkout temporarily unavailable.",
      );
    });
    expect(mocks.createCheckout).toHaveBeenCalledOnce();
  });

  it("renders active Premium state, links to Reports Analytics, and cancels at end of billing period", async () => {
    mocks.cancelSubscription.mockResolvedValueOnce({
      modeApplied: "end_of_period",
      effectiveTier: "premium",
      effectiveStatus: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEndAt: "2026-12-01T00:00:00.000Z",
    });

    render(
      <ProviderSubscriptionPanel workspace={buildActivePremiumWorkspace()} />,
    );

    expect(screen.getByRole("button", {name: "Premium active"})).toBeDisabled();
    expect(screen.getByRole("button", {name: "Included with workspace"})).toBeDisabled();
    expect(screen.queryByRole("heading", {name: "Analytics"})).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", {name: /View Analytics in Reports/u}),
    ).toHaveAttribute("href", "/provider/reports?tab=analytics");

    fireEvent.click(screen.getByRole("button", {name: "Cancel plan"}));
    expect(
      screen.getByRole("heading", {name: "Cancel FEASTA Premium?"}),
    ).toBeVisible();

    fireEvent.change(screen.getByLabelText("Reason (optional)"), {
      target: {value: "Pausing during off-season"},
    });
    fireEvent.click(screen.getByRole("button", {name: "Confirm cancellation"}));

    await waitFor(() => {
      expect(mocks.cancelSubscription).toHaveBeenCalledWith({
        mode: "end_of_period",
        reason: "Pausing during off-season",
      });
      expect(mocks.refresh).toHaveBeenCalledOnce();
    });
    expect(screen.getByText(/Cancellation scheduled\./u)).toBeVisible();
  });

  it("supports immediate switch to Basic from the cancel dialog", async () => {
    mocks.cancelSubscription.mockResolvedValueOnce({
      modeApplied: "immediate",
      effectiveTier: "basic",
      effectiveStatus: "lapsed",
      cancelAtPeriodEnd: false,
      currentPeriodEndAt: null,
    });

    render(
      <ProviderSubscriptionPanel workspace={buildActivePremiumWorkspace()} />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Cancel plan"}));
    fireEvent.click(
      screen.getByRole("radio", {name: /Switch to Basic immediately/u}),
    );
    fireEvent.click(screen.getByRole("button", {name: "Confirm cancellation"}));

    await waitFor(() => {
      expect(mocks.cancelSubscription).toHaveBeenCalledWith({
        mode: "immediate",
        reason: undefined,
      });
      expect(mocks.refresh).toHaveBeenCalledOnce();
    });
    expect(
      screen.getByText(/workspace is now on Basic/u),
    ).toBeVisible();
  });

  it("allows resuming a scheduled cancellation", async () => {
    mocks.resumeSubscription.mockResolvedValueOnce({
      effectiveTier: "premium",
      effectiveStatus: "active",
      cancelAtPeriodEnd: false,
      currentPeriodEndAt: "2026-12-01T00:00:00.000Z",
    });

    render(
      <ProviderSubscriptionPanel
        workspace={buildActivePremiumWorkspace({
          cancelAtPeriodEnd: true,
          canceledAt: "2026-11-15T00:00:00.000Z",
        })}
      />,
    );

    expect(screen.getByText(/Cancels on/u)).toBeVisible();
    expect(
      screen.getByRole("button", {name: "Switch to Basic now"}),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: "Resume Premium"}));

    await waitFor(() => {
      expect(mocks.resumeSubscription).toHaveBeenCalledOnce();
      expect(mocks.refresh).toHaveBeenCalledOnce();
    });
    expect(screen.getByText(/Premium resumed\./u)).toBeVisible();
  });

  it("renders dynamic custom paid tiers (Basic, Premium, Exclusive) and supports immediate paid-to-paid switching", async () => {
    const base = buildActivePremiumWorkspace();
    const multiTierCatalog = {
      ...base.catalog,
      schemaVersion: 2 as const,
      plans: [
        {
          planId: "basic",
          name: "Basic",
          tagline: "Essential storefront",
          description: "Everything you need to start accepting bookings.",
          kind: "free_base" as const,
          status: "active" as const,
          displayOrder: 0,
          isFeatured: false,
          priceInCentavos: 0,
          introPriceInCentavos: null,
          maxPublishedPackages: 5,
          maxPublishedAddonServices: 5,
          maxPackageGalleryImages: 5,
          discoveryBoostWeight: 0,
          analyticsLevel: "basic" as const,
          showVerifiedBadge: false,
          badgeLabel: null,
          customHighlights: [],
        },
        {
          planId: "premium",
          name: "Premium",
          tagline: "Grow your storefront",
          description:
            "Higher package capacity, larger galleries, priority discovery, and detailed analytics.",
          kind: "paid" as const,
          status: "active" as const,
          displayOrder: 1,
          isFeatured: true,
          priceInCentavos: 99_900,
          introPriceInCentavos: 49_900,
          maxPublishedPackages: null,
          maxPublishedAddonServices: null,
          maxPackageGalleryImages: 10,
          discoveryBoostWeight: 100,
          analyticsLevel: "detailed" as const,
          showVerifiedBadge: true,
          badgeLabel: "Premium",
          customHighlights: [],
        },
        {
          planId: "exclusive",
          name: "Exclusive",
          tagline: "Priority marketplace spotlight",
          description: "Top placement across every event search.",
          kind: "paid" as const,
          status: "active" as const,
          displayOrder: 2,
          isFeatured: false,
          priceInCentavos: 199_900,
          introPriceInCentavos: 99_900,
          maxPublishedPackages: null,
          maxPublishedAddonServices: null,
          maxPackageGalleryImages: 30,
          discoveryBoostWeight: 250,
          analyticsLevel: "detailed" as const,
          showVerifiedBadge: true,
          badgeLabel: "Exclusive",
          customHighlights: [],
        },
      ],
    };

    mocks.createCheckout.mockResolvedValueOnce({
      paymentId: "psub_switch1234567890",
      checkoutId: "cs_sandbox_switch1234",
      checkoutUrl:
        "https://feasta-web.vercel.app/provider/subscription/sandbox-checkout?paymentId=psub_switch1234567890",
      planId: "exclusive",
      planName: "Exclusive",
      amountInCentavos: 199_900,
      usingIntro: false,
      alreadyPremium: true,
      isPlanSwitch: true,
      billingPeriodDays: 30,
    });

    render(
      <ProviderSubscriptionPanel
        workspace={{
          ...base,
          catalog: multiTierCatalog,
          activePlanId: "premium",
          activePlanName: "Premium",
        }}
      />,
    );

    expect(screen.getByRole("heading", {name: "Essential storefront"})).toBeVisible();
    expect(screen.getByRole("heading", {name: "Grow your storefront"})).toBeVisible();
    expect(
      screen.getByRole("heading", {name: "Priority marketplace spotlight"}),
    ).toBeVisible();
    expect(screen.getByRole("button", {name: "Premium active"})).toBeDisabled();
    expect(
      screen.getByText(
        /Switches immediately for a fresh 30-day cycle · Remaining days on Premium are not refunded/u,
      ),
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", {name: "Switch to Exclusive"}));

    await waitFor(() => {
      expect(mocks.createCheckout).toHaveBeenCalledWith({planId: "exclusive"});
      expect(mocks.push).toHaveBeenCalledWith(
        "/provider/subscription/sandbox-checkout?paymentId=psub_switch1234567890",
      );
    });
  });
});
