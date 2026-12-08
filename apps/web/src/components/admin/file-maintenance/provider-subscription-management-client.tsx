"use client";

import {ArrowUpRight, CheckCircle2, Crown} from "lucide-react";
import Link from "next/link";
import {type ChangeEvent, type FormEvent, useMemo, useState, useTransition} from "react";

import {updateAdminProviderSubscriptionCatalogAction} from "@/app/admin/file-maintenance/actions";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import type {AdminProviderSubscriptionCatalog} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";

function pesosFromCentavos(centavos: number): string {
  return (centavos / 100).toFixed(2).replace(/\.00$/u, "");
}

/** Digits only — blocks letters and special characters while typing. */
function sanitizeWholeNumberInput(value: string): string {
  return value.replace(/\D/gu, "");
}

/**
 * Peso amount format: digits with at most one decimal point and up to 2
 * centavo places. Blocks letters/symbols; keeps a trailing "." while typing.
 */
function sanitizePesosInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/gu, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  const whole = cleaned.slice(0, firstDot);
  const fraction = cleaned.slice(firstDot + 1).replace(/\./gu, "").slice(0, 2);
  if (cleaned.endsWith(".") && fraction.length === 0) return `${whole}.`;
  return fraction.length > 0 ? `${whole}.${fraction}` : whole;
}

function centavosFromPesosInput(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/u.test(trimmed)) return null;
  const pesos = Number(trimmed);
  if (!Number.isFinite(pesos) || pesos < 0) return null;
  const centavos = Math.round(pesos * 100);
  return Number.isSafeInteger(centavos) ? centavos : null;
}

function parseWholeNumberInput(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/u.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function ProviderSubscriptionManagementClient({
  initialCatalog,
  embedded = false,
}: {
  initialCatalog: AdminProviderSubscriptionCatalog;
  embedded?: boolean;
}) {
  const [saved, setSaved] = useState(initialCatalog);
  const [basicPrice, setBasicPrice] = useState(pesosFromCentavos(initialCatalog.basic.priceInCentavos));
  const [basicLimit, setBasicLimit] = useState(String(initialCatalog.basic.maxPublishedPackages ?? 5));
  const [basicGallery, setBasicGallery] = useState(
    String(initialCatalog.basic.maxPackageGalleryImages),
  );
  const [premiumPrice, setPremiumPrice] = useState(pesosFromCentavos(initialCatalog.premium.priceInCentavos));
  const [introPrice, setIntroPrice] = useState(
    pesosFromCentavos(initialCatalog.premium.introPriceInCentavos ?? 0),
  );
  const [premiumGallery, setPremiumGallery] = useState(
    String(initialCatalog.premium.maxPackageGalleryImages),
  );
  const [boostWeight, setBoostWeight] = useState(
    String(initialCatalog.premium.discoveryBoostWeight),
  );
  const [billingDays, setBillingDays] = useState(
    String(initialCatalog.billingPeriodDays),
  );
  const [graceDays, setGraceDays] = useState(String(initialCatalog.gracePeriodDays));
  const [internalReason, setInternalReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const hasChanges = useMemo(() => {
    const basicCentavos = centavosFromPesosInput(basicPrice);
    const premiumCentavos = centavosFromPesosInput(premiumPrice);
    const introCentavos = centavosFromPesosInput(introPrice);
    return (
      basicCentavos !== saved.basic.priceInCentavos ||
      premiumCentavos !== saved.premium.priceInCentavos ||
      introCentavos !== (saved.premium.introPriceInCentavos ?? 0) ||
      Number(basicLimit) !== saved.basic.maxPublishedPackages ||
      Number(basicGallery) !== saved.basic.maxPackageGalleryImages ||
      Number(premiumGallery) !== saved.premium.maxPackageGalleryImages ||
      Number(boostWeight) !== saved.premium.discoveryBoostWeight ||
      Number(billingDays) !== saved.billingPeriodDays ||
      Number(graceDays) !== saved.gracePeriodDays
    );
  }, [
    basicGallery,
    basicLimit,
    basicPrice,
    billingDays,
    boostWeight,
    graceDays,
    introPrice,
    premiumGallery,
    premiumPrice,
    saved,
  ]);

  function syncFromCatalog(catalog: AdminProviderSubscriptionCatalog) {
    setSaved(catalog);
    setBasicPrice(pesosFromCentavos(catalog.basic.priceInCentavos));
    setBasicLimit(String(catalog.basic.maxPublishedPackages ?? 5));
    setBasicGallery(String(catalog.basic.maxPackageGalleryImages));
    setPremiumPrice(pesosFromCentavos(catalog.premium.priceInCentavos));
    setIntroPrice(pesosFromCentavos(catalog.premium.introPriceInCentavos ?? 0));
    setPremiumGallery(String(catalog.premium.maxPackageGalleryImages));
    setBoostWeight(String(catalog.premium.discoveryBoostWeight));
    setBillingDays(String(catalog.billingPeriodDays));
    setGraceDays(String(catalog.gracePeriodDays));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const basicPriceInCentavos = centavosFromPesosInput(basicPrice);
    const premiumPriceInCentavos = centavosFromPesosInput(premiumPrice);
    const premiumIntroPriceInCentavos = centavosFromPesosInput(introPrice);
    const basicMaxPublishedPackages = parseWholeNumberInput(basicLimit);
    const basicMaxPublishedAddonServices = saved.basic.maxPublishedAddonServices ?? 5;
    const basicMaxPackageGalleryImages = parseWholeNumberInput(basicGallery);
    const premiumMaxPackageGalleryImages = parseWholeNumberInput(premiumGallery);
    const premiumDiscoveryBoostWeight = parseWholeNumberInput(boostWeight);
    const billingPeriodDays = parseWholeNumberInput(billingDays);
    const gracePeriodDays = parseWholeNumberInput(graceDays);

    if (basicPriceInCentavos === null) {
      setError("Basic monthly price must be a peso amount with up to 2 decimal places (example: 0 or 499.50).");
      return;
    }
    if (premiumPriceInCentavos === null) {
      setError("Premium monthly price must be a peso amount with up to 2 decimal places (example: 999 or 999.50).");
      return;
    }
    if (premiumIntroPriceInCentavos === null) {
      setError("Premium first-month intro must be a peso amount with up to 2 decimal places (example: 499 or 499.50).");
      return;
    }
    if (
      basicMaxPublishedPackages === null ||
      basicMaxPackageGalleryImages === null ||
      premiumMaxPackageGalleryImages === null ||
      premiumDiscoveryBoostWeight === null ||
      billingPeriodDays === null ||
      gracePeriodDays === null
    ) {
      setError("Limits, boost weight, and billing days must be whole numbers only.");
      return;
    }

    startTransition(async () => {
      try {
        const result = await updateAdminProviderSubscriptionCatalogAction({
          basicPriceInCentavos,
          basicMaxPublishedPackages,
          basicMaxPublishedAddonServices,
          basicMaxPackageGalleryImages,
          premiumPriceInCentavos,
          premiumIntroPriceInCentavos,
          premiumMaxPackageGalleryImages,
          premiumDiscoveryBoostWeight,
          billingPeriodDays,
          gracePeriodDays,
          internalReason,
        });
        syncFromCatalog(result.catalog);
        setInternalReason("");
        setSuccess(
          result.changed
            ? "Provider subscription catalog saved. Active Premium periods keep their frozen price until renewal."
            : "No subscription catalog changes to save.",
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save subscription catalog.");
      }
    });
  }

  function onPesosChange(setter: (value: string) => void) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setter(sanitizePesosInput(event.target.value));
      setError(null);
      setSuccess(null);
    };
  }

  function onWholeNumberChange(setter: (value: string) => void) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setter(sanitizeWholeNumberInput(event.target.value));
      setError(null);
      setSuccess(null);
    };
  }

  function onPesosBlur(value: string, setter: (value: string) => void) {
    const centavos = centavosFromPesosInput(value);
    if (centavos !== null) setter(pesosFromCentavos(centavos));
  }

  return (
    <section className={embedded ? "grid min-w-0 gap-5" : "grid gap-4"} aria-labelledby="provider-subscription-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary-strong">
            <Crown aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 id="provider-subscription-title" className="text-xl font-bold tracking-tight text-foreground">
              Provider subscriptions
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Maintain Basic and Premium plans, billing period, publish limits, gallery caps, discovery boost, and grace period.
              Catalog version {saved.catalogVersion}
              {saved.updatedAt
                ? ` · Last updated ${new Intl.DateTimeFormat("en-PH", {dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila"}).format(new Date(saved.updatedAt))}`
                : " · Using initial defaults until saved by an admin"}
              .
            </p>
          </div>
        </div>
        <Button asChild variant="secondary" size="compact">
          <Link href="/admin/payments?tab=subscriptions">
            Subscription payments &amp; wallet
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </Link>
        </Button>
      </div>

      <form
        className={
          embedded
            ? "grid gap-4 rounded-xl border border-border/80 bg-secondary/25 p-4 sm:p-5"
            : "grid gap-4 rounded-card border border-border bg-card p-5"
        }
        onSubmit={onSubmit}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <fieldset className="grid content-start gap-3 rounded-xl border border-border bg-muted/20 p-4">
            <legend className="px-1 text-sm font-bold text-foreground">Basic plan</legend>
            <p className="text-xs leading-5 text-muted-foreground">
              Free tier limits for published packages and gallery images.
            </p>
            <div className="grid gap-3">
              <label className="grid gap-1.5 text-sm font-semibold">
                Basic monthly price (₱)
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={basicPrice}
                  onChange={onPesosChange(setBasicPrice)}
                  onBlur={() => onPesosBlur(basicPrice, setBasicPrice)}
                  disabled={isPending}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold">
                Basic published package limit
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={basicLimit}
                  onChange={onWholeNumberChange(setBasicLimit)}
                  disabled={isPending}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold">
                Basic package gallery images
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={basicGallery}
                  onChange={onWholeNumberChange(setBasicGallery)}
                  disabled={isPending}
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="grid content-start gap-3 rounded-xl border border-border bg-muted/20 p-4">
            <legend className="px-1 text-sm font-bold text-foreground">Premium plan</legend>
            <p className="text-xs leading-5 text-muted-foreground">
              Paid tier pricing, intro offer, gallery cap, and discovery boost.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-semibold">
                Premium monthly price (₱)
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={premiumPrice}
                  onChange={onPesosChange(setPremiumPrice)}
                  onBlur={() => onPesosBlur(premiumPrice, setPremiumPrice)}
                  disabled={isPending}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold">
                Premium first-month intro (₱)
                <Input
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={introPrice}
                  onChange={onPesosChange(setIntroPrice)}
                  onBlur={() => onPesosBlur(introPrice, setIntroPrice)}
                  disabled={isPending}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold">
                Premium package gallery images
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={premiumGallery}
                  onChange={onWholeNumberChange(setPremiumGallery)}
                  disabled={isPending}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-semibold">
                Premium discovery boost weight
                <Input
                  inputMode="numeric"
                  autoComplete="off"
                  value={boostWeight}
                  onChange={onWholeNumberChange(setBoostWeight)}
                  disabled={isPending}
                />
              </label>
            </div>
          </fieldset>
        </div>

        <fieldset className="grid content-start gap-3 rounded-xl border border-border bg-muted/20 p-4">
          <legend className="px-1 text-sm font-bold text-foreground">Billing defaults</legend>
          <p className="text-xs leading-5 text-muted-foreground">
            Shared period settings that apply across subscription plans.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-semibold">
              Billing period (days)
              <Input
                inputMode="numeric"
                autoComplete="off"
                value={billingDays}
                onChange={onWholeNumberChange(setBillingDays)}
                disabled={isPending}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
              Grace period (days)
              <Input
                inputMode="numeric"
                autoComplete="off"
                value={graceDays}
                onChange={onWholeNumberChange(setGraceDays)}
                disabled={isPending}
              />
            </label>
          </div>
        </fieldset>

        <label className="grid gap-1.5 text-sm font-semibold">
          Internal reason
          <Textarea
            value={internalReason}
            onChange={(e) => setInternalReason(e.target.value)}
            disabled={isPending}
            rows={3}
            placeholder="Why this catalog change is being made"
          />
        </label>

        {error ? <p role="alert" className="text-sm font-semibold text-destructive">{error}</p> : null}
        {success ? (
          <p role="status" className="inline-flex items-center gap-2 text-sm font-semibold text-success">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            {success}
          </p>
        ) : null}

        <div className="flex justify-end">
          <Button type="submit" disabled={isPending || !hasChanges || internalReason.trim().length < 8}>
            {isPending ? "Saving…" : "Save subscription catalog"}
          </Button>
        </div>
      </form>
    </section>
  );
}
