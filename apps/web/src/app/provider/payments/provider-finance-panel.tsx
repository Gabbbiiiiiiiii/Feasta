"use client";

import {
  BadgeCheck,
  CircleDollarSign,
  CircleOff,
  ExternalLink,
  FileText,
  RefreshCw,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import {useState} from "react";

import {SummaryCard} from "@/components/data";
import {Button} from "@/components/ui/button";
import {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
} from "@/components/ui/sensitive-amount";
import {cn} from "@/lib/utils";
import {
  refreshProviderPayoutSetup,
  startProviderPayoutSetup,
} from "@/lib/provider/payments/provider-payout-client";
import {ProviderPayoutActivationForm} from "./provider-payout-activation-form";
import type {
  ProviderFinanceOverview,
  ProviderPayoutSetupStatus,
} from "@/lib/provider/payments/provider-finance-types";
import {payoutSetupGuidance} from "@/lib/provider/payments/provider-payout-status";

import {
  loadProviderFinanceOverviewAction,
} from "./actions";

type ProviderFinancePanelProps = {
  initialFinance: ProviderFinanceOverview;
};

export function ProviderFinancePanel({
  initialFinance,
}: ProviderFinancePanelProps) {
  const [finance, setFinance] =
    useState(initialFinance);

  const [working, setWorking] =
    useState<
      "setup" |
      "refresh" |
      null
    >(null);

  const [error, setError] =
    useState<string | null>(null);

  const [period, setPeriod] =
    useState<"last_30_days" | "all_time">("last_30_days");

  const [amountsVisible, setAmountsVisible] =
    useState(false);

  const reload =
    async () => {
      setFinance(
        await loadProviderFinanceOverviewAction(),
      );
    };

  const startSetup =
    async () => {
      if (working) return;

      setWorking("setup");
      setError(null);

      try {
        const result =
          await startProviderPayoutSetup();

        await reload();

        if (result.onboardingUrl) {
          window.location.assign(
            result.onboardingUrl,
          );
        }
      } catch (actionError) {
        setError(
          actionError instanceof Error
            ? actionError.message
            : "Payout setup could not be started.",
        );
      } finally {
        setWorking(null);
      }
    };

  const refresh =
    async () => {
      if (working) return;

      setWorking("refresh");
      setError(null);

      try {
        await refreshProviderPayoutSetup();
        await reload();
      } catch (actionError) {
        setError(
          actionError instanceof Error
            ? actionError.message
            : "Payout status could not be refreshed.",
        );
      } finally {
        setWorking(null);
      }
    };

  const payout =
    finance.payoutAccount;

  const setupGuidance =
    payoutSetupGuidance(payout);

  const activeEarningSummary =
    period === "last_30_days" && finance.last30DaysSummary
      ? finance.last30DaysSummary.earningSummary
      : finance.earningSummary;

  const activeSettlementPaidOutInCentavos =
    period === "last_30_days" && finance.last30DaysSummary
      ? finance.last30DaysSummary.settlementPaidOutInCentavos
      : finance.settlementSummary.paidOutAmountInCentavos;

  const paidOutInCentavos =
    activeEarningSummary.paidAmountInCentavos > 0
      ? activeEarningSummary.paidAmountInCentavos
      : activeSettlementPaidOutInCentavos;

  const pendingInCentavos =
    activeEarningSummary.pendingAmountInCentavos;

  const availableInCentavos =
    activeEarningSummary.availableAmountInCentavos;

  const reversedInCentavos =
    activeEarningSummary.reversedAmountInCentavos;

  const totalNetEarningsInCentavos =
    pendingInCentavos + availableInCentavos + paidOutInCentavos;

  const periodRangeLabel =
    period === "last_30_days"
      ? finance.last30DaysSummary?.periodLabel
        ? `Last 30 days (${finance.last30DaysSummary.periodLabel})`
        : "Last 30 days"
      : "All time";

  return (
    <div className="grid min-w-0 gap-6">
      <section
        className="grid gap-4"
        aria-labelledby="provider-earnings-heading"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="provider-earnings-heading"
                className="text-xl font-bold"
              >
                Your earnings
              </h2>
              <div
                role="group"
                aria-label="Earnings summary period"
                className="inline-flex items-center rounded-full border border-border bg-secondary/50 p-0.5 text-xs font-semibold"
              >
                <button
                  type="button"
                  aria-pressed={period === "last_30_days"}
                  onClick={() => setPeriod("last_30_days")}
                  className={cn(
                    "rounded-full px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    period === "last_30_days"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Last 30 days
                </button>
                <button
                  type="button"
                  aria-pressed={period === "all_time"}
                  onClick={() => setPeriod("all_time")}
                  className={cn(
                    "rounded-full px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    period === "all_time"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  All time
                </button>
              </div>
            </div>

            <p className="mt-1 text-sm text-muted-foreground">
              {periodRangeLabel} summary of your net provider earnings, direct
              payouts settled to your linked PayMongo account, and refund
              reversals. Open Earnings Statement for monthly or all-time
              records.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SensitiveAmountsToggleButton
              visible={amountsVisible}
              onToggle={() => setAmountsVisible((current) => !current)}
            />
            <Button
              asChild
              variant="secondary"
              size="compact"
              className="w-fit shrink-0"
            >
              <Link href="/provider/payments/statements">
                <FileText
                  aria-hidden="true"
                  className="size-4"
                />
                View earnings statement
              </Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <SummaryCard
            label="Total Net Earnings"
            value={
              <SensitiveAmount
                label="Total Net Earnings"
                value={formatCentavos(totalNetEarningsInCentavos)}
                visible={amountsVisible}
                showToggle={false}
              />
            }
            trend={{
              label: "Verified net provider share after refund reversals",
              direction: "neutral",
            }}
            icon={
              <CircleDollarSign className="size-5" />
            }
          />

          <SummaryCard
            label="Direct Payouts Settled"
            value={
              <SensitiveAmount
                label="Direct Payouts Settled"
                value={formatCentavos(paidOutInCentavos)}
                visible={amountsVisible}
                showToggle={false}
              />
            }
            trend={{
              label: "Routed directly to your linked PayMongo payout account",
              direction: "neutral",
            }}
            icon={
              <BadgeCheck className="size-5" />
            }
          />

          <SummaryCard
            label="Refund Reversals"
            value={
              <SensitiveAmount
                label="Refund Reversals"
                value={formatCentavos(reversedInCentavos)}
                visible={amountsVisible}
                showToggle={false}
              />
            }
            trend={{
              label:
                "Provider share reversed on eligible cancellations",
              direction: "neutral",
            }}
            icon={
              <CircleOff className="size-5" />
            }
          />
        </div>
      </section>

      <section
        className="rounded-card border border-border bg-card p-5 shadow-card"
        aria-labelledby="payout-account-heading"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <WalletCards
                aria-hidden="true"
                className="size-5 text-primary"
              />
              <h2
                id="payout-account-heading"
                className="text-xl font-bold"
              >
                Direct payout account
              </h2>
            </div>

            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Link and verify your PayMongo payout destination so 100% of your
              listed package price routes directly to your account when
              customers pay.
            </p>
          </div>

          <PayoutReadyIndicator
            accountReady={payout.payoutReady}
          />
        </div>

        <details className="mt-5 rounded-lg border border-border bg-muted/20 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-primary-strong">
            View payout setup details
          </summary>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <FinanceDetail
              label="Provider onboarding"
              value={formatLabel(
                payout.setupStatus,
              )}
            />

            <FinanceDetail
              label="Account type"
              value={
                payout.linkedAccountType
                  ? formatLinkedAccount(
                    payout.linkedAccountType,
                  )
                  : "Not connected"
              }
            />

            <FinanceDetail
              label="PayMongo invitation"
              value={
                payout.invitationStatus
                  ? formatLabel(
                    payout.invitationStatus,
                  )
                  : "Not started"
              }
            />

            <FinanceDetail
              label="Activation status"
              value={
                payout.activationStatus
                  ? formatLabel(
                    payout.activationStatus,
                  )
                  : "Not available"
              }
            />
          </dl>
        </details>

        {error ? (
          <p
            className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            role="alert"
          >
            {error}
          </p>
        ) : setupGuidance ? (
          <p
            className="mt-4 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning"
            role="status"
          >
            {setupGuidance}
          </p>
        ) : null}

        {payout.childAccountPresent &&
        !payout.activationProfileComplete &&
        !payout.payoutReady &&
        payout.linkedAccountType ? (
          <ProviderPayoutActivationForm
            linkedAccountType={payout.linkedAccountType}
            onSaved={async () => {
              await reload();
              setError(null);
            }}
          />
        ) : null}

        {payout.childAccountPresent &&
        payout.activationProfileComplete &&
        !payout.payoutReady ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Activation details are saved. Refresh status to continue
            verification and activation.
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {!payout.payoutReady ? (
            <Button
              type="button"
              onClick={() =>
                void startSetup()
              }
              disabled={working !== null}
            >
              <ExternalLink
                aria-hidden="true"
                className="size-4"
              />
              {setupButtonLabel(
                payout.setupStatus,
                working === "setup",
              )}
            </Button>
          ) : null}

          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              void refresh()
            }
            disabled={working !== null}
          >
            <RefreshCw
              aria-hidden="true"
              className={
                working === "refresh"
                  ? "size-4 animate-spin"
                  : "size-4"
              }
            />
            {working === "refresh"
              ? "Refreshing..."
              : "Refresh status"}
          </Button>
        </div>
      </section>

      {finance.settlementSummary.reconciliationRequiredCount > 0 ? (
        <div
          className="rounded-card border border-warning/30 bg-warning/5 p-4"
          role="status"
        >
          <div className="flex items-start gap-3">
            <CircleOff
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-warning"
            />

            <div>
              <p className="font-semibold">
                Settlement review required
              </p>

              <p className="mt-1 text-sm text-muted-foreground">
                {finance.settlementSummary.reconciliationRequiredCount}{" "}
                settlement{" "}
                {finance.settlementSummary.reconciliationRequiredCount === 1
                  ? "record requires"
                  : "records require"}{" "}
                reconciliation before another payout or refund operation.
              </p>
            </div>
          </div>
        </div>
      ) : null}

    </div>
  );
}

function FinanceDetail({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-md border border-border bg-background px-4 py-3">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>

      <dd className="mt-1 font-semibold">
        {value}
      </dd>
    </div>
  );
}

function PayoutReadyIndicator({
  accountReady,
}: {
  accountReady: boolean;
}) {
  if (accountReady) {
    return (
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success/10 px-3 py-1.5 text-sm font-semibold text-success">
        <BadgeCheck
          aria-hidden="true"
          className="size-4"
        />
        Payout account ready
      </span>
    );
  }

  return (
    <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-warning/10 px-3 py-1.5 text-sm font-semibold text-warning">
      <CircleOff
        aria-hidden="true"
        className="size-4"
      />
      Payout setup required
    </span>
  );
}

function setupButtonLabel(
  status: ProviderPayoutSetupStatus,
  loading: boolean,
): string {
  if (loading) {
    return "Opening PayMongo...";
  }

  if (
    status === "onboarding" ||
    status === "action_required"
  ) {
    return "Continue payout setup";
  }

  return "Set up payouts";
}

function formatLinkedAccount(
  value: "consumer" | "merchant",
): string {
  return value === "merchant"
    ? "Business / Merchant"
    : "Individual / Consumer";
}

function formatCentavos(
  value: number,
): string {
  return new Intl.NumberFormat(
    "en-PH",
    {
      style: "currency",
      currency: "PHP",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    },
  ).format(value / 100);
}

function formatLabel(
  value: string,
): string {
  return value
    .replaceAll("_", " ")
    .replace(
      /\b\w/gu,
      (character) =>
        character.toUpperCase(),
    );
}
