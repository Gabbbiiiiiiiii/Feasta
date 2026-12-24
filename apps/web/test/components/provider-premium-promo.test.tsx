import {fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, it} from "vitest";

import {ProviderPremiumPromoDialog} from "@/components/provider/subscription/provider-premium-promo-dialog";
import {ProviderPremiumPromoStrip} from "@/components/provider/subscription/provider-premium-promo-strip";
import {
  PROVIDER_PREMIUM_PROMO_STORAGE_KEY,
  shouldOpenProviderPremiumPromoSpotlight,
  writeProviderPremiumPromoDismissPayload,
} from "@/lib/provider/subscription/provider-premium-promo-storage";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

const basicPromo: ProviderPremiumPromo = {
  providerId: "prov_basic",
  showPremiumPromo: true,
  nearLimit: false,
  atLimit: false,
  publishedPackageCount: 2,
  publishedPackageLimit: 5,
  introPriceInCentavos: 49_900,
  regularPriceInCentavos: 99_900,
  checkoutPriceInCentavos: 49_900,
  usingIntroPrice: true,
  galleryLimit: 5,
  premiumGalleryLimit: 10,
  billingPeriodDays: 30,
  gracePeriodDays: 7,
};

const regularPromo: ProviderPremiumPromo = {
  ...basicPromo,
  checkoutPriceInCentavos: 99_900,
  usingIntroPrice: false,
  billingPeriodDays: 30,
  gracePeriodDays: 7,
};

const premiumSkip: ProviderPremiumPromo = {
  ...basicPromo,
  providerId: "prov_premium",
  showPremiumPromo: false,
};

afterEach(() => {
  window.localStorage.clear();
});

it("opens the spotlight for Basic providers with no dismiss record and matches the Premium card", () => {
  expect(
    shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: true,
      atLimit: false,
      providerId: "prov_basic",
      storageRaw: null,
    }),
  ).toBe(true);

  render(<ProviderPremiumPromoDialog promo={basicPromo} />);
  expect(screen.getByText("Premium")).toBeVisible();
  expect(screen.getByText("50% OFF FIRST MONTH")).toBeVisible();
  expect(screen.getByRole("heading", {name: "Grow your storefront"})).toBeVisible();
  expect(
    screen.getByRole("link", {name: "Try first month for only ₱499"}),
  ).toHaveAttribute("href", "/provider/subscription");
  expect(
    screen.getByText("₱499 for your first 30 days, then ₱999/mo · Cancel anytime"),
  ).toBeVisible();
  expect(screen.getByText("Unlimited published packages")).toBeVisible();
  expect(screen.getByText("Up to 10 gallery images per package")).toBeVisible();
  expect(screen.getByText("Marketplace discovery boost")).toBeVisible();
  expect(screen.getByText("Verified Premium provider badge")).toBeVisible();
  expect(
    screen.getByText("Conversion, popularity & earnings analytics"),
  ).toBeVisible();
  expect(screen.getByText("7-day grace period after plan ends")).toBeVisible();
  expect(
    screen.getByText("Existing published items are never auto-unpublished."),
  ).toBeVisible();
});

it("renders regular Premium pricing and CTA when intro pricing is not active", () => {
  render(<ProviderPremiumPromoDialog promo={regularPromo} />);
  expect(screen.queryByText(/OFF FIRST MONTH/i)).not.toBeInTheDocument();
  expect(
    screen.getByRole("link", {name: "Upgrade to Premium"}),
  ).toHaveAttribute("href", "/provider/subscription");
  expect(
    screen.getByText("Billed every 30 days · Cancel anytime"),
  ).toBeVisible();
});

it("skips the spotlight for Premium providers", () => {
  expect(
    shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: false,
      atLimit: false,
      providerId: "prov_premium",
      storageRaw: null,
    }),
  ).toBe(false);

  const {container} = render(<ProviderPremiumPromoDialog promo={premiumSkip} />);
  expect(container).toBeEmptyDOMElement();
  expect(
    screen.queryByRole("heading", {name: "Grow your storefront"}),
  ).not.toBeInTheDocument();
});

it("hides the spotlight after dismiss until the resurface window elapses", () => {
  const now = Date.parse("2026-06-01T00:00:00.000Z");
  const dismissed = writeProviderPremiumPromoDismissPayload("prov_basic", now);
  expect(
    shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: true,
      atLimit: false,
      providerId: "prov_basic",
      storageRaw: dismissed,
      nowMs: now + 3 * 24 * 60 * 60 * 1000,
    }),
  ).toBe(false);
  expect(
    shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: true,
      atLimit: false,
      providerId: "prov_basic",
      storageRaw: dismissed,
      nowMs: now + 15 * 24 * 60 * 60 * 1000,
    }),
  ).toBe(true);
});

it("forces the spotlight when Basic is at the publish limit even if recently dismissed", () => {
  const dismissed = writeProviderPremiumPromoDismissPayload("prov_basic", Date.now());
  expect(
    shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: true,
      atLimit: true,
      providerId: "prov_basic",
      storageRaw: dismissed,
    }),
  ).toBe(true);
});

it("persists dismiss from the dialog close button", () => {
  render(<ProviderPremiumPromoDialog promo={basicPromo} />);
  fireEvent.click(screen.getByRole("button", {name: "Close dialog"}));
  expect(window.localStorage.getItem(PROVIDER_PREMIUM_PROMO_STORAGE_KEY)).toContain(
    "prov_basic",
  );
  expect(
    screen.queryByRole("heading", {name: "Grow your storefront"}),
  ).not.toBeInTheDocument();
});

it("renders the soft strip for Basic and hides it for Premium", () => {
  const {rerender} = render(<ProviderPremiumPromoStrip promo={basicPromo} />);
  expect(screen.getByLabelText("Premium subscription offer")).toBeVisible();
  expect(screen.getByRole("link", {name: "Learn more"})).toHaveAttribute(
    "href",
    "/provider/subscription",
  );

  rerender(<ProviderPremiumPromoStrip promo={premiumSkip} />);
  expect(screen.queryByLabelText("Premium subscription offer")).not.toBeInTheDocument();
});

it("pops up all non-Basic active paid plans (e.g. Premium and Exclusive) using the same card UI", () => {
  const multiPlanPromo: ProviderPremiumPromo = {
    ...basicPromo,
    paidPlans: [
      {
        planId: "premium",
        name: "Premium",
        tagline: "Grow your storefront",
        description:
          "Higher package capacity, larger galleries, priority discovery, and detailed analytics.",
        isFeatured: true,
        priceInCentavos: 99_900,
        introPriceInCentavos: 49_900,
        checkoutPriceInCentavos: 49_900,
        usingIntroPrice: true,
        maxPublishedPackages: null,
        maxPackageGalleryImages: 10,
        discoveryBoostWeight: 100,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
        badgeLabel: "Premium",
        customHighlights: [],
      },
      {
        planId: "exclusive",
        name: "Exclusive",
        tagline: "Priority marketplace spotlight",
        description: "Top placement across every event search.",
        isFeatured: false,
        priceInCentavos: 199_900,
        introPriceInCentavos: 99_900,
        checkoutPriceInCentavos: 99_900,
        usingIntroPrice: true,
        maxPublishedPackages: null,
        maxPackageGalleryImages: 30,
        discoveryBoostWeight: 250,
        analyticsLevel: "detailed",
        showVerifiedBadge: true,
        badgeLabel: "Exclusive",
        customHighlights: ["Dedicated onboarding"],
      },
    ],
  };

  render(<ProviderPremiumPromoDialog promo={multiPlanPromo} />);

  expect(
    screen.getByRole("heading", {name: "Upgrade your FEASTA plan"}),
  ).toBeVisible();
  expect(screen.getByText("Premium")).toBeVisible();
  expect(screen.getByText("Exclusive")).toBeVisible();
  expect(screen.queryByText("Basic")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", {name: "Grow your storefront"})).toBeVisible();
  expect(
    screen.getByRole("heading", {name: "Priority marketplace spotlight"}),
  ).toBeVisible();
  expect(
    screen.getByRole("link", {name: "Try first month for only ₱499"}),
  ).toHaveAttribute("href", "/provider/subscription?plan=premium");
  expect(
    screen.getByRole("link", {name: "Try first month for only ₱999"}),
  ).toHaveAttribute("href", "/provider/subscription?plan=exclusive");
  expect(screen.getByText("Verified Exclusive provider badge")).toBeVisible();
  expect(screen.getByText("Dedicated onboarding")).toBeVisible();

  fireEvent.click(screen.getByRole("button", {name: "Close dialog"}));
  expect(
    screen.queryByRole("heading", {name: "Upgrade your FEASTA plan"}),
  ).not.toBeInTheDocument();
});
