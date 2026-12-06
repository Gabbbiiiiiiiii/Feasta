"use client";

import {Crown} from "lucide-react";
import Link from "next/link";
import {useEffect, useState} from "react";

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

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

export function ProviderPremiumPromoDialog({
  promo,
}: {
  promo: ProviderPremiumPromo;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!promo.showPremiumPromo) {
      setOpen(false);
      return;
    }
    let storageRaw: string | null = null;
    try {
      storageRaw = window.localStorage.getItem(PROVIDER_PREMIUM_PROMO_STORAGE_KEY);
    } catch {
      storageRaw = null;
    }
    setOpen(
      shouldOpenProviderPremiumPromoSpotlight({
        showPremiumPromo: promo.showPremiumPromo,
        atLimit: promo.atLimit,
        providerId: promo.providerId,
        storageRaw,
      }),
    );
  }, [promo.atLimit, promo.providerId, promo.showPremiumPromo]);

  function dismiss() {
    try {
      window.localStorage.setItem(
        PROVIDER_PREMIUM_PROMO_STORAGE_KEY,
        writeProviderPremiumPromoDismissPayload(promo.providerId),
      );
    } catch {
      // Ignore storage failures; dialog still closes for this session.
    }
    setOpen(false);
  }

  if (!promo.showPremiumPromo) return null;

  const priceLine = promo.usingIntroPrice
    ? `Intro ${formatPhp(promo.checkoutPriceInCentavos)}, then ${formatPhp(promo.regularPriceInCentavos)} / month`
    : `${formatPhp(promo.checkoutPriceInCentavos)} / month`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      <DialogContent
        className={cn(
          "overflow-hidden border-brand/20 bg-gradient-to-br from-brand/10 via-card to-card p-0 sm:max-w-md",
        )}
      >
        <div className="relative overflow-hidden px-6 pb-2 pt-8">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-6 -top-8 size-28 rounded-full bg-brand/20 blur-2xl motion-safe:animate-pulse"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute bottom-2 left-8 size-2 rounded-full bg-brand/70 motion-safe:animate-ping"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute right-16 top-10 size-1.5 rounded-full bg-brand motion-safe:animate-pulse"
          />
          <DialogHeader className="relative pr-8">
            <div className="mb-3 grid size-12 place-items-center rounded-2xl bg-brand/15 text-brand">
              <Crown className="size-6" aria-hidden />
            </div>
            <DialogTitle className="text-2xl font-extrabold tracking-tight">
              Grow with FEASTA Premium
            </DialogTitle>
            <DialogDescription className="text-base leading-relaxed">
              Publish without limits, show more photos, rise in discovery, and unlock
              detailed analytics—{priceLine}.
            </DialogDescription>
          </DialogHeader>
        </div>

        <DialogFooter className="border-t border-border bg-card/80 px-6 py-4 sm:justify-between">
          <Button type="button" variant="ghost" onClick={dismiss}>
            Not now
          </Button>
          <Button asChild>
            <Link href="/provider/subscription" onClick={dismiss}>
              Upgrade to Premium
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
