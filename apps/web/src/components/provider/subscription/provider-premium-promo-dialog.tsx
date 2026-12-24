"use client";

import {
  DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS,
  PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
} from "@feasta/shared-types";
import {
  BarChart3,
  Box,
  Clock,
  Crown,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import {useState, useSyncExternalStore, type ReactNode} from "react";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  ProviderPremiumPromo,
  ProviderPromoPaidPlan,
} from "@/lib/provider/subscription/provider-subscription-service";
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

function FeatureRow({
  icon: Icon,
  children,
}: {
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 text-[0.875rem] leading-[1.45] text-foreground/90">
      <Icon
        className="mt-0.5 size-4 shrink-0 text-link"
        strokeWidth={1.75}
        aria-hidden
      />
      <span>{children}</span>
    </li>
  );
}

function resolvePromoPaidPlans(
  promo: ProviderPremiumPromo,
): ProviderPromoPaidPlan[] {
  if (Array.isArray(promo.paidPlans) && promo.paidPlans.length > 0) {
    return promo.paidPlans;
  }

  const regularPrice = promo.regularPriceInCentavos;
  const hasIntroOffer =
    promo.usingIntroPrice &&
    promo.checkoutPriceInCentavos > 0 &&
    promo.checkoutPriceInCentavos < regularPrice;
  const activePrice = hasIntroOffer
    ? promo.checkoutPriceInCentavos
    : promo.checkoutPriceInCentavos > 0
      ? promo.checkoutPriceInCentavos
      : regularPrice;

  return [
    {
      planId: "premium",
      name: "Premium",
      tagline: "Grow your storefront",
      description:
        "Higher package capacity, larger galleries, priority discovery, and detailed analytics.",
      isFeatured: true,
      priceInCentavos: regularPrice,
      introPriceInCentavos: hasIntroOffer ? activePrice : null,
      checkoutPriceInCentavos: activePrice,
      usingIntroPrice: hasIntroOffer,
      maxPublishedPackages: null,
      maxPackageGalleryImages: promo.premiumGalleryLimit,
      discoveryBoostWeight: 100,
      analyticsLevel: "detailed",
      showVerifiedBadge: true,
      badgeLabel: "Premium",
      customHighlights: [],
    },
  ];
}

function PaidPlanPromoCard({
  plan,
  billingDays,
  graceDays,
  isSingleModalCard,
  onDismiss,
}: {
  plan: ProviderPromoPaidPlan;
  billingDays: number;
  graceDays: number;
  isSingleModalCard: boolean;
  onDismiss: () => void;
}) {
  const regularPrice = plan.priceInCentavos;
  const hasIntroOffer =
    plan.usingIntroPrice &&
    plan.checkoutPriceInCentavos >= 0 &&
    plan.checkoutPriceInCentavos < regularPrice;
  const activePrice = hasIntroOffer
    ? plan.checkoutPriceInCentavos
    : plan.checkoutPriceInCentavos > 0
      ? plan.checkoutPriceInCentavos
      : regularPrice;
  const discountPercent =
    hasIntroOffer && regularPrice > 0
      ? Math.round(((regularPrice - activePrice) / regularPrice) * 100)
      : 0;

  const ctaHref = isSingleModalCard
    ? "/provider/subscription"
    : `/provider/subscription?plan=${encodeURIComponent(plan.planId)}`;

  const subtitle = hasIntroOffer ? (
    <>
      Try {plan.name} for only{" "}
      <strong className="font-semibold text-link">
        {formatPhp(activePrice)}
      </strong>{" "}
      in your first month.
    </>
  ) : (
    plan.description ??
    "Higher package capacity, larger galleries, and priority discovery."
  );

  const ctaLabel = hasIntroOffer
    ? `Try first month for only ${formatPhp(activePrice)}`
    : `Upgrade to ${plan.name}`;

  return (
    <article
      className={cn(
        "flex h-full flex-col bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_22%,var(--card))_100%)] p-6 sm:p-8",
        !isSingleModalCard &&
          "rounded-card border border-primary/30 shadow-card",
      )}
    >
      <div className="flex min-h-8 items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{plan.name}</p>
        <div className="flex items-center gap-1">
          {hasIntroOffer && discountPercent > 0 ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-link/30 bg-primary-tint/90 px-2.5 py-1 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-link sm:px-3">
              {discountPercent}% OFF FIRST MONTH
            </span>
          ) : null}
          {isSingleModalCard ? (
            <DialogClose
              className="-my-1.5 -mr-3.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary-tint hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close dialog"
            >
              <X aria-hidden="true" className="size-4" />
            </DialogClose>
          ) : null}
        </div>
      </div>

      {isSingleModalCard ? (
        <DialogHeader className="mt-3.5 gap-1.5 pr-0 text-left">
          <DialogTitle className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground sm:text-[1.625rem]">
            {plan.tagline}
          </DialogTitle>
          <DialogDescription className="text-[0.875rem] leading-[1.5] text-muted-foreground">
            {subtitle}
          </DialogDescription>
        </DialogHeader>
      ) : (
        <div className="mt-3.5 grid gap-1.5 text-left">
          <h3 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground sm:text-[1.625rem]">
            {plan.tagline}
          </h3>
          <p className="text-[0.875rem] leading-[1.5] text-muted-foreground">
            {subtitle}
          </p>
        </div>
      )}

      <div className="mt-6">
        <Button
          asChild
          fullWidth
          className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
        >
          <Link href={ctaHref} onClick={onDismiss}>
            <Crown className="size-4" aria-hidden />
            {ctaLabel}
          </Link>
        </Button>
      </div>

      <div className="mt-6 grid gap-2">
        <p className="flex flex-wrap items-baseline gap-x-0.5 gap-y-1">
          <span className="text-[2.25rem] font-extrabold leading-none tracking-tight tabular-nums text-foreground">
            {formatPhp(activePrice)}
          </span>
          <span className="text-sm font-semibold text-muted-foreground">
            /mo
          </span>
          {hasIntroOffer ? (
            <span className="ml-2 text-lg font-bold text-muted-foreground/65 line-through tabular-nums">
              {formatPhp(regularPrice)}
            </span>
          ) : null}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {hasIntroOffer
            ? `${formatPhp(activePrice)} for your first ${billingDays} days, then ${formatPhp(regularPrice)}/mo · Cancel anytime`
            : `Billed every ${billingDays} days · Cancel anytime`}
        </p>
      </div>

      <ul className="mt-6 grid flex-1 content-start gap-3.5">
        {plan.maxPublishedPackages === null ? (
          <FeatureRow icon={InfinityIcon}>
            Unlimited published packages
          </FeatureRow>
        ) : (
          <FeatureRow icon={Box}>
            Up to {plan.maxPublishedPackages} published packages
          </FeatureRow>
        )}
        <FeatureRow icon={ImageIcon}>
          Up to {plan.maxPackageGalleryImages} gallery images per package
        </FeatureRow>
        {plan.discoveryBoostWeight > 0 ? (
          <FeatureRow icon={TrendingUp}>
            Marketplace discovery boost
          </FeatureRow>
        ) : null}
        {plan.showVerifiedBadge ? (
          <FeatureRow icon={ShieldCheck}>
            Verified {plan.badgeLabel ?? plan.name} provider badge
          </FeatureRow>
        ) : null}
        {plan.analyticsLevel === "detailed" ? (
          <FeatureRow icon={BarChart3}>
            Conversion, popularity &amp; earnings analytics
          </FeatureRow>
        ) : null}
        <FeatureRow icon={Clock}>
          {graceDays}-day grace period after plan ends
        </FeatureRow>
        {plan.customHighlights.map((highlight) => (
          <FeatureRow key={highlight} icon={Sparkles}>
            {highlight}
          </FeatureRow>
        ))}
      </ul>

      <div className="mt-auto pt-8">
        <p className="text-xs leading-relaxed text-muted-foreground">
          Existing published items are never auto-unpublished.
        </p>
      </div>
    </article>
  );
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

  const paidPlans = resolvePromoPaidPlans(promo);
  if (paidPlans.length === 0) return null;

  let open = false;
  if (isClient && !dismissedInSession) {
    let storageRaw: string | null = null;
    try {
      storageRaw = window.localStorage.getItem(
        PROVIDER_PREMIUM_PROMO_STORAGE_KEY,
      );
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

  const billingDays =
    promo.billingPeriodDays ?? PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS;
  const graceDays =
    promo.gracePeriodDays ?? DEFAULT_SUBSCRIPTION_GRACE_PERIOD_DAYS;
  const isSingleCard = paidPlans.length === 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) dismiss();
      }}
    >
      {isSingleCard ? (
        <DialogContent
          showCloseButton={false}
          className={cn(
            "gap-0 overflow-y-auto rounded-card border border-primary/30 bg-card p-0 shadow-modal sm:max-w-[26.5rem]",
          )}
        >
          <PaidPlanPromoCard
            plan={paidPlans[0]}
            billingDays={billingDays}
            graceDays={graceDays}
            isSingleModalCard
            onDismiss={dismiss}
          />
        </DialogContent>
      ) : (
        <DialogContent
          showCloseButton={false}
          className={cn(
            "gap-5 overflow-y-auto rounded-card border border-primary/25 bg-card p-5 shadow-modal sm:p-7",
            paidPlans.length === 2
              ? "sm:max-w-[54rem]"
              : "sm:max-w-[54rem] lg:max-w-[74rem]",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <DialogHeader className="gap-1 pr-0 text-left">
              <DialogTitle className="text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
                Upgrade your FEASTA plan
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                Compare available paid tiers to unlock more packages, larger
                galleries, and stronger marketplace visibility.
              </DialogDescription>
            </DialogHeader>
            <DialogClose
              className="-mr-2 -mt-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary-tint hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Close dialog"
            >
              <X aria-hidden="true" className="size-4" />
            </DialogClose>
          </div>

          <div
            className={cn(
              "grid gap-5 min-[46rem]:items-stretch",
              paidPlans.length === 2
                ? "min-[46rem]:grid-cols-2"
                : "min-[46rem]:grid-cols-2 min-[68rem]:grid-cols-3",
            )}
          >
            {paidPlans.map((plan) => (
              <PaidPlanPromoCard
                key={plan.planId}
                plan={plan}
                billingDays={billingDays}
                graceDays={graceDays}
                isSingleModalCard={false}
                onDismiss={dismiss}
              />
            ))}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
