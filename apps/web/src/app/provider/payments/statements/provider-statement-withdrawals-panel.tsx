"use client";

import {
  ArrowDownToLine,
  Check,
  CircleDollarSign,
  Copy,
  Landmark,
  Smartphone,
} from "lucide-react";
import {useRouter} from "next/navigation";
import {useState} from "react";

import {loadProviderFinanceOverviewAction} from "@/app/provider/payments/actions";
import {ProviderMockWithdrawDialog} from "@/app/provider/payments/provider-mock-withdraw-dialog";
import {CursorPagination} from "@/components/data";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import type {
  ProviderFinanceOverview,
  ProviderMockWithdrawalView,
} from "@/lib/provider/payments/provider-finance-types";

const WITHDRAWALS_PAGE_SIZE = 5;

type ProviderStatementWithdrawalsPanelProps = {
  initialFinance: ProviderFinanceOverview;
};

export function ProviderStatementWithdrawalsPanel({
  initialFinance,
}: ProviderStatementWithdrawalsPanelProps) {
  const router = useRouter();
  const [finance, setFinance] = useState(initialFinance);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const availableInCentavos = finance.earningSummary.availableAmountInCentavos;
  const withdrawals = finance.mockWithdrawals ?? [];
  const totalWithdrawnInCentavos = withdrawals.reduce(
    (sum, item) => sum + item.amountInCentavos,
    0,
  );

  const totalPages = Math.max(
    1,
    Math.ceil(withdrawals.length / WITHDRAWALS_PAGE_SIZE),
  );
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * WITHDRAWALS_PAGE_SIZE;
  const visibleWithdrawals = withdrawals.slice(
    startIndex,
    startIndex + WITHDRAWALS_PAGE_SIZE,
  );
  const rangeStart = withdrawals.length === 0 ? 0 : startIndex + 1;
  const rangeEnd = Math.min(
    startIndex + WITHDRAWALS_PAGE_SIZE,
    withdrawals.length,
  );

  const handleCompleted = async () => {
    const refreshed = await loadProviderFinanceOverviewAction();
    setFinance(refreshed);
    setPage(1);
    router.refresh();
  };

  const handleCopyReference = async (withdrawalId: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(withdrawalId);
        setCopiedId(withdrawalId);
        window.setTimeout(() => {
          setCopiedId((current) => (current === withdrawalId ? null : current));
        }, 2000);
      }
    } catch {
      // Clipboard may be unavailable in restricted contexts; ignore silently.
    }
  };

  return (
    <section
      className="mx-auto grid w-full max-w-7xl overflow-hidden rounded-card border border-border bg-card shadow-card"
      aria-labelledby="statement-withdrawals-heading"
    >
      <div className="flex flex-col gap-5 border-b border-border bg-muted/20 px-5 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-start gap-3.5">
          <span
            aria-hidden="true"
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-link/20 bg-primary-tint text-primary"
          >
            <CircleDollarSign className="size-5" />
          </span>
          <div className="min-w-0">
            <h2
              id="statement-withdrawals-heading"
              className="text-sm font-bold uppercase tracking-wide text-muted-foreground"
            >
              Available for withdrawal
            </h2>
            <p className="mt-1 text-2xl font-black tracking-tight tabular-nums text-primary sm:text-3xl">
              {formatCentavos(availableInCentavos)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {availableInCentavos > 0
                ? "Ready to withdraw to your GCash or bank account."
                : "No withdrawable balance right now."}
            </p>
          </div>
        </div>

        <div data-print-hidden className="shrink-0">
          <Button
            type="button"
            disabled={availableInCentavos <= 0}
            onClick={() => setWithdrawOpen(true)}
          >
            <ArrowDownToLine aria-hidden="true" className="size-4" />
            Withdraw earnings
          </Button>
        </div>
      </div>

      <ProviderMockWithdrawDialog
        open={withdrawOpen}
        availableAmountInCentavos={availableInCentavos}
        onOpenChange={setWithdrawOpen}
        onCompleted={handleCompleted}
      />

      <div className="grid gap-4 px-5 py-6 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-lg font-black tracking-tight text-foreground">
              Withdrawal history
            </h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Recorded manual withdrawals to your GCash or bank destination.
              Direct PayMongo split payouts are included in Paid out &amp;
              withdrawn above.
            </p>
          </div>

          {withdrawals.length > 0 ? (
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-border bg-muted/35 px-3 py-1 text-xs font-semibold text-foreground">
              <span>
                {withdrawals.length}{" "}
                {withdrawals.length === 1 ? "withdrawal" : "withdrawals"}
              </span>
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
              <span className="tabular-nums text-primary-strong">
                {formatCentavos(totalWithdrawnInCentavos)} total
              </span>
            </div>
          ) : null}
        </div>

        {withdrawals.length === 0 ? (
          <div
            className="grid place-items-center gap-2 rounded-xl border border-dashed border-border bg-background px-6 py-8 text-center"
            role="status"
          >
            <span
              aria-hidden="true"
              className="grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"
            >
              <ArrowDownToLine className="size-4" />
            </span>
            <p className="text-sm font-semibold text-foreground">
              No withdrawals recorded yet.
            </p>
            <p className="max-w-md text-xs text-muted-foreground">
              When you withdraw available earnings to GCash or a bank account,
              each payout record and reference number will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-border bg-muted/35 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Destination</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleWithdrawals.map((withdrawal) => (
                  <WithdrawalHistoryRow
                    key={withdrawal.withdrawalId}
                    withdrawal={withdrawal}
                    copied={copiedId === withdrawal.withdrawalId}
                    onCopy={() => {
                      void handleCopyReference(withdrawal.withdrawalId);
                    }}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 ? (
          <div data-print-hidden>
            <CursorPagination
              previousCursor={currentPage > 1 ? currentPage - 1 : null}
              nextCursor={currentPage < totalPages ? currentPage + 1 : null}
              onPrevious={(prevPage) => setPage(prevPage)}
              onNext={(nextPage) => setPage(nextPage)}
              pageLabel={`Showing ${rangeStart}–${rangeEnd} of ${withdrawals.length} · Page ${currentPage} of ${totalPages}`}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}

function WithdrawalHistoryRow({
  withdrawal,
  copied,
  onCopy,
}: {
  withdrawal: ProviderMockWithdrawalView;
  copied: boolean;
  onCopy: () => void;
}) {
  const isGcash = withdrawal.destinationType === "gcash";
  const method = isGcash ? "GCash" : "Bank transfer";
  const MethodIcon = isGcash ? Smartphone : Landmark;

  const destinationDetail = isGcash
    ? withdrawal.mobileMasked
    : [withdrawal.bankName, withdrawal.accountNumberMasked]
        .filter(Boolean)
        .join(" · ");

  const timestamp = withdrawal.completedAt ?? withdrawal.createdAt;

  return (
    <tr className="align-middle transition-colors hover:bg-table-hover">
      <td className="px-4 py-3.5 whitespace-nowrap">
        <p className="font-semibold text-foreground">
          {timestamp ? formatDateTime(timestamp) : "Date unavailable"}
        </p>
      </td>

      <td className="px-4 py-3.5">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/40 text-primary"
          >
            <MethodIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold text-foreground">
              {method}
              {destinationDetail ? ` · ${destinationDetail}` : null}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {withdrawal.accountName}
            </p>
          </div>
        </div>
      </td>

      <td className="px-4 py-3.5">
        <div className="flex items-center gap-1.5">
          <span className="sr-only">Reference: </span>
          <code
            title={withdrawal.withdrawalId}
            className="max-w-[180px] truncate rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground"
          >
            {withdrawal.withdrawalId}
          </code>
          <button
            type="button"
            onClick={onCopy}
            aria-label={`Copy reference ${withdrawal.withdrawalId}`}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {copied ? (
              <Check aria-hidden="true" className="size-3.5 text-success" />
            ) : (
              <Copy aria-hidden="true" className="size-3.5" />
            )}
          </button>
        </div>
      </td>

      <td className="px-4 py-3.5">
        <Badge
          tone="success"
          shape="rounded"
          size="compact"
          className="border-success/25"
        >
          Recorded
        </Badge>
      </td>

      <td className="px-4 py-3.5 text-right whitespace-nowrap">
        <span className="font-bold tabular-nums text-primary-strong">
          {formatCentavos(withdrawal.amountInCentavos)}
        </span>
      </td>
    </tr>
  );
}

function formatCentavos(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}
