"use client";

import {Crown} from "lucide-react";
import Link from "next/link";

import {Button} from "@/components/ui/button";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

export function ProviderPremiumPromoStrip({
  promo,
  compact = false,
}: {
  promo: ProviderPremiumPromo;
  compact?: boolean;
}) {
  if (!promo.showPremiumPromo) return null;

  const usage =
    promo.publishedPackageLimit === null
      ? null
      : `${promo.publishedPackageCount} of ${promo.publishedPackageLimit} published packages`;

  const message = promo.atLimit
    ? "You've reached the Basic publish limit. Upgrade to Premium for unlimited packages."
    : promo.nearLimit
      ? "You're almost at the Basic publish limit. Premium unlocks unlimited packages and a larger gallery."
      : "Unlock unlimited packages, discovery boost, and detailed analytics with Premium.";

  return (
    <aside
      className="flex flex-col gap-3 rounded-xl border border-brand/25 bg-gradient-to-r from-brand/10 to-transparent px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      aria-label="Premium subscription offer"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
          <Crown className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="font-extrabold text-foreground">
            {compact ? "FEASTA Premium" : "Grow with Premium"}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">{message}</p>
          {usage ? (
            <p className="mt-1 text-xs font-semibold text-foreground/80">
              {usage}
              {promo.usingIntroPrice
                ? ` · Intro ${formatPhp(promo.checkoutPriceInCentavos)}`
                : ` · From ${formatPhp(promo.checkoutPriceInCentavos)}`}
            </p>
          ) : null}
        </div>
      </div>
      <Button asChild size="compact" className="shrink-0 self-start sm:self-center">
        <Link href="/provider/subscription">
          {promo.atLimit ? "Upgrade to publish more" : "Learn more"}
        </Link>
      </Button>
    </aside>
  );
}
