"use client";

import {
  BarChart3,
  Crown,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import {useState, useSyncExternalStore} from "react";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";
import {
  PROVIDER_PREMIUM_PROMO_STORAGE_KEY,
  shouldOpenProviderPremiumPromoSpotlight,
  writeProviderPremiumPromoDismissPayload,
} from "@/lib/provider/subscription/provider-premium-promo-storage";
import {cn} from "@/lib/utils";

function formatPhpNumber(centavos: number): string {
  const hasCentavos = centavos % 100 !== 0;
  return new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: hasCentavos ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

function formatPhp(centavos: number): string {
  return `₱${formatPhpNumber(centavos)}`;
}

function subscribeNoop(): () => void {
  return () => {};
}

export function ProviderPremiumPromoDialog({
  promo,
}: {
  promo: ProviderPremiumPromo;
}) {
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  const [dismissedInSession, setDismissedInSession] = useState(false);

  function dismiss() {
    try {
      window.localStorage.setItem(
        PROVIDER_PREMIUM_PROMO_STORAGE_KEY,
        writeProviderPremiumPromoDismissPayload(promo.providerId),
      );
    } catch {
      // Ignore storage failures; dialog still closes for this session.
    }
    setDismissedInSession(true);
  }

  if (!promo.showPremiumPromo) return null;

  let open = false;
  if (isClient && !dismissedInSession) {
    let storageRaw: string | null = null;
    try {
      storageRaw = window.localStorage.getItem(PROVIDER_PREMIUM_PROMO_STORAGE_KEY);
    } catch {
      storageRaw = null;
    }
    open = shouldOpenProviderPremiumPromoSpotlight({
      showPremiumPromo: promo.showPremiumPromo,
      atLimit: promo.atLimit,
      providerId: promo.providerId,
      storageRaw,
    });
  }

  const hasIntroOffer =
    promo.usingIntroPrice &&
    promo.checkoutPriceInCentavos > 0 &&
    promo.checkoutPriceInCentavos < promo.regularPriceInCentavos;
  const discountPercent = hasIntroOffer
    ? Math.round(
        ((promo.regularPriceInCentavos - promo.checkoutPriceInCentavos) /
          promo.regularPriceInCentavos) *
          100,
      )
    : 0;

  const priceLine = hasIntroOffer
    ? `Try first month for only ${formatPhp(promo.checkoutPriceInCentavos)}, then ${formatPhp(promo.regularPriceInCentavos)}/mo`
    : `${formatPhp(promo.checkoutPriceInCentavos)}/mo`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      <DialogContent
        className={cn(
          "gap-0 overflow-hidden rounded-card border border-primary/30 bg-card p-0 shadow-modal sm:max-w-md",
        )}
      >
        <div className="bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_20%,var(--card))_100%)] px-6 pb-5 pt-6 sm:px-7 sm:pt-7">
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <span className="text-xs font-semibold text-foreground">Premium</span>
            {hasIntroOffer && discountPercent > 0 ? (
              <span className="inline-flex items-center rounded-full border border-link/30 bg-primary-tint/90 px-2.5 py-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-link">
                {discountPercent}% OFF FIRST MONTH
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-link/25 bg-primary-tint/85 px-2.5 py-0.5 text-[0.6875rem] font-semibold leading-tight text-link">
                {formatPhp(promo.checkoutPriceInCentavos)}/mo
              </span>
            )}
          </div>

          <DialogHeader className="mt-3 gap-1.5 text-left">
            <DialogTitle className="text-2xl font-extrabold tracking-tight text-foreground">
              Grow with FEASTA Premium
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
              Publish without limits, show more photos, rise in discovery, and unlock
              detailed analytics — {priceLine}.
            </DialogDescription>
          </DialogHeader>

          <ul className="mt-5 grid gap-2.5 text-sm text-foreground/90">
            <li className="flex items-start gap-2.5">
              <InfinityIcon className="mt-0.5 size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>Unlimited published packages and addon services</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ImageIcon className="mt-0.5 size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>Up to {promo.premiumGalleryLimit} gallery images per package</span>
            </li>
            <li className="flex items-start gap-2.5">
              <TrendingUp className="mt-0.5 size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>Marketplace discovery boost</span>
            </li>
            <li className="flex items-start gap-2.5">
              <BarChart3 className="mt-0.5 size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>Detailed conversion &amp; earnings analytics</span>
            </li>
          </ul>
        </div>

        <DialogFooter className="border-t border-border/75 bg-card px-6 py-4 sm:justify-between sm:px-7">
          <Button
            type="button"
            variant="ghost"
            className="h-11 min-h-11 rounded-full px-4 text-sm font-semibold"
            onClick={dismiss}
          >
            Not now
          </Button>
          <Button
            asChild
            className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
          >
            <Link href="/provider/subscription" onClick={dismiss}>
              <Crown className="size-4" aria-hidden />
              Upgrade to Premium
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
