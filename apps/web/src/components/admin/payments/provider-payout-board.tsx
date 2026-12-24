"use client";

import {ArrowUpRight, RefreshCw} from "lucide-react";
import Link from "next/link";
import {useState} from "react";

import {Button} from "@/components/ui/button";
import {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
} from "@/components/ui/sensitive-amount";
import type {AdminProviderPayoutBoard} from "@/lib/admin/payments/admin-payment-types";
import {cn} from "@/lib/utils";

type ProviderPayoutBoardProps = {
  board: AdminProviderPayoutBoard;
  loading: boolean;
  error?: string;
  releasingId?: string | null;
  embedded?: boolean;
  amountsVisible?: boolean;
  onRefresh: () => void;
  onReleased: () => void;
  onReleaseStart?: (providerDisbursementId: string) => void;
  onReleaseEnd?: () => void;
};

function formatPhpCentavos(centavos: number): string {
  const safe = Number.isFinite(centavos) ? centavos : 0;
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe / 100)}`;
}

function ProviderPayoutBoard({
  board,
  loading,
  error,
  releasingId = null,
  embedded = false,
  amountsVisible: controlledAmountsVisible,
  onRefresh,
}: ProviderPayoutBoardProps) {
  const [localAmountsVisible, setLocalAmountsVisible] = useState(false);
  const isControlled = controlledAmountsVisible !== undefined;
  const amountsVisible = isControlled
    ? controlledAmountsVisible
    : localAmountsVisible;

  const totalServiceFeesEarnedInCentavos =
    board.companyCommission.availableBalanceInCentavos +
    board.companyCommission.withdrawnInCentavos +
    board.companyCommission.transferredToFloatInCentavos;
  const formattedTotalServiceFeesEarned = formatPhpCentavos(
    totalServiceFeesEarnedInCentavos,
  );

  const busy = loading || releasingId !== null;

  return (
    <section
      className={cn(
        "min-w-0",
        embedded
          ? "grid gap-5"
          : "grid gap-5 rounded-card border border-border bg-card p-4 shadow-card sm:p-5",
      )}
      aria-labelledby="provider-payout-board-heading"
      aria-busy={busy}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="provider-payout-board-heading"
            className="text-lg font-black tracking-tight"
          >
            FEASTA service fees
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
            100% of each booking&apos;s listed package price settles directly to
            the provider. Customer-paid FEASTA service fees settle directly to
            FEASTA&apos;s linked PayMongo account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isControlled ? (
            <SensitiveAmountsToggleButton
              visible={amountsVisible}
              onToggle={() => setLocalAmountsVisible((current) => !current)}
            />
          ) : null}
          <Button asChild variant="secondary" size="compact">
            <Link href="/admin/reports?tab=service_fees">
              Service fee reports
              <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn(
                "size-4",
                loading && "animate-spin motion-reduce:animate-none",
              )}
            />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
        </div>
      </div>

      {error ? (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive-subtle p-4"
          role="alert"
        >
          <p className="font-bold text-destructive">
            FEASTA service fee workspace could not load
          </p>
          <p className="mt-1 text-sm text-destructive">{error}</p>
        </div>
      ) : null}

      <div className="grid gap-3 rounded-xl border border-border bg-secondary/30 p-4">
        <div className="min-w-0">
          <h3 className="text-base font-bold">FEASTA service fee revenue</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Accrued from customer-paid FEASTA service fees on confirmed bookings
            and settled automatically to FEASTA&apos;s linked PayMongo bank or
            GCash account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Service fees earned:</span>
          <strong className="text-base font-black text-primary">
            <SensitiveAmount
              label="service fees earned"
              value={formattedTotalServiceFeesEarned}
              visible={amountsVisible}
              showToggle={false}
            />
          </strong>
        </div>
      </div>
    </section>
  );
}

export {ProviderPayoutBoard};
