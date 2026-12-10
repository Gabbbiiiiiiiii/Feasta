import {ArrowLeft, ShieldAlert} from "lucide-react";
import Link from "next/link";
import {
  DEFAULT_PREMIUM_PLAN_ID,
  FIRESTORE_COLLECTIONS,
  findSubscriptionPlanById,
  normalizeProviderSubscriptionCatalog,
  resolveFeaturedPaidPlan,
} from "@feasta/shared-types";

import {ProviderSubscriptionSandboxCheckoutClient} from "@/components/provider/subscription/provider-subscription-sandbox-checkout-client";
import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

const SAFE_ID = /^[A-Za-z0-9_-]{8,160}$/u;

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function readPositiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? value
    : fallback;
}

function readNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function formatPhp(centavos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

function UnavailableSandboxSession() {
  return (
    <div className="mx-auto grid w-full max-w-lg gap-4 rounded-card border border-border/75 bg-card p-6 shadow-card">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />
        <div className="grid gap-1">
          <h1 className="text-lg font-extrabold text-foreground">
            Checkout unavailable
          </h1>
          <p className="text-sm text-muted-foreground">
            This Premium checkout link is invalid or no longer available. Return to
            Subscription to start a new checkout.
          </p>
        </div>
      </div>
      <Link
        href="/provider/subscription"
        className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-link hover:text-link-hover"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back to subscription
      </Link>
    </div>
  );
}

export default async function ProviderSubscriptionSandboxCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawPaymentId = Array.isArray(params.paymentId)
    ? params.paymentId[0]
    : params.paymentId;

  const account = await requireApprovedProvider();
  const providerId =
    typeof account.providerId === "string" ? account.providerId.trim() : "";

  const paymentId = stringValue(rawPaymentId);
  if (!SAFE_ID.test(paymentId) || !providerId) {
    return <UnavailableSandboxSession />;
  }

  const [paymentSnap, catalogSnap, providerSnap, taxProfileSnap] =
    await Promise.all([
      adminDb
        .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
        .doc(paymentId)
        .get(),
      adminDb
        .collection(FIRESTORE_COLLECTIONS.appSettings)
        .doc("providerSubscriptions")
        .get(),
      adminDb
        .collection(FIRESTORE_COLLECTIONS.providers)
        .doc(providerId)
        .get(),
      adminDb
        .collection("providerTaxProfiles")
        .doc(providerId)
        .get()
        .catch(() => null),
    ]);

  if (!paymentSnap.exists) {
    return <UnavailableSandboxSession />;
  }

  const payment = (paymentSnap.data() ?? {}) as Record<string, unknown>;
  if (
    payment.providerId !== providerId ||
    payment.ownerUid !== account.uid ||
    payment.gatewayMode !== "sandbox_mock"
  ) {
    return <UnavailableSandboxSession />;
  }

  const amountInCentavos =
    typeof payment.amountInCentavos === "number" &&
    Number.isSafeInteger(payment.amountInCentavos) &&
    payment.amountInCentavos > 0
      ? payment.amountInCentavos
      : null;

  if (amountInCentavos === null) {
    return <UnavailableSandboxSession />;
  }

  const catalog = normalizeProviderSubscriptionCatalog(
    catalogSnap.data() as Record<string, unknown> | undefined,
  );
  const requestedPlanId = stringValue(payment.planId) || DEFAULT_PREMIUM_PLAN_ID;
  const selectedPlan =
    findSubscriptionPlanById(catalog, requestedPlanId) ??
    resolveFeaturedPaidPlan(catalog);
  const planName = stringValue(payment.planName) || selectedPlan?.name || "Premium";
  const billingPeriodDays = readPositiveInt(
    payment.billingPeriodDays,
    catalog.billingPeriodDays,
  );
  const gracePeriodDays = catalog.gracePeriodDays;
  const regularPriceInCentavos = readNonNegativeInt(
    payment.regularPriceInCentavos,
    selectedPlan?.priceInCentavos ?? catalog.premium.priceInCentavos,
  );
  const premiumGalleryLimit =
    selectedPlan?.maxPackageGalleryImages ??
    catalog.premium.maxPackageGalleryImages;
  const maxPublishedPackages =
    selectedPlan !== null ? selectedPlan.maxPublishedPackages : null;
  const hasDiscoveryBoost = (selectedPlan?.discoveryBoostWeight ?? 100) > 0;
  const hasDetailedAnalytics =
    (selectedPlan?.analyticsLevel ?? "detailed") === "detailed";
  const isPlanSwitch = payment.isPlanSwitch === true;

  const provider = (providerSnap.data() ?? {}) as Record<string, unknown>;
  const taxProfile = (taxProfileSnap?.data() ?? {}) as Record<string, unknown>;

  const usingIntro = payment.usingIntro === true;
  const discountInCentavos =
    usingIntro && regularPriceInCentavos > amountInCentavos
      ? regularPriceInCentavos - amountInCentavos
      : 0;

  const status =
    typeof payment.status === "string" ? payment.status : "pending";
  const checkoutSessionId = stringValue(payment.checkoutId) || paymentId;

  return (
    <ProviderSubscriptionSandboxCheckoutClient
      paymentId={paymentId}
      checkoutSessionId={checkoutSessionId}
      planName={planName}
      maxPublishedPackages={maxPublishedPackages}
      hasDiscoveryBoost={hasDiscoveryBoost}
      hasDetailedAnalytics={hasDetailedAnalytics}
      isPlanSwitch={isPlanSwitch}
      amountFormatted={formatPhp(amountInCentavos)}
      regularAmountFormatted={formatPhp(
        discountInCentavos > 0 ? regularPriceInCentavos : amountInCentavos,
      )}
      discountFormatted={
        discountInCentavos > 0 ? formatPhp(discountInCentavos) : null
      }
      usingIntro={usingIntro}
      billingPeriodDays={billingPeriodDays}
      gracePeriodDays={gracePeriodDays}
      premiumGalleryLimit={premiumGalleryLimit}
      status={status}
      billingProfile={{
        name:
          stringValue(taxProfile.birRegisteredName) ||
          stringValue(provider.businessName) ||
          stringValue(account.email) ||
          "FEASTA Provider",
        address: stringValue(provider.address),
        city: stringValue(provider.city),
        province: stringValue(provider.province),
        phone: stringValue(provider.businessPhone),
        tin: stringValue(taxProfile.tin),
      }}
    />
  );
}
