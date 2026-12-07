"use client";

import {ArrowUpRight, CheckCircle2, Crown} from "lucide-react";
import Link from "next/link";
import {type FormEvent, useMemo, useState, useTransition} from "react";

import {updateAdminProviderSubscriptionCatalogAction} from "@/app/admin/file-maintenance/actions";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import type {AdminProviderSubscriptionCatalog} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";

function pesosFromCentavos(centavos: number): string {
  return (centavos / 100).toFixed(2).replace(/\.00$/u, "");
}

function centavosFromPesosInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const pesos = Number(trimmed);
  if (!Number.isFinite(pesos) || pesos < 0) return null;
  const centavos = Math.round(pesos * 100);
  return Number.isSafeInteger(centavos) ? centavos : null;
}

export function ProviderSubscriptionManagementClient({
  initialCatalog,
}: {
  initialCatalog: AdminProviderSubscriptionCatalog;
}) {
  const [saved, setSaved] = useState(initialCatalog);
  const [basicPrice, setBasicPrice] = useState(pesosFromCentavos(initialCatalog.basic.priceInCentavos));
  const [basicLimit, setBasicLimit] = useState(String(initialCatalog.basic.maxPublishedPackages ?? 5));
  const [basicAddonLimit, setBasicAddonLimit] = useState(
    String(initialCatalog.basic.maxPublishedAddonServices ?? 5),
  );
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
      Number(basicAddonLimit) !== saved.basic.maxPublishedAddonServices ||
      Number(basicGallery) !== saved.basic.maxPackageGalleryImages ||
      Number(premiumGallery) !== saved.premium.maxPackageGalleryImages ||
      Number(boostWeight) !== saved.premium.discoveryBoostWeight ||
      Number(billingDays) !== saved.billingPeriodDays ||
      Number(graceDays) !== saved.gracePeriodDays
    );
  }, [
    basicAddonLimit,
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
    setBasicAddonLimit(String(catalog.basic.maxPublishedAddonServices ?? 5));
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
    const basicMaxPublishedPackages = Number(basicLimit);
    const basicMaxPublishedAddonServices = Number(basicAddonLimit);
    const basicMaxPackageGalleryImages = Number(basicGallery);
    const premiumMaxPackageGalleryImages = Number(premiumGallery);
    const premiumDiscoveryBoostWeight = Number(boostWeight);
    const billingPeriodDays = Number(billingDays);
    const gracePeriodDays = Number(graceDays);

    if (
      basicPriceInCentavos === null ||
      premiumPriceInCentavos === null ||
      premiumIntroPriceInCentavos === null ||
      !Number.isSafeInteger(basicMaxPublishedPackages) ||
      !Number.isSafeInteger(basicMaxPublishedAddonServices) ||
      !Number.isSafeInteger(basicMaxPackageGalleryImages) ||
      !Number.isSafeInteger(premiumMaxPackageGalleryImages) ||
      !Number.isSafeInteger(premiumDiscoveryBoostWeight) ||
      !Number.isSafeInteger(billingPeriodDays) ||
      !Number.isSafeInteger(gracePeriodDays)
    ) {
      setError("Enter valid peso amounts and whole-number feature limits.");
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

  return (
    <section className="grid gap-4" aria-labelledby="provider-subscription-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary-strong">
            <Crown aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2 id="provider-subscription-title" className="text-lg font-extrabold text-foreground">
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

      <form className="grid gap-4 rounded-card border border-border bg-card p-5" onSubmit={onSubmit}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-semibold">
            Basic monthly price (₱)
            <Input inputMode="decimal" value={basicPrice} onChange={(e) => setBasicPrice(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Basic published package limit
            <Input inputMode="numeric" value={basicLimit} onChange={(e) => setBasicLimit(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Basic published addon service limit
            <Input inputMode="numeric" value={basicAddonLimit} onChange={(e) => setBasicAddonLimit(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Basic package gallery images
            <Input inputMode="numeric" value={basicGallery} onChange={(e) => setBasicGallery(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Premium monthly price (₱)
            <Input inputMode="decimal" value={premiumPrice} onChange={(e) => setPremiumPrice(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Premium first-month intro (₱)
            <Input inputMode="decimal" value={introPrice} onChange={(e) => setIntroPrice(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Premium package gallery images
            <Input inputMode="numeric" value={premiumGallery} onChange={(e) => setPremiumGallery(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Premium discovery boost weight
            <Input inputMode="numeric" value={boostWeight} onChange={(e) => setBoostWeight(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Billing period (days)
            <Input inputMode="numeric" value={billingDays} onChange={(e) => setBillingDays(e.target.value)} disabled={isPending} />
          </label>
          <label className="grid gap-1.5 text-sm font-semibold">
            Grace period (days)
            <Input inputMode="numeric" value={graceDays} onChange={(e) => setGraceDays(e.target.value)} disabled={isPending} />
          </label>
        </div>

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
