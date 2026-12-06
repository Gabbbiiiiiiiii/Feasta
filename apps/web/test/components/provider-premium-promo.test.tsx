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
  galleryLimit: 8,
  premiumGalleryLimit: 30,
};

const premiumSkip: ProviderPremiumPromo = {
  ...basicPromo,
  providerId: "prov_premium",
  showPremiumPromo: false,
};

afterEach(() => {
  window.localStorage.clear();
});

it("opens the spotlight for Basic providers with no dismiss record", () => {
  expect(
    shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: true,
      atLimit: false,
      providerId: "prov_basic",
      storageRaw: null,
    }),
  ).toBe(true);

  render(<ProviderPremiumPromoDialog promo={basicPromo} />);
  expect(screen.getByRole("heading", {name: "Grow with FEASTA Premium"})).toBeVisible();
  expect(screen.getByRole("link", {name: "Upgrade to Premium"})).toHaveAttribute(
    "href",
    "/provider/subscription",
  );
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
  expect(screen.queryByRole("heading", {name: "Grow with FEASTA Premium"})).not.toBeInTheDocument();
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

it("persists dismiss from the dialog Not now action", () => {
  render(<ProviderPremiumPromoDialog promo={basicPromo} />);
  fireEvent.click(screen.getByRole("button", {name: "Not now"}));
  expect(window.localStorage.getItem(PROVIDER_PREMIUM_PROMO_STORAGE_KEY)).toContain(
    "prov_basic",
  );
  expect(screen.queryByRole("heading", {name: "Grow with FEASTA Premium"})).not.toBeInTheDocument();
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
