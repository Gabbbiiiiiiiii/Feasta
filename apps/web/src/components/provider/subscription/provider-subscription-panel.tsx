"use client";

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
  Layers,
  RefreshCw,
  ShieldCheck,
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
  const [isPending, startTransition] = useTransition();
  const [isCancelPending, startCancelTransition] = useTransition();
  const [isResumePending, startResumeTransition] = useTransition();

  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelMode, setCancelMode] =
    useState<ProviderSubscriptionCancelMode>("end_of_period");
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  const basicLimit = workspace.catalog.basic.maxPublishedPackages ?? 5;
  const basicAddons = workspace.catalog.basic.maxPublishedAddonServices ?? 5;
  const basicGallery = workspace.catalog.basic.maxPackageGalleryImages;
  const premiumGallery = workspace.catalog.premium.maxPackageGalleryImages;
  const billingDays = workspace.catalog.billingPeriodDays;
  const graceDays = workspace.catalog.gracePeriodDays;
  const introPrice = workspace.catalog.premium.introPriceInCentavos ?? 0;
  const regularPrice = workspace.catalog.premium.priceInCentavos;

  const hasIntroOffer =
    workspace.usingIntroPrice && introPrice > 0 && introPrice < regularPrice;
  const activePremiumPrice = hasIntroOffer ? introPrice : regularPrice;
  const discountPercent = hasIntroOffer
    ? Math.round(((regularPrice - introPrice) / regularPrice) * 100)
    : 0;

  const isCancelScheduled =
    workspace.premiumActive &&
    workspace.features.effectiveStatus === "active" &&
    workspace.entitlement.cancelAtPeriodEnd === true;
  const isInGrace =
    workspace.premiumActive && workspace.features.effectiveStatus === "grace";
  const periodEndFormatted = formatDate(
    workspace.entitlement.currentPeriodEndAt,
  );

  function onUpgrade() {
    setError(null);
    setStatusMessage(null);
    startTransition(async () => {
      try {
        const checkout = await createProviderSubscriptionCheckout();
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
            : "Could not start Premium checkout. Please try again.",
        );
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
            "Your Premium plan has been canceled and your workspace is now on Basic. Existing published items remain live.",
          );
        } else {
          setStatusMessage(
            result.currentPeriodEndAt
              ? `Cancellation scheduled. Premium stays active until ${formatDate(result.currentPeriodEndAt)}, then switches to Basic.`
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
            ? `Premium resumed. Your plan stays active through ${formatDate(result.currentPeriodEndAt)}.`
            : "Premium resumed. Your cancellation has been undone.",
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

  return (
    <div className="mx-auto grid w-full max-w-[53rem] gap-7 py-2 sm:py-4">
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

        <p className="max-w-[40rem] text-sm leading-relaxed text-muted-foreground">
          {hasIntroOffer ? (
            <>
              Start with Basic for free, or try Premium for only{" "}
              <strong className="font-semibold text-link">
                {formatPhp(introPrice)} in your first month
              </strong>{" "}
              to unlock unlimited packages, larger galleries, and detailed
              analytics.
            </>
          ) : (
            <>
              Start with Basic for free, or upgrade to Premium for{" "}
              <strong className="font-semibold text-link">
                {formatPhp(regularPrice)}/mo
              </strong>{" "}
              to unlock unlimited packages, larger galleries, and detailed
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
                  Cancels on {periodEndFormatted} · Premium stays active until
                  then
                </span>
              </p>
            ) : (
              <p
                className="inline-flex w-fit flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-primary/20 bg-primary-tint/70 px-3.5 py-1.5 text-xs font-semibold text-primary"
                role="status"
              >
                <Crown className="size-3.5 shrink-0" aria-hidden />
                <span>
                  Premium active · Status {workspace.features.effectiveStatus}
                  {workspace.entitlement.currentPeriodEndAt
                    ? ` · Period ends ${periodEndFormatted}`
                    : ""}
                </span>
              </p>
            )}
            <Link
              href="/provider/reports?tab=analytics"
              className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card px-3.5 py-1.5 text-xs font-semibold text-link transition-colors hover:border-primary/30 hover:bg-primary-tint/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BarChart3 className="size-3.5 shrink-0" aria-hidden />
              <span>View Analytics in Reports</span>
              <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
            </Link>
          </div>
        ) : !workspace.canPublishMore ? (
          <p
            className="mt-1 rounded-xl border border-destructive/25 bg-destructive-subtle px-3.5 py-2 text-xs font-semibold text-destructive"
            role="status"
          >
            You have reached the Basic published-package limit. Upgrade to
            Premium to publish more.
          </p>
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
      </header>

      <section
        className="grid gap-5 min-[46rem]:grid-cols-2 min-[46rem]:items-stretch"
        aria-label="Subscription plans"
      >
        {/* Basic plan card */}
        <article className="flex h-full flex-col rounded-card border border-border/80 bg-card p-6 shadow-card sm:p-8">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <p className="text-sm font-semibold text-foreground">Basic</p>
          </div>

          <div className="mt-3.5 grid gap-1.5">
            <h2 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground sm:text-[1.625rem]">
              Essential storefront
            </h2>
            <p className="text-[0.875rem] leading-[1.5] text-muted-foreground">
              Everything you need to start accepting bookings.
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
                {formatPhp(workspace.catalog.basic.priceInCentavos)}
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
              Up to {basicLimit} published packages
            </FeatureRow>
            <FeatureRow icon={Layers}>
              Up to {basicAddons} addon services
            </FeatureRow>
            <FeatureRow icon={ImageIcon}>
              {basicGallery} gallery photos per package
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
                Basic limits apply again after Premium ends and grace expires.
              </p>
            )}
          </div>
        </article>

        {/* Premium plan card */}
        <article className="flex h-full flex-col rounded-card border border-primary/30 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_22%,var(--card))_100%)] p-6 shadow-card sm:p-8">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <p className="text-sm font-semibold text-foreground">Premium</p>
            {hasIntroOffer && discountPercent > 0 ? (
              <span className="inline-flex shrink-0 items-center rounded-full border border-link/30 bg-primary-tint/90 px-3 py-1 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-link">
                {discountPercent}% OFF FIRST MONTH
              </span>
            ) : null}
          </div>

          <div className="mt-3.5 grid gap-1.5">
            <h2 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground sm:text-[1.625rem]">
              Unlimited growth
            </h2>
            <p className="text-[0.875rem] leading-[1.5] text-muted-foreground">
              {hasIntroOffer ? (
                <>
                  Try Premium for only{" "}
                  <strong className="font-semibold text-link">
                    {formatPhp(introPrice)}
                  </strong>{" "}
                  in your first month.
                </>
              ) : (
                "Unlimited packages, larger galleries, and priority discovery."
              )}
            </p>
          </div>

          <div className="mt-6">
            {isCancelScheduled ? (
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
                Resume Premium
              </Button>
            ) : workspace.premiumActive ? (
              <Button
                type="button"
                variant="secondary"
                fullWidth
                disabled
                className="h-11 min-h-11 rounded-full border-primary/25 bg-primary-tint px-5 text-sm font-semibold text-primary disabled:bg-primary-tint disabled:text-primary disabled:opacity-100"
              >
                <Crown className="size-4" aria-hidden />
                Premium active
              </Button>
            ) : (
              <Button
                type="button"
                fullWidth
                onClick={onUpgrade}
                disabled={isPending}
                loading={isPending}
                loadingLabel="Starting checkout…"
                className="h-11 min-h-11 rounded-full px-5 text-sm font-semibold"
              >
                <Crown className="size-4" aria-hidden />
                {hasIntroOffer
                  ? `Try first month for only ${formatPhp(introPrice)}`
                  : "Upgrade to Premium"}
              </Button>
            )}
          </div>

          <div className="mt-6 grid gap-2 min-[46rem]:min-h-[5.5rem]">
            <p className="flex flex-wrap items-baseline gap-x-0.5 gap-y-1">
              <span className="text-[2.25rem] font-extrabold leading-none tracking-tight tabular-nums text-foreground">
                {formatPhp(activePremiumPrice)}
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
                ? `${formatPhp(introPrice)} for your first ${billingDays} days, then ${formatPhp(regularPrice)}/mo · Cancel anytime`
                : `Billed every ${billingDays} days · Cancel anytime`}
            </p>
          </div>

          <ul className="mt-6 grid flex-1 content-start gap-3.5">
            <FeatureRow icon={InfinityIcon} accent>
              Unlimited published packages &amp; addons
            </FeatureRow>
            <FeatureRow icon={ImageIcon} accent>
              Up to {premiumGallery} gallery images per package
            </FeatureRow>
            <FeatureRow icon={TrendingUp} accent>
              Marketplace discovery boost
            </FeatureRow>
            <FeatureRow icon={ShieldCheck} accent>
              Verified Premium provider badge
            </FeatureRow>
            <FeatureRow icon={BarChart3} accent>
              Conversion, popularity &amp; earnings analytics
            </FeatureRow>
            <FeatureRow icon={Clock} accent>
              {graceDays}-day grace period after plan ends
            </FeatureRow>
          </ul>

          <div className="mt-auto grid gap-2 pt-8">
            {workspace.premiumActive ? (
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
            {error ? (
              <p
                className="mt-1 text-xs font-medium text-destructive"
                role="alert"
              >
                {error}
              </p>
            ) : null}
          </div>
        </article>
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
                Cancel FEASTA Premium?
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
                Your existing published packages, addon services, and gallery
                photos are never auto-unpublished. Basic limits will apply to
                new publishes once Premium ends.
              </DialogDescription>
            </DialogHeader>

            {isInGrace ? (
              <p className="mt-4 rounded-xl border border-warning/30 bg-warning-subtle px-3.5 py-2.5 text-xs leading-relaxed text-warning">
                Your paid period has ended and you are currently in the grace
                period. Confirming will end Premium immediately and switch your
                workspace to Basic.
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
                    Keep Premium features until {periodEndFormatted}, then
                    switch to Basic. You can resume anytime before then.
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
                    End Premium access right now and return to Basic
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
              Keep Premium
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
