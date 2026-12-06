"use client";

import {CheckCircle2, Crown, Loader2} from "lucide-react";
import {useRouter} from "next/navigation";
import {useState, useTransition} from "react";

import {Button} from "@/components/ui/button";
import {createProviderSubscriptionCheckout} from "@/lib/provider/subscription/provider-subscription-client";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {ProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
  }).format(new Date(ms));
}

export function ProviderSubscriptionPanel({
  workspace,
  analytics,
}: {
  workspace: ProviderSubscriptionWorkspace;
  analytics: ProviderSubscriptionAnalytics;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const packageUsageLabel =
    workspace.publishedPackageLimit === null
      ? `${workspace.publishedPackageCount} published · Unlimited`
      : `${workspace.publishedPackageCount} of ${workspace.publishedPackageLimit} published`;

  function onUpgrade() {
    setError(null);
    startTransition(async () => {
      try {
        const checkout = await createProviderSubscriptionCheckout();
        window.location.assign(checkout.checkoutUrl);
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not start Premium checkout. Please try again.",
        );
      }
    });
  }

  return (
    <div className="grid gap-6">
      <header className="grid gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          Subscription
        </h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Basic includes limited publishes and gallery slots. Premium unlocks unlimited
          publishes, larger galleries, discovery boost, and detailed analytics.
          Sandbox checkout only in this environment.
        </p>
      </header>

      <section
        className="grid gap-4 rounded-card border border-border bg-card p-5 sm:grid-cols-2"
        aria-labelledby="current-plan-title"
      >
        <div className="grid gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Current plan
          </p>
          <h2 id="current-plan-title" className="flex items-center gap-2 text-xl font-extrabold text-foreground">
            {workspace.premiumActive ? (
              <>
                <Crown className="size-5 text-brand" aria-hidden />
                Premium
              </>
            ) : (
              "Basic"
            )}
          </h2>
          <p className="text-sm text-muted-foreground">
            Status: {workspace.features.effectiveStatus}
            {workspace.premiumActive
              ? ` · Period ends ${formatDate(workspace.entitlement.currentPeriodEndAt)}`
              : null}
          </p>
          <p className="text-sm text-foreground">
            Packages: <span className="font-semibold">{packageUsageLabel}</span>
          </p>
          <p className="text-sm text-foreground">
            Gallery limit:{" "}
            <span className="font-semibold">
              {workspace.features.maxPackageGalleryImages} images
            </span>
          </p>
          {!workspace.canPublishMore ? (
            <p className="text-sm text-destructive" role="status">
              You have reached the Basic published-package limit. Upgrade to Premium
              to publish more.
            </p>
          ) : null}
        </div>

        <div className="grid gap-3 self-start rounded-lg border border-border bg-muted/40 p-4">
          <p className="text-sm font-semibold text-foreground">Premium</p>
          <p className="text-2xl font-extrabold text-foreground">
            {formatPhp(workspace.checkoutPriceInCentavos)}
            <span className="ml-1 text-sm font-medium text-muted-foreground">
              / {workspace.catalog.billingPeriodDays} days
            </span>
          </p>
          {workspace.usingIntroPrice ? (
            <p className="text-sm text-muted-foreground">
              Intro price · then {formatPhp(workspace.catalog.premium.priceInCentavos)} / period
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Regular Premium price</p>
          )}
          <ul className="grid gap-1.5 text-sm text-muted-foreground">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
              Unlimited published packages and addon services
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
              Up to {workspace.catalog.premium.maxPackageGalleryImages} gallery images
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
              Marketplace discovery boost + Premium badge
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
              Detailed analytics
            </li>
          </ul>
          {workspace.premiumActive ? (
            <Button type="button" variant="secondary" disabled>
              Premium active
            </Button>
          ) : (
            <Button type="button" onClick={onUpgrade} disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Starting checkout…
                </>
              ) : (
                "Upgrade to Premium (sandbox)"
              )}
            </Button>
          )}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </section>

      <section className="grid gap-2 rounded-card border border-border bg-card p-5 sm:grid-cols-2">
        <div>
          <h3 className="font-extrabold text-foreground">Basic</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatPhp(workspace.catalog.basic.priceInCentavos)} · up to{" "}
            {workspace.catalog.basic.maxPublishedPackages ?? 5} packages ·{" "}
            {workspace.catalog.basic.maxPublishedAddonServices ?? 5} services ·{" "}
            {workspace.catalog.basic.maxPackageGalleryImages} gallery images
          </p>
        </div>
        <div>
          <h3 className="font-extrabold text-foreground">Grace period</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            After Premium ends, features stay active for {workspace.catalog.gracePeriodDays} days.
            Existing published items are never auto-unpublished.
          </p>
        </div>
      </section>

      <section
        className="grid gap-3 rounded-card border border-border bg-card p-5"
        aria-labelledby="subscription-analytics-title"
      >
        <div>
          <h2 id="subscription-analytics-title" className="text-lg font-extrabold text-foreground">
            Analytics
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {analytics.available
              ? "Detailed Premium analytics from trusted booking and earnings records."
              : "Upgrade to Premium for conversion, package popularity, and earnings trends."}
          </p>
        </div>
        {analytics.available ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Requests</p>
              <p className="mt-1 text-2xl font-extrabold">{analytics.requestCount}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Accepted</p>
              <p className="mt-1 text-2xl font-extrabold">{analytics.acceptedCount}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Paid / completed</p>
              <p className="mt-1 text-2xl font-extrabold">
                {analytics.paidOrCompletedCount}
                {analytics.conversionRate !== null ? (
                  <span className="ml-2 text-sm font-semibold text-muted-foreground">
                    ({analytics.conversionRate}%)
                  </span>
                ) : null}
              </p>
            </div>
            <div className="sm:col-span-2">
              <h3 className="text-sm font-extrabold">Top packages</h3>
              {analytics.topPackages.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">No package request history yet.</p>
              ) : (
                <ul className="mt-2 grid gap-1 text-sm">
                  {analytics.topPackages.map((row) => (
                    <li key={row.name} className="flex justify-between gap-3">
                      <span className="truncate">{row.name}</span>
                      <span className="shrink-0 font-semibold">{row.requestCount}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="text-sm font-extrabold">Earnings trend</h3>
              {analytics.earningsTrend.length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">No earnings history yet.</p>
              ) : (
                <ul className="mt-2 grid gap-1 text-sm">
                  {analytics.earningsTrend.map((row) => (
                    <li key={row.month} className="flex justify-between gap-3">
                      <span>{row.month}</span>
                      <span className="font-semibold">{formatPhp(row.amountInCentavos)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </section>

      <div>
        <Button
          type="button"
          variant="ghost"
          size="compact"
          onClick={() => router.refresh()}
        >
          Refresh status
        </Button>
      </div>
    </div>
  );
}
