"use client";

import {
  Crown,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";

import {Button} from "@/components/ui/button";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";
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

export function ProviderPremiumPromoStrip({
  promo,
  compact = false,
}: {
  promo: ProviderPremiumPromo;
  compact?: boolean;
}) {
  if (!promo.showPremiumPromo) return null;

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

  const usage =
    promo.publishedPackageLimit === null
      ? null
      : `${promo.publishedPackageCount} of ${promo.publishedPackageLimit} package slots currently published.`;

  const paidPlans = promo.paidPlans ?? [];
  const featuredPlan =
    paidPlans.find((plan) => plan.isFeatured) ?? paidPlans[0] ?? null;
  const planNamesSummary =
    paidPlans.length > 1
      ? paidPlans.map((plan) => plan.name).join(" & ")
      : featuredPlan?.name ?? "Premium";

  const message = promo.atLimit
    ? "You've reached the Basic publish limit. Upgrade your plan for higher limits and more visibility."
    : promo.nearLimit
      ? "You're almost at the Basic publish limit. Upgrade to unlock more packages and larger galleries."
      : paidPlans.length > 1
        ? hasIntroOffer
          ? `Compare ${planNamesSummary} plans — start from ${formatPhp(promo.checkoutPriceInCentavos)} in your first month.`
          : `Compare ${planNamesSummary} plans to unlock higher limits, discovery boost, and analytics.`
        : hasIntroOffer
          ? `Try first month for only ${formatPhp(promo.checkoutPriceInCentavos)}, then ${formatPhp(promo.regularPriceInCentavos)}/mo.`
          : "Higher package capacity, larger galleries, discovery boost, and detailed analytics.";

  return (
    <aside
      className={cn(
        "flex flex-col gap-5 rounded-card border border-primary/30 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_22%,var(--card))_100%)] shadow-card sm:flex-row sm:items-center sm:justify-between",
        compact ? "px-5 py-4" : "px-6 py-5 sm:px-7 sm:py-6",
      )}
      aria-label="Premium subscription offer"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-foreground">Premium</span>
          {hasIntroOffer && discountPercent > 0 ? (
            <>
              <span className="inline-flex items-center rounded-full border border-link/30 bg-primary-tint/90 px-2.5 py-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-link">
                {discountPercent}% OFF FIRST MONTH
              </span>
              <span className="text-xs font-semibold tabular-nums text-link">
                {formatPhp(promo.checkoutPriceInCentavos)}/mo
              </span>
              <span className="text-xs font-medium text-muted-foreground/75 line-through tabular-nums">
                {formatPhp(promo.regularPriceInCentavos)}
              </span>
            </>
          ) : (
            <span className="inline-flex items-center rounded-full border border-link/25 bg-primary-tint/85 px-2.5 py-0.5 text-[0.6875rem] font-semibold leading-tight text-link">
              {formatPhp(promo.checkoutPriceInCentavos)}/mo
            </span>
          )}
        </div>

        <p
          className={cn(
            "mt-2 font-extrabold tracking-tight text-foreground",
            compact ? "text-lg leading-tight" : "text-xl leading-tight sm:text-[1.375rem]",
          )}
        >
          {compact ? "FEASTA Premium" : (featuredPlan?.tagline ?? "Grow your storefront")}
        </p>

        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {message}
        </p>

        {!compact ? (
          <ul className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.8125rem] font-medium text-foreground/90">
            <li className="inline-flex items-center gap-1.5">
              <InfinityIcon className="size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>
                {featuredPlan && featuredPlan.maxPublishedPackages !== null
                  ? `Up to ${featuredPlan.maxPublishedPackages} packages`
                  : "Expanded package capacity"}
              </span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <ImageIcon className="size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>Up to {promo.premiumGalleryLimit} gallery images</span>
            </li>
            <li className="inline-flex items-center gap-1.5">
              <TrendingUp className="size-4 shrink-0 text-link" strokeWidth={1.75} aria-hidden />
              <span>Discovery boost</span>
            </li>
          </ul>
        ) : null}

        {usage ? (
          <p
            className={cn(
              "mt-3 text-xs leading-relaxed",
              promo.atLimit
                ? "font-semibold text-destructive"
                : "text-muted-foreground",
            )}
          >
            {usage}
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        <Button
          asChild
          className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
        >
          <Link href="/provider/subscription">
            <Crown className="size-4" aria-hidden />
            {promo.atLimit ? "Upgrade to publish more" : "Learn more"}
          </Link>
        </Button>
      </div>
    </aside>
  );
}
