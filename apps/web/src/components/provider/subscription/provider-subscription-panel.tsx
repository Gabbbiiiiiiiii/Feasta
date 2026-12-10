"use client";

import {
  DEFAULT_BASIC_PLAN_ID,
  findSubscriptionPlanById,
  getCatalogPlans,
  resolveFeaturedPaidPlan,
  resolvePlanCheckoutPriceInCentavos,
  type ProviderSubscriptionPlan,
} from "@feasta/shared-types";
import {
  ArrowUpRight,
  BarChart3,
  Box,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  Crown,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useState, useTransition, type ReactNode} from "react";

import {
  cancelProviderSubscriptionAction,
  resumeProviderSubscriptionAction,
} from "@/app/provider/subscription/actions";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createProviderSubscriptionCheckout,
  resolveProviderSubscriptionCheckoutTarget,
} from "@/lib/provider/subscription/provider-subscription-client";
import type {
  ProviderSubscriptionCancelMode,
  ProviderSubscriptionWorkspace,
} from "@/lib/provider/subscription/provider-subscription-service";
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

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(new Date(ms));
}

function FeatureRow({
  icon: Icon,
  accent = false,
  children,
}: {
  icon: LucideIcon;
  accent?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 text-[0.875rem] leading-[1.45] text-foreground/90">
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          accent ? "text-link" : "text-muted-foreground",
        )}
        strokeWidth={1.75}
        aria-hidden
      />
      <span>{children}</span>
    </li>
  );
}

export function ProviderSubscriptionPanel({
  workspace,
}: {
  workspace: ProviderSubscriptionWorkspace;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isCancelPending, startCancelTransition] = useTransition();
  const [isResumePending, startResumeTransition] = useTransition();

  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelMode, setCancelMode] =
    useState<ProviderSubscriptionCancelMode>("end_of_period");
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  const allPlans = getCatalogPlans(workspace.catalog);
  const basicPlan =
    allPlans.find((plan) => plan.kind === "free_base") ?? allPlans[0];
  const activePaidPlans = allPlans.filter(
    (plan) => plan.kind === "paid" && plan.status === "active",
  );
  const featuredPaidPlan =
    resolveFeaturedPaidPlan(workspace.catalog) ?? activePaidPlans[0] ?? null;

  const billingDays = workspace.catalog.billingPeriodDays;
  const graceDays = workspace.catalog.gracePeriodDays;
  const activePlanId =
    workspace.activePlanId ??
    workspace.features.effectivePlanId ??
    (workspace.premiumActive ? "premium" : DEFAULT_BASIC_PLAN_ID);
  const activePlanRecord = findSubscriptionPlanById(
    workspace.catalog,
    activePlanId,
  );
  const activePlanName =
    workspace.activePlanName ??
    workspace.features.effectivePlanName ??
    activePlanRecord?.name ??
    (workspace.premiumActive ? "Premium" : "Basic");
  const isCurrentPlanArchived = Boolean(
    workspace.premiumActive &&
      (workspace.currentPlanArchived ||
        activePlanRecord?.status === "archived"),
  );

  const introEligible = workspace.usingIntroPrice;
  const featuredRegularPrice =
    featuredPaidPlan?.priceInCentavos ??
    workspace.catalog.premium.priceInCentavos;
  const featuredIntroPrice =
    featuredPaidPlan?.introPriceInCentavos ??
    workspace.catalog.premium.introPriceInCentavos ??
    0;
  const headerHasIntroOffer =
    introEligible &&
    featuredIntroPrice > 0 &&
    featuredIntroPrice < featuredRegularPrice;

  const isCancelScheduled =
    workspace.premiumActive &&
    workspace.features.effectiveStatus === "active" &&
    workspace.entitlement.cancelAtPeriodEnd === true;
  const isInGrace =
    workspace.premiumActive && workspace.features.effectiveStatus === "grace";
  const periodEndFormatted = formatDate(
    workspace.entitlement.currentPeriodEndAt,
  );

  const visibleCardCount = 1 + activePaidPlans.length;
  const canViewDetailedAnalytics =
    workspace.features.analyticsLevel === "detailed";

  function onUpgrade(planId: string) {
    setError(null);
    setStatusMessage(null);
    setPendingPlanId(planId);
    startTransition(async () => {
      try {
        const checkout = await createProviderSubscriptionCheckout({planId});
        const target = resolveProviderSubscriptionCheckoutTarget(
          checkout.checkoutUrl,
        );
        if (target.startsWith("/")) {
          router.push(target);
        } else {
          window.location.assign(target);
        }
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not start subscription checkout. Please try again.",
        );
      } finally {
        setPendingPlanId(null);
      }
    });
  }

  function openCancelDialog(initialMode: ProviderSubscriptionCancelMode) {
    setCancelError(null);
    setCancelReason("");
    setCancelMode(isInGrace ? "immediate" : initialMode);
    setCancelDialogOpen(true);
  }

  function onConfirmCancel() {
    setCancelError(null);
    setError(null);
    const effectiveMode: ProviderSubscriptionCancelMode = isInGrace
      ? "immediate"
      : cancelMode;

    startCancelTransition(async () => {
      try {
        const result = await cancelProviderSubscriptionAction({
          mode: effectiveMode,
          reason: cancelReason.trim() || undefined,
        });
        setCancelDialogOpen(false);
        setCancelReason("");
        if (result.modeApplied === "immediate") {
          setStatusMessage(
            `Your ${activePlanName} plan has been canceled and your workspace is now on Basic. Existing published items remain live.`,
          );
        } else {
          setStatusMessage(
            result.currentPeriodEndAt
              ? `Cancellation scheduled. ${activePlanName} stays active until ${formatDate(result.currentPeriodEndAt)}, then switches to Basic.`
              : "Cancellation scheduled. Your plan will switch to Basic at the end of the current period.",
          );
        }
        router.refresh();
      } catch (err: unknown) {
        setCancelError(
          err instanceof Error
            ? err.message
            : "Could not cancel your subscription. Please try again.",
        );
      }
    });
  }

  function onResume() {
    setError(null);
    setStatusMessage(null);
    startResumeTransition(async () => {
      try {
        const result = await resumeProviderSubscriptionAction();
        setStatusMessage(
          result.currentPeriodEndAt
            ? `${activePlanName} resumed. Your plan stays active through ${formatDate(result.currentPeriodEndAt)}.`
            : `${activePlanName} resumed. Your cancellation has been undone.`,
        );
        router.refresh();
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not resume your subscription. Please try again.",
        );
      }
    });
  }

  function renderPaidPlanCard(plan: ProviderSubscriptionPlan) {
    const regularPrice = plan.priceInCentavos;
    const planIntroPrice = plan.introPriceInCentavos;
    const hasPlanIntro =
      introEligible &&
      planIntroPrice !== null &&
      planIntroPrice >= 0 &&
      planIntroPrice < regularPrice;
    const activePlanPrice = resolvePlanCheckoutPriceInCentavos({
      plan,
      introUsed: !introEligible,
    });
    const discountPercent =
      hasPlanIntro && regularPrice > 0
        ? Math.round(((regularPrice - activePlanPrice) / regularPrice) * 100)
        : 0;
    const isCurrentPlan = workspace.premiumActive && activePlanId === plan.planId;
    const isSwitchTarget =
      workspace.premiumActive && activePlanId !== plan.planId;
    const isCardPending = isPending && pendingPlanId === plan.planId;

    const upgradeLabel = isSwitchTarget
      ? `Switch to ${plan.name}`
      : hasPlanIntro
        ? `Try first month for only ${formatPhp(activePlanPrice)}`
        : `Upgrade to ${plan.name}`;

    return (
      <article
        key={plan.planId}
        className="flex h-full flex-col rounded-card border border-primary/30 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_22%,var(--card))_100%)] p-6 shadow-card sm:p-8"
      >
        <div className="flex min-h-8 items-center justify-between gap-3">
          <p className="text-sm font-semibold text-foreground">{plan.name}</p>
          {hasPlanIntro && discountPercent > 0 ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-link/30 bg-primary-tint/90 px-3 py-1 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-link">
              {discountPercent}% OFF FIRST MONTH
            </span>
          ) : isCurrentPlan ? (
            <span className="inline-flex shrink-0 items-center rounded-full border border-primary/25 bg-primary-tint/90 px-3 py-1 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-primary">
              CURRENT PLAN
            </span>
          ) : null}
        </div>

        <div className="mt-3.5 grid gap-1.5">
          <h2 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground sm:text-[1.625rem]">
            {plan.tagline}
          </h2>
          <p className="text-[0.875rem] leading-[1.5] text-muted-foreground">
            {hasPlanIntro ? (
              <>
                Try {plan.name} for only{" "}
                <strong className="font-semibold text-link">
                  {formatPhp(activePlanPrice)}
                </strong>{" "}
                in your first month.
              </>
            ) : (
              plan.description ??
              "Higher package capacity, larger galleries, and priority discovery."
            )}
          </p>
        </div>

        <div className="mt-6">
          {isCurrentPlan && isCancelScheduled ? (
            <Button
              type="button"
              fullWidth
              onClick={onResume}
              disabled={isResumePending}
              loading={isResumePending}
              loadingLabel="Resuming…"
              className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
            >
              <Crown className="size-4" aria-hidden />
              Resume {plan.name}
            </Button>
          ) : isCurrentPlan ? (
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled
              className="h-11 min-h-11 rounded-full border-primary/25 bg-primary-tint px-5 text-sm font-semibold text-primary disabled:bg-primary-tint disabled:text-primary disabled:opacity-100"
            >
              <Crown className="size-4" aria-hidden />
              {plan.name} active
            </Button>
          ) : (
            <Button
              type="button"
              fullWidth
              onClick={() => onUpgrade(plan.planId)}
              disabled={isPending}
              loading={isCardPending}
              loadingLabel="Starting checkout…"
              className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
            >
              <Crown className="size-4" aria-hidden />
              {upgradeLabel}
            </Button>
          )}
        </div>

        <div className="mt-6 grid gap-2 min-[46rem]:min-h-[5.5rem]">
          <p className="flex flex-wrap items-baseline gap-x-0.5 gap-y-1">
            <span className="text-[2.25rem] font-extrabold leading-none tracking-tight tabular-nums text-foreground">
              {formatPhp(activePlanPrice)}
            </span>
            <span className="text-sm font-semibold text-muted-foreground">
              /mo
            </span>
            {hasPlanIntro ? (
              <span className="ml-2 text-lg font-bold text-muted-foreground/65 line-through tabular-nums">
                {formatPhp(regularPrice)}
              </span>
            ) : null}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {isSwitchTarget
              ? `Switches immediately for a fresh ${billingDays}-day cycle · Remaining days on ${activePlanName} are not refunded`
              : hasPlanIntro
                ? `${formatPhp(activePlanPrice)} for your first ${billingDays} days, then ${formatPhp(regularPrice)}/mo · Cancel anytime`
                : `Billed every ${billingDays} days · Cancel anytime`}
          </p>
        </div>

        <ul className="mt-6 grid flex-1 content-start gap-3.5">
          {plan.maxPublishedPackages === null ? (
            <FeatureRow icon={InfinityIcon} accent>
              Unlimited published packages
            </FeatureRow>
          ) : (
            <FeatureRow icon={Box} accent>
              Up to {plan.maxPublishedPackages} published packages
            </FeatureRow>
          )}
          <FeatureRow icon={ImageIcon} accent>
            Up to {plan.maxPackageGalleryImages} gallery images per package
          </FeatureRow>
          {plan.discoveryBoostWeight > 0 ? (
            <FeatureRow icon={TrendingUp} accent>
              Marketplace discovery boost
            </FeatureRow>
          ) : null}
          {plan.showVerifiedBadge ? (
            <FeatureRow icon={ShieldCheck} accent>
              Verified {plan.badgeLabel ?? plan.name} provider badge
            </FeatureRow>
          ) : null}
          {plan.analyticsLevel === "detailed" ? (
            <FeatureRow icon={BarChart3} accent>
              Conversion, popularity &amp; earnings analytics
            </FeatureRow>
          ) : null}
          <FeatureRow icon={Clock} accent>
            {graceDays}-day grace period after plan ends
          </FeatureRow>
          {plan.customHighlights.map((highlight) => (
            <FeatureRow key={highlight} icon={Sparkles} accent>
              {highlight}
            </FeatureRow>
          ))}
        </ul>

        <div className="mt-auto grid gap-2 pt-8">
          {isCurrentPlan ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-primary/15 pt-4">
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isCancelScheduled
                  ? `Ends on ${periodEndFormatted}.`
                  : "Existing published items are never auto-unpublished."}
              </p>
              <button
                type="button"
                disabled={isCancelPending || isResumePending}
                onClick={() =>
                  openCancelDialog(
                    isCancelScheduled ? "immediate" : "end_of_period",
                  )
                }
                className="shrink-0 text-xs font-semibold text-destructive underline-offset-4 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                {isCancelScheduled ? "Switch to Basic now" : "Cancel plan"}
              </button>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Existing published items are never auto-unpublished.
            </p>
          )}
        </div>
      </article>
    );
  }

  return (
    <div
      className={cn(
        "mx-auto grid w-full gap-7 py-2 sm:py-4",
        visibleCardCount > 2 ? "max-w-[76rem]" : "max-w-[53rem]",
      )}
    >
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[1.75rem] font-extrabold tracking-tight text-foreground sm:text-[2rem]">
            Subscription
          </h1>
          <Button
            type="button"
            variant="ghost"
            size="compact"
            className="h-9 min-h-9 rounded-full px-3.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
            onClick={() => router.refresh()}
          >
            <RefreshCw className="size-3.5" aria-hidden />
            Refresh status
          </Button>
        </div>

        <p className="max-w-[44rem] text-sm leading-relaxed text-muted-foreground">
          {activePaidPlans.length > 1 ? (
            headerHasIntroOffer ? (
              <>
                Start with Basic for free, or choose a paid plan starting at{" "}
                <strong className="font-semibold text-link">
                  {formatPhp(featuredIntroPrice)} in your first month
                </strong>{" "}
                to unlock higher package limits, larger galleries, discovery
                boost, and analytics.
              </>
            ) : (
              <>
                Start with Basic for free, or choose one of our paid plans to
                unlock higher package limits, larger galleries, discovery boost,
                and analytics.
              </>
            )
          ) : headerHasIntroOffer ? (
            <>
              Start with Basic for free, or try {featuredPaidPlan?.name ?? "Premium"} for only{" "}
              <strong className="font-semibold text-link">
                {formatPhp(featuredIntroPrice)} in your first month
              </strong>{" "}
              to unlock higher package capacity, larger galleries, and detailed
              analytics.
            </>
          ) : (
            <>
              Start with Basic for free, or upgrade to {featuredPaidPlan?.name ?? "Premium"} for{" "}
              <strong className="font-semibold text-link">
                {formatPhp(featuredRegularPrice)}/mo
              </strong>{" "}
              to unlock higher package capacity, larger galleries, and detailed
              analytics.
            </>
          )}
        </p>

        {workspace.premiumActive ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {isCancelScheduled ? (
              <p
                className="inline-flex w-fit flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-warning/30 bg-warning-subtle px-3.5 py-1.5 text-xs font-semibold text-warning"
                role="status"
              >
                <Clock className="size-3.5 shrink-0" aria-hidden />
                <span>
                  Cancels on {periodEndFormatted} · {activePlanName} stays active
                  until then
                </span>
              </p>
            ) : (
              <p
                className="inline-flex w-fit flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-primary/20 bg-primary-tint/70 px-3.5 py-1.5 text-xs font-semibold text-primary"
                role="status"
              >
                <Crown className="size-3.5 shrink-0" aria-hidden />
                <span>
                  {activePlanName} active · Status{" "}
                  {workspace.features.effectiveStatus}
                  {workspace.entitlement.currentPeriodEndAt
                    ? ` · Period ends ${periodEndFormatted}`
                    : ""}
                </span>
              </p>
            )}
            {canViewDetailedAnalytics ? (
              <Link
                href="/provider/reports?tab=analytics"
                className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 py-1.5 text-xs font-semibold text-link transition-colors hover:border-primary/30 hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <BarChart3 className="size-3.5 shrink-0" aria-hidden />
                <span>View Analytics in Reports</span>
                <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
              </Link>
            ) : null}
          </div>
        ) : !workspace.canPublishMore ? (
          <p
            className="mt-1 rounded-xl border border-destructive/25 bg-destructive-subtle px-3.5 py-2 text-xs font-semibold text-destructive"
            role="status"
          >
            You have reached the Basic published-package limit. Upgrade your
            plan to publish more.
          </p>
        ) : null}

        {isCurrentPlanArchived ? (
          <div
            className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-subtle px-4 py-3 text-xs text-warning"
            role="status"
          >
            <p className="font-medium">
              Your current plan ({activePlanName}) has been archived for new
              signups. You keep your current limits through {periodEndFormatted}
              , or you can switch immediately to any active plan below.
            </p>
            <div className="flex items-center gap-2">
              {isCancelScheduled ? (
                <Button
                  type="button"
                  size="compact"
                  disabled={isResumePending}
                  onClick={onResume}
                >
                  Resume {activePlanName}
                </Button>
              ) : null}
              <button
                type="button"
                disabled={isCancelPending || isResumePending}
                onClick={() =>
                  openCancelDialog(
                    isCancelScheduled ? "immediate" : "end_of_period",
                  )
                }
                className="shrink-0 font-semibold text-destructive underline-offset-4 hover:underline"
              >
                {isCancelScheduled ? "Switch to Basic now" : "Cancel plan"}
              </button>
            </div>
          </div>
        ) : null}

        {statusMessage ? (
          <p
            className="mt-1 flex items-center gap-2 rounded-xl border border-primary/25 bg-primary-tint/50 px-3.5 py-2.5 text-xs font-medium text-foreground"
            role="status"
          >
            <CheckCircle2
              className="size-4 shrink-0 text-primary"
              aria-hidden
            />
            <span>{statusMessage}</span>
          </p>
        ) : null}

        {error ? (
          <p
            className="mt-1 rounded-xl border border-destructive/25 bg-destructive-subtle px-3.5 py-2 text-xs font-medium text-destructive"
            role="alert"
          >
            {error}
          </p>
        ) : null}
      </header>

      <section
        className={cn(
          "grid gap-5 min-[46rem]:items-stretch",
          visibleCardCount > 2
            ? "min-[46rem]:grid-cols-2 min-[68rem]:grid-cols-3"
            : "min-[46rem]:grid-cols-2",
        )}
        aria-label="Subscription plans"
      >
        {/* Basic plan card */}
        <article className="flex h-full flex-col rounded-card border border-border/80 bg-card p-6 shadow-card sm:p-8">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <p className="text-sm font-semibold text-foreground">
              {basicPlan.name}
            </p>
          </div>

          <div className="mt-3.5 grid gap-1.5">
            <h2 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground sm:text-[1.625rem]">
              {basicPlan.tagline}
            </h2>
            <p className="text-[0.875rem] leading-[1.5] text-muted-foreground">
              {basicPlan.description ??
                "Everything you need to start accepting bookings."}
            </p>
          </div>

          <div className="mt-6">
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled
              className="h-11 min-h-11 rounded-full border-border/80 bg-secondary px-5 text-[0.8125rem] font-medium text-muted-foreground disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100"
            >
              {!workspace.premiumActive
                ? "Your current plan"
                : "Included with workspace"}
            </Button>
          </div>

          <div className="mt-6 grid gap-2 min-[46rem]:min-h-[5.5rem]">
            <p className="flex items-baseline gap-0.5">
              <span className="text-[2.25rem] font-extrabold leading-none tracking-tight tabular-nums text-foreground">
                {formatPhp(basicPlan.priceInCentavos)}
              </span>
              <span className="text-sm font-semibold text-muted-foreground">
                /mo
              </span>
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Free forever · No payment method required
            </p>
          </div>

          <ul className="mt-6 grid flex-1 content-start gap-3.5">
            <FeatureRow icon={Box}>
              Up to {basicPlan.maxPublishedPackages ?? 5} published packages
            </FeatureRow>
            <FeatureRow icon={ImageIcon}>
              {basicPlan.maxPackageGalleryImages} gallery photos per package
            </FeatureRow>
            <FeatureRow icon={Compass}>Standard marketplace listing</FeatureRow>
            <FeatureRow icon={Calendar}>
              Booking &amp; calendar management
            </FeatureRow>
          </ul>

          <div className="mt-auto pt-8">
            {!workspace.premiumActive &&
            workspace.publishedPackageLimit !== null ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {workspace.publishedPackageCount} of{" "}
                {workspace.publishedPackageLimit} package slots currently
                published.
              </p>
            ) : !workspace.premiumActive ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {workspace.publishedPackageCount} packages currently published.
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Basic limits apply again after your paid plan ends and grace
                expires.
              </p>
            )}
          </div>
        </article>

        {/* Active paid plan cards */}
        {activePaidPlans.map((plan) => renderPaidPlanCard(plan))}
      </section>

      <Dialog
        open={cancelDialogOpen}
        onOpenChange={(next) => {
          if (!isCancelPending) {
            setCancelDialogOpen(next);
          }
        }}
      >
        <DialogContent className="gap-0 overflow-hidden rounded-card border border-border bg-card p-0 shadow-modal sm:max-w-md">
          <div className="px-6 pb-5 pt-6 sm:px-7">
            <DialogHeader className="gap-1.5 text-left">
              <DialogTitle className="text-xl font-extrabold tracking-tight text-foreground">
                Cancel FEASTA {activePlanName}?
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
                Your existing published packages and gallery photos are never
                auto-unpublished. Basic limits will apply to new publishes once{" "}
                {activePlanName} ends.
              </DialogDescription>
            </DialogHeader>

            {isInGrace ? (
              <p className="mt-4 rounded-xl border border-warning/30 bg-warning-subtle px-3.5 py-2.5 text-xs leading-relaxed text-warning">
                Your paid period has ended and you are currently in the grace
                period. Confirming will end {activePlanName} immediately and
                switch your workspace to Basic.
              </p>
            ) : (
              <div
                className="mt-5 grid gap-2.5"
                role="radiogroup"
                aria-label="Cancellation timing"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={cancelMode === "end_of_period"}
                  disabled={isCancelPending}
                  onClick={() => setCancelMode("end_of_period")}
                  className={cn(
                    "grid gap-1 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    cancelMode === "end_of_period"
                      ? "border-primary bg-primary-tint/50 ring-1 ring-primary"
                      : "border-border/80 bg-background/60 hover:border-primary/40",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-foreground">
                    <span>Cancel at end of billing period</span>
                    <span className="rounded-full border border-link/30 bg-primary-tint px-2 py-0.5 text-[0.6875rem] font-semibold text-link">
                      Recommended
                    </span>
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    Keep {activePlanName} features until {periodEndFormatted},
                    then switch to Basic. You can resume anytime before then.
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={cancelMode === "immediate"}
                  disabled={isCancelPending}
                  onClick={() => setCancelMode("immediate")}
                  className={cn(
                    "grid gap-1 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    cancelMode === "immediate"
                      ? "border-destructive bg-destructive-subtle/70 ring-1 ring-destructive"
                      : "border-border/80 bg-background/60 hover:border-destructive/40",
                  )}
                >
                  <span className="text-sm font-bold text-foreground">
                    Switch to Basic immediately
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    End {activePlanName} access right now and return to Basic
                    immediately. Remaining days are not refunded.
                  </span>
                </button>
              </div>
            )}

            <div className="mt-4 grid gap-1.5">
              <label
                htmlFor="cancel-subscription-reason"
                className="text-xs font-semibold text-muted-foreground"
              >
                Reason (optional)
              </label>
              <textarea
                id="cancel-subscription-reason"
                rows={2}
                maxLength={500}
                value={cancelReason}
                disabled={isCancelPending}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Tell us why you're canceling"
                className="rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {cancelError ? (
              <p
                className="mt-3 text-xs font-medium text-destructive"
                role="alert"
              >
                {cancelError}
              </p>
            ) : null}
          </div>

          <DialogFooter className="border-t border-border/75 bg-card px-6 py-4 sm:justify-between sm:px-7">
            <Button
              type="button"
              variant="ghost"
              disabled={isCancelPending}
              className="h-11 min-h-11 rounded-full px-4 text-sm font-semibold"
              onClick={() => setCancelDialogOpen(false)}
            >
              Keep {activePlanName}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isCancelPending}
              loading={isCancelPending}
              loadingLabel="Canceling…"
              className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
              onClick={onConfirmCancel}
            >
              Confirm cancellation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
