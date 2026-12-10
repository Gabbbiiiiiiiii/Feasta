"use client";

import {
  BarChart3,
  Box,
  CheckCircle2,
  ChevronLeft,
  CreditCard,
  FlaskConical,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Smartphone,
  TrendingUp,
  Wallet,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import {useState} from "react";

import {completeProviderSubscriptionSandboxCheckoutAction} from "@/app/provider/subscription/actions";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";

type PaymentMethodId = "gcash" | "card" | "maya";

type CardPreset = {
  id: string;
  brand: string;
  title: string;
  detail: string;
  caption: string;
};

const PAYMENT_METHOD_OPTIONS: ReadonlyArray<{
  id: PaymentMethodId;
  label: string;
  icon: typeof Smartphone;
}> = [
  {id: "gcash", label: "GCash", icon: Smartphone},
  {id: "card", label: "Bank / Card", icon: CreditCard},
  {id: "maya", label: "Maya", icon: Wallet},
];

const CARD_PRESETS: readonly CardPreset[] = [
  {
    id: "visa",
    brand: "VISA",
    title: "Visa",
    detail: "•••• 4242",
    caption: "Test Visa debit/credit · Exp 12/28",
  },
  {
    id: "mastercard",
    brand: "MC",
    title: "Mastercard",
    detail: "•••• 5555",
    caption: "Test Mastercard · Exp 08/29",
  },
  {
    id: "bank",
    brand: "BPI",
    title: "BPI Online Banking",
    detail: "•••• 8910",
    caption: "Direct Philippine bank transfer (test)",
  },
];

export type ProviderSubscriptionBillingProfile = {
  name: string;
  address: string;
  city: string;
  province: string;
  phone: string;
  tin: string;
};

type ProviderSubscriptionSandboxCheckoutClientProps = {
  paymentId: string;
  checkoutSessionId: string;
  planName?: string;
  maxPublishedPackages?: number | null;
  hasDiscoveryBoost?: boolean;
  hasDetailedAnalytics?: boolean;
  isPlanSwitch?: boolean;
  amountFormatted: string;
  regularAmountFormatted: string;
  discountFormatted: string | null;
  usingIntro: boolean;
  billingPeriodDays: number;
  gracePeriodDays: number;
  premiumGalleryLimit: number;
  status: string;
  billingProfile: ProviderSubscriptionBillingProfile;
};

export function ProviderSubscriptionSandboxCheckoutClient({
  paymentId,
  checkoutSessionId,
  planName = "Premium",
  maxPublishedPackages = null,
  hasDiscoveryBoost = true,
  hasDetailedAnalytics = true,
  isPlanSwitch = false,
  amountFormatted,
  regularAmountFormatted,
  discountFormatted,
  usingIntro,
  billingPeriodDays,
  gracePeriodDays,
  premiumGalleryLimit,
  status,
  billingProfile,
}: ProviderSubscriptionSandboxCheckoutClientProps) {
  const [selectedMethod, setSelectedMethod] =
    useState<PaymentMethodId>("gcash");
  const [cardPresetIndex, setCardPresetIndex] = useState(0);
  const [walletPhone, setWalletPhone] = useState(
    billingProfile.phone || "0917 000 4242",
  );
  const [editingWallet, setEditingWallet] = useState(false);

  const [billingName, setBillingName] = useState(billingProfile.name);
  const [billingAddress, setBillingAddress] = useState(billingProfile.address);
  const [billingCity, setBillingCity] = useState(billingProfile.city);
  const [billingProvince, setBillingProvince] = useState(
    billingProfile.province,
  );
  const [editingBilling, setEditingBilling] = useState(false);

  const [includeTaxId, setIncludeTaxId] = useState(false);
  const [taxId, setTaxId] = useState(billingProfile.tin);

  const [submittingOutcome, setSubmittingOutcome] = useState<
    "paid" | "failed" | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedSimulated, setFailedSimulated] = useState(status === "failed");

  const isAlreadyPaid = status === "paid";
  const canAct = !isAlreadyPaid && status === "pending" && !failedSimulated;

  const activeCardPreset = CARD_PRESETS[cardPresetIndex] ?? CARD_PRESETS[0];
  const selectedMethodLabel =
    selectedMethod === "gcash"
      ? "GCash"
      : selectedMethod === "maya"
        ? "Maya"
        : activeCardPreset.title;

  const cityProvinceLine = [billingCity, billingProvince]
    .filter((part) => part.trim().length > 0)
    .join(", ");

  async function handleOutcome(outcome: "paid" | "failed") {
    if (submittingOutcome !== null || !canAct) return;
    setSubmittingOutcome(outcome);
    setErrorMessage(null);

    try {
      await completeProviderSubscriptionSandboxCheckoutAction({
        paymentId,
        outcome,
        paymentMethod: selectedMethod,
      });

      if (outcome === "paid") {
        window.location.assign("/provider/subscription?upgraded=1");
        return;
      }

      setFailedSimulated(true);
      setSubmittingOutcome(null);
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "We couldn't complete this checkout payment. Please try again.",
      );
      setSubmittingOutcome(null);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-[56rem] gap-7 py-2 sm:py-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Link
            href="/provider/subscription"
            aria-label="Back to subscription"
            className="inline-flex size-9 items-center justify-center rounded-full border border-border/80 bg-card text-foreground transition-colors hover:border-primary/40 hover:bg-primary-tint/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </Link>
          <h1 className="text-[1.5rem] font-extrabold tracking-tight text-foreground sm:text-[1.75rem]">
            Configure your plan
          </h1>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary-tint/70 px-3 py-1 text-xs font-semibold text-primary">
          <FlaskConical className="size-3.5 shrink-0" aria-hidden />
          FEASTA Sandbox · No real charge
        </span>
      </header>

      <div className="grid gap-6 min-[48rem]:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] min-[48rem]:items-start">
        {/* Left column: Payment method, billing address, tax ID */}
        <div className="grid gap-6">
          <section className="grid gap-3" aria-labelledby="checkout-pay-with-title">
            <h2
              id="checkout-pay-with-title"
              className="text-sm font-bold text-foreground"
            >
              Pay with
            </h2>

            <div
              className="grid grid-cols-3 gap-3"
              role="radiogroup"
              aria-label="Payment method"
            >
              {PAYMENT_METHOD_OPTIONS.map((option) => {
                const Icon = option.icon;
                const selected = selectedMethod === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={submittingOutcome !== null}
                    onClick={() => {
                      setSelectedMethod(option.id);
                      setEditingWallet(false);
                    }}
                    className={cn(
                      "flex flex-col items-start gap-2.5 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                      selected
                        ? "border-primary bg-primary-tint/55 text-foreground ring-1 ring-primary"
                        : "border-border/80 bg-card text-muted-foreground hover:border-primary/40 hover:bg-primary-tint/20 hover:text-foreground",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        selected ? "text-primary" : "text-muted-foreground",
                      )}
                      strokeWidth={1.9}
                      aria-hidden
                    />
                    <span className="text-[0.8125rem] font-semibold leading-tight">
                      {option.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected payment instrument card */}
            <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
              {selectedMethod === "card" ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-7 min-w-11 shrink-0 items-center justify-center rounded-md bg-primary px-2 text-[0.6875rem] font-extrabold tracking-wider text-primary-foreground">
                      {activeCardPreset.brand}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        {activeCardPreset.title}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {activeCardPreset.detail} · {activeCardPreset.caption}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={submittingOutcome !== null}
                    onClick={() =>
                      setCardPresetIndex(
                        (current) => (current + 1) % CARD_PRESETS.length,
                      )
                    }
                    className="shrink-0 text-xs font-semibold text-link hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Switch
                  </button>
                </div>
              ) : (
                <div className="grid gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "inline-flex h-7 min-w-12 shrink-0 items-center justify-center rounded-md px-2 text-[0.6875rem] font-extrabold tracking-wide",
                          selectedMethod === "gcash"
                            ? "bg-info-subtle text-info"
                            : "bg-primary-tint text-primary",
                        )}
                      >
                        {selectedMethod === "gcash" ? "GCash" : "MAYA"}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">
                          {selectedMethod === "gcash"
                            ? "GCash e-wallet"
                            : "Maya Wallet"}
                        </p>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">
                          {walletPhone} · Instant sandbox authorization
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={submittingOutcome !== null}
                      onClick={() => setEditingWallet((value) => !value)}
                      className="shrink-0 text-xs font-semibold text-link hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {editingWallet ? "Done" : "Change"}
                    </button>
                  </div>

                  {editingWallet ? (
                    <div className="grid gap-1.5 border-t border-border/70 pt-3">
                      <label
                        htmlFor="checkout-wallet-phone"
                        className="text-xs font-semibold text-muted-foreground"
                      >
                        {selectedMethod === "gcash" ? "GCash" : "Maya"} mobile
                        number
                      </label>
                      <input
                        id="checkout-wallet-phone"
                        type="tel"
                        value={walletPhone}
                        onChange={(event) => setWalletPhone(event.target.value)}
                        placeholder="0917 000 4242"
                        className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </section>

          {/* Billing address */}
          <section
            className="grid gap-3"
            aria-labelledby="checkout-billing-address-title"
          >
            <h2
              id="checkout-billing-address-title"
              className="text-sm font-bold text-foreground"
            >
              Billing address
            </h2>

            <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs">
              {editingBilling ? (
                <div className="grid gap-3">
                  <div className="grid gap-1">
                    <label
                      htmlFor="billing-name"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Business or full name
                    </label>
                    <input
                      id="billing-name"
                      type="text"
                      value={billingName}
                      onChange={(event) => setBillingName(event.target.value)}
                      className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <div className="grid gap-1">
                    <label
                      htmlFor="billing-street"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Street / Barangay address
                    </label>
                    <input
                      id="billing-street"
                      type="text"
                      value={billingAddress}
                      onChange={(event) =>
                        setBillingAddress(event.target.value)
                      }
                      className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-1">
                      <label
                        htmlFor="billing-city"
                        className="text-xs font-semibold text-muted-foreground"
                      >
                        City / Municipality
                      </label>
                      <input
                        id="billing-city"
                        type="text"
                        value={billingCity}
                        onChange={(event) => setBillingCity(event.target.value)}
                        className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                    <div className="grid gap-1">
                      <label
                        htmlFor="billing-province"
                        className="text-xs font-semibold text-muted-foreground"
                      >
                        Province
                      </label>
                      <input
                        id="billing-province"
                        type="text"
                        value={billingProvince}
                        onChange={(event) =>
                          setBillingProvince(event.target.value)
                        }
                        className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      size="compact"
                      className="h-9 min-h-9 rounded-full px-4 text-xs font-semibold"
                      onClick={() => setEditingBilling(false)}
                    >
                      Done
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <div className="grid gap-0.5 text-sm">
                    <p className="font-semibold text-foreground">
                      {billingName || "FEASTA Provider"}
                    </p>
                    {billingAddress ? (
                      <p className="text-xs text-muted-foreground">
                        {billingAddress}
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      {cityProvinceLine
                        ? `${cityProvinceLine}, PH`
                        : "Philippines"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submittingOutcome !== null}
                    onClick={() => setEditingBilling(true)}
                    className="shrink-0 text-xs font-semibold text-link hover:text-link-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Update
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Optional Tax ID */}
          <div className="grid gap-2.5">
            <label className="inline-flex w-fit cursor-pointer items-center gap-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                checked={includeTaxId}
                onChange={(event) => setIncludeTaxId(event.target.checked)}
                className="size-4 rounded border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span>Add tax ID</span>
            </label>

            {includeTaxId ? (
              <div className="grid gap-1.5 rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                <label
                  htmlFor="checkout-tax-id"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  BIR TIN / Tax ID
                </label>
                <input
                  id="checkout-tax-id"
                  type="text"
                  value={taxId}
                  onChange={(event) => setTaxId(event.target.value)}
                  placeholder="000-000-000-000"
                  className="h-10 rounded-lg border border-input bg-background px-3 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <p className="text-xs text-muted-foreground">
                  Included on your subscription billing summary.
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* Right column: FEASTA Premium plan summary */}
        <aside className="grid gap-4" aria-label="Subscription summary">
          <div className="rounded-card border border-primary/30 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_22%,var(--card))_100%)] p-6 shadow-card sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[1.5rem] font-extrabold leading-tight tracking-tight text-foreground">
                FEASTA {planName}
              </h2>
              {usingIntro ? (
                <span className="inline-flex items-center rounded-full bg-primary px-2.5 py-0.5 text-[0.6875rem] font-semibold text-primary-foreground">
                  Intro {billingPeriodDays}d
                </span>
              ) : null}
            </div>

            <div className="mt-5">
              <p className="text-xs font-semibold text-muted-foreground">
                Top features
              </p>
              <ul className="mt-3 grid gap-3 text-[0.84375rem] leading-[1.45] text-foreground/90">
                <li className="flex items-start gap-2.5">
                  {maxPublishedPackages === null ? (
                    <>
                      <InfinityIcon
                        className="mt-0.5 size-4 shrink-0 text-link"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span>Unlimited published packages</span>
                    </>
                  ) : (
                    <>
                      <Box
                        className="mt-0.5 size-4 shrink-0 text-link"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span>Up to {maxPublishedPackages} published packages</span>
                    </>
                  )}
                </li>
                <li className="flex items-start gap-2.5">
                  <ImageIcon
                    className="mt-0.5 size-4 shrink-0 text-link"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                  <span>
                    Up to {premiumGalleryLimit} gallery images per package
                  </span>
                </li>
                {hasDiscoveryBoost ? (
                  <li className="flex items-start gap-2.5">
                    <TrendingUp
                      className="mt-0.5 size-4 shrink-0 text-link"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <span>Marketplace discovery boost</span>
                  </li>
                ) : null}
                {hasDetailedAnalytics ? (
                  <li className="flex items-start gap-2.5">
                    <BarChart3
                      className="mt-0.5 size-4 shrink-0 text-link"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <span>Detailed conversion &amp; earnings analytics</span>
                  </li>
                ) : null}
              </ul>
            </div>

            <dl className="mt-6 grid gap-2.5 border-t border-primary/15 pt-5 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-muted-foreground">
                  {planName} plan ({billingPeriodDays} days)
                </dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {regularAmountFormatted}
                </dd>
              </div>

              {discountFormatted ? (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-muted-foreground">Introductory offer</dt>
                  <dd className="font-semibold tabular-nums text-link">
                    −{discountFormatted}
                  </dd>
                </div>
              ) : null}

              <div className="mt-1 flex items-center justify-between gap-4 border-t border-primary/15 pt-3">
                <dt className="text-sm font-bold text-foreground">Due today</dt>
                <dd className="text-base font-extrabold tabular-nums text-primary">
                  {amountFormatted}
                </dd>
              </div>
            </dl>

            {isAlreadyPaid ? (
              <p
                className="mt-5 flex items-start gap-2 rounded-xl border border-primary/25 bg-card/85 px-3.5 py-2.5 text-xs font-medium text-foreground"
                role="status"
              >
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden
                />
                <span>
                  This checkout is already paid. Your Premium subscription is
                  active.
                </span>
              </p>
            ) : null}

            {failedSimulated && !isAlreadyPaid ? (
              <p
                className="mt-5 flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive-subtle px-3.5 py-2.5 text-xs font-medium text-destructive"
                role="status"
              >
                <XCircle
                  className="mt-0.5 size-4 shrink-0 text-destructive"
                  aria-hidden
                />
                <span>
                  Simulated payment declined. Return to Subscription to start a
                  new checkout.
                </span>
              </p>
            ) : null}

            {errorMessage ? (
              <p
                className="mt-4 text-xs font-medium text-destructive"
                role="alert"
              >
                {errorMessage}
              </p>
            ) : null}

            <div className="mt-6">
              {canAct ? (
                <Button
                  type="button"
                  fullWidth
                  disabled={submittingOutcome !== null}
                  loading={submittingOutcome === "paid"}
                  loadingLabel="Processing payment…"
                  className="h-12 min-h-12 rounded-full text-sm font-bold"
                  onClick={() => void handleOutcome("paid")}
                >
                  Subscribe
                </Button>
              ) : isAlreadyPaid ? (
                <Button
                  asChild
                  fullWidth
                  className="h-12 min-h-12 rounded-full text-sm font-bold"
                >
                  <Link href="/provider/subscription?upgraded=1">
                    View active subscription
                  </Link>
                </Button>
              ) : (
                <Button
                  asChild
                  variant="secondary"
                  fullWidth
                  className="h-12 min-h-12 rounded-full text-sm font-semibold"
                >
                  <Link href="/provider/subscription">
                    Return to subscription
                  </Link>
                </Button>
              )}
            </div>
          </div>

          <div className="grid gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
            <p>
              Paying {amountFormatted} with{" "}
              <strong className="font-semibold text-foreground">
                {selectedMethodLabel}
              </strong>{" "}
              in FEASTA Sandbox mode (no real charge).
              {usingIntro
                ? ` Introductory rate covers your first ${billingPeriodDays} days, then ${regularAmountFormatted} per period.`
                : isPlanSwitch
                  ? ` Switching to ${planName} takes effect immediately for a fresh ${billingPeriodDays}-day cycle; remaining days on your previous plan are not refunded.`
                  : ` Covers ${billingPeriodDays} days of ${planName} access.`}{" "}
              After {planName} ends, features stay active for a {gracePeriodDays}
              -day grace period and existing published items are never
              auto-unpublished.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="truncate font-mono text-[11px] text-muted-foreground/80">
                Ref: {checkoutSessionId}
              </span>
              {canAct ? (
                <button
                  type="button"
                  disabled={submittingOutcome !== null}
                  onClick={() => void handleOutcome("failed")}
                  className="text-xs font-medium text-muted-foreground underline underline-offset-2 transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {submittingOutcome === "failed"
                    ? "Simulating failure…"
                    : "Simulate failed payment"}
                </button>
              ) : null}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
