"use client";

import {
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  Loader2,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import {useState} from "react";

import {Button} from "@/components/ui/button";
import {completeProviderSubscriptionSandboxCheckout} from "@/lib/provider/subscription/provider-subscription-client";

type ProviderSubscriptionSandboxCheckoutClientProps = {
  paymentId: string;
  amountFormatted: string;
  usingIntro: boolean;
  status: string;
};

export function ProviderSubscriptionSandboxCheckoutClient({
  paymentId,
  amountFormatted,
  usingIntro,
  status,
}: ProviderSubscriptionSandboxCheckoutClientProps) {
  const [submittingOutcome, setSubmittingOutcome] = useState<"paid" | "failed" | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [failedSimulated, setFailedSimulated] = useState(status === "failed");

  const isAlreadyPaid = status === "paid";
  const canAct = !isAlreadyPaid && status === "pending" && !failedSimulated;

  async function handleOutcome(outcome: "paid" | "failed") {
    if (submittingOutcome !== null || !canAct) return;
    setSubmittingOutcome(outcome);
    setErrorMessage(null);

    try {
      await completeProviderSubscriptionSandboxCheckout({
        paymentId,
        outcome,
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
          : "We couldn't complete this sandbox payment. Please try again.",
      );
      setSubmittingOutcome(null);
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-lg gap-6">
      <Link
        href="/provider/subscription"
        className="inline-flex w-fit items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Back to subscription
      </Link>

      <section className="grid gap-4 rounded-card border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-full bg-brand/10 p-2 text-brand">
            <FlaskConical className="size-5" aria-hidden />
          </div>
          <div className="grid gap-1">
            <h1 className="text-xl font-extrabold text-foreground">
              Premium sandbox checkout
            </h1>
            <p className="text-sm text-muted-foreground">
              Simulate a Premium subscription payment. No live charge is made.
            </p>
          </div>
        </div>

        <dl className="grid gap-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Amount</dt>
            <dd className="font-semibold text-foreground">{amountFormatted}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Pricing</dt>
            <dd className="text-foreground">
              {usingIntro ? "Intro period" : "Regular Premium"}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Status</dt>
            <dd className="text-foreground">
              {isAlreadyPaid ? "paid" : failedSimulated ? "failed" : status}
            </dd>
          </div>
        </dl>

        {isAlreadyPaid ? (
          <p
            className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
            role="status"
          >
            <CheckCircle2 className="size-4 text-brand" aria-hidden />
            This checkout is already paid. Your Premium plan should be active.
          </p>
        ) : null}

        {failedSimulated && !isAlreadyPaid ? (
          <div className="grid gap-2">
            <p
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground"
              role="status"
            >
              <XCircle className="size-4 text-destructive" aria-hidden />
              Simulated failure recorded. Start a new checkout from Subscription.
            </p>
            <Button asChild variant="secondary">
              <Link href="/provider/subscription">Return to subscription</Link>
            </Button>
          </div>
        ) : null}

        {errorMessage ? (
          <p className="text-sm text-destructive" role="alert">
            {errorMessage}
          </p>
        ) : null}

        {canAct ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              type="button"
              disabled={submittingOutcome !== null}
              onClick={() => void handleOutcome("paid")}
            >
              {submittingOutcome === "paid" ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Confirming…
                </>
              ) : (
                "Simulate paid"
              )}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={submittingOutcome !== null}
              onClick={() => void handleOutcome("failed")}
            >
              {submittingOutcome === "failed" ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Failing…
                </>
              ) : (
                "Simulate failed"
              )}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
