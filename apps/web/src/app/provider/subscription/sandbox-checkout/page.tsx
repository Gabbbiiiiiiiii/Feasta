import Link from "next/link";
import {ArrowLeft, ShieldAlert} from "lucide-react";

import {ProviderSubscriptionSandboxCheckoutClient} from "@/components/provider/subscription/provider-subscription-sandbox-checkout-client";
import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {FIRESTORE_COLLECTIONS} from "@feasta/shared-types";

const SAFE_ID = /^[A-Za-z0-9_-]{8,160}$/u;

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

function UnavailableSandboxSession() {
  return (
    <div className="mx-auto grid max-w-lg gap-4 rounded-card border border-border bg-card p-6">
      <div className="flex items-start gap-3">
        <ShieldAlert className="size-5 text-destructive" aria-hidden />
        <div className="grid gap-1">
          <h1 className="text-lg font-extrabold text-foreground">
            Checkout unavailable
          </h1>
          <p className="text-sm text-muted-foreground">
            This Premium sandbox checkout link is invalid or no longer available.
          </p>
        </div>
      </div>
      <Link
        href="/provider/subscription"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-brand"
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

  const paymentSnap = await adminDb
    .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
    .doc(paymentId)
    .get();

  if (!paymentSnap.exists) {
    return <UnavailableSandboxSession />;
  }

  const payment = paymentSnap.data() ?? {};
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

  const status =
    typeof payment.status === "string" ? payment.status : "pending";

  return (
    <ProviderSubscriptionSandboxCheckoutClient
      paymentId={paymentId}
      amountFormatted={formatPhp(amountInCentavos)}
      usingIntro={payment.usingIntro === true}
      status={status}
    />
  );
}
