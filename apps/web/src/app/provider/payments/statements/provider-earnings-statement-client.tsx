"use client";

import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  FileDown,
  Printer,
} from "lucide-react";
import Link from "next/link";
import {useMemo, useState} from "react";

import {CursorPagination} from "@/components/data";
import {FeastaPrintLogo} from "@/components/shared/feasta-print-logo";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {InfoTooltip} from "@/components/ui/info-tooltip";
import {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import type {ProviderEarningsStatement} from "@/lib/provider/payments/provider-earnings-statement-types";
import {buildProviderEarningsStatementReportSpec} from "@/lib/provider/reports/provider-report-specs";

const EARNINGS_ACTIVITY_PAGE_SIZE = 10;

export function ProviderEarningsStatementClient({
  statement,
}: {
  statement: ProviderEarningsStatement;
}) {
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [amountsVisible, setAmountsVisible] = useState(false);
  const isAllTime =
    statement.period.scope === "all" || statement.period.month === "all";
  const monthInputDefault = isAllTime
    ? monthValueFromIso(statement.rows[0]?.createdAt ?? statement.generatedAt)
    : statement.period.month;
  const totalPages = Math.max(
    1,
    Math.ceil(statement.rows.length / EARNINGS_ACTIVITY_PAGE_SIZE),
  );
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * EARNINGS_ACTIVITY_PAGE_SIZE;
  const visibleRows = statement.rows.slice(
    startIndex,
    startIndex + EARNINGS_ACTIVITY_PAGE_SIZE,
  );
  const rangeStart = statement.rows.length === 0 ? 0 : startIndex + 1;
  const rangeEnd = Math.min(
    startIndex + EARNINGS_ACTIVITY_PAGE_SIZE,
    statement.rows.length,
  );

  const printableSpec = useMemo(
    () => buildProviderEarningsStatementReportSpec(statement),
    [statement],
  );

  const handleExportPdf = async () => {
    setActionError(null);
    setIsExportingPdf(true);
    try {
      await downloadSubModuleReportPdf(printableSpec);
    } catch {
      setActionError("The PDF statement could not be generated. Please try again.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handlePrintValues = () => {
    setActionError(null);
    try {
      printSubModuleReport(printableSpec);
    } catch {
      setActionError("Print preview could not be opened. Please try again.");
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-5">
      <div
        data-print-hidden
        className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"
      >
        <Button asChild variant="secondary" size="compact" className="w-fit">
          <Link href="/provider/payments">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to Payments &amp; Payouts
          </Link>
        </Button>

        <div className="flex flex-wrap items-end gap-2">
          <form
            action="/provider/payments/statements"
            method="get"
            className="flex flex-wrap items-end gap-2"
          >
            <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
              Statement month
              <input
                type="month"
                name="month"
                defaultValue={monthInputDefault}
                required
                className="h-10 rounded-lg border border-input bg-card px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <Button type="submit" variant="secondary" size="compact">
              <CalendarDays aria-hidden="true" className="size-4" />
              View month
            </Button>
          </form>

          <Button
            asChild
            variant={isAllTime ? "primary" : "secondary"}
            size="compact"
          >
            <Link
              href="/provider/payments/statements?month=all"
              aria-current={isAllTime ? "page" : undefined}
            >
              All time
            </Link>
          </Button>
        </div>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-medium text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <article
        data-provider-earnings-statement
        className="overflow-hidden rounded-card border border-border bg-card shadow-card"
      >
        <header className="border-b border-border px-5 py-6 sm:px-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-center">
                <FeastaPrintLogo className="h-7 w-auto" />
              </div>

              <h1 className="mt-2.5 text-2xl font-black tracking-tight text-foreground sm:text-3xl">
                Provider Earnings Statement
              </h1>

              <p className="mt-1.5 text-sm text-muted-foreground">
                {statement.providerName} ·{" "}
                <span className="font-semibold text-primary-strong">
                  {statement.period.label}
                </span>
              </p>
            </div>

            <div
              data-print-hidden
              className="flex shrink-0 flex-wrap items-center gap-2"
            >
              <SensitiveAmountsToggleButton
                visible={amountsVisible}
                onToggle={() => setAmountsVisible((current) => !current)}
              />
              <Button
                type="button"
                size="compact"
                disabled={isExportingPdf}
                onClick={() => {
                  void handleExportPdf();
                }}
              >
                <FileDown aria-hidden="true" className="size-4" />
                {isExportingPdf ? "Exporting PDF..." : "Export PDF"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={handlePrintValues}
              >
                <Printer aria-hidden="true" className="size-4" />
                Print
              </Button>
            </div>
          </div>
        </header>

        <section
          className="grid gap-3 border-b border-border bg-muted/25 px-5 py-5 sm:grid-cols-2 xl:grid-cols-4 sm:px-8"
          aria-label="Provider earnings summary"
        >
          <AmountCard
            label="Original Provider earnings"
            tooltip={
              isAllTime
                ? "Your provider share across all successful customer payments, before refund reversals."
                : "Your provider share from successful customer payments this month, before refund reversals."
            }
            value={formatCentavos(
              statement.totals.originalProviderEarningInCentavos,
            )}
            visible={amountsVisible}
          />

          <AmountCard
            label="Reversed by refunds"
            tooltip={
              isAllTime
                ? "Earnings taken back from your share because of completed refunds."
                : "Earnings taken back from your share because of completed refunds this month."
            }
            value={formatCentavos(
              statement.totals.providerEarningReversedInCentavos,
            )}
            visible={amountsVisible}
          />

          <AmountCard
            label="Net Provider earnings"
            tooltip="What you keep after refund reversals: original provider earnings minus reversed amounts."
            value={formatCentavos(
              statement.totals.netProviderEarningInCentavos,
            )}
            visible={amountsVisible}
            strong
          />

          <AmountCard
            label="Total paid out"
            tooltip={
              isAllTime
                ? "Total earnings already released or paid out to you across all settlements."
                : "Earnings already released or paid out to you from settlements this month."
            }
            value={formatCentavos(
              statement.totals.settlementPaidOutInCentavos,
            )}
            visible={amountsVisible}
            strong
          />
        </section>

        {statement.totals.providerVatComponentInCentavos > 0 ||
        statement.totals.withholdingDeductedInCentavos > 0 ? (
          <section className="border-b border-border px-5 py-4 sm:px-8">
            <details className="group rounded-xl border border-border/80 bg-secondary/50 transition-colors duration-fast open:bg-secondary/35">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4 [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary transition-transform duration-fast group-open:rotate-90 motion-reduce:transition-none"
                />
                <span>Tax information</span>
              </summary>

              <div className="grid gap-4 px-3.5 pb-4 pt-2 sm:px-4">
                <p className="max-w-4xl text-sm leading-6 text-muted-foreground">
                  Provider VAT is an informational component already included in
                  your service earnings.
                </p>

                <dl className="grid gap-3 sm:grid-cols-2">
                  {statement.totals.providerVatComponentInCentavos > 0 ? (
                    <StatementDetail
                      label="Provider VAT component"
                      value={
                        amountsVisible
                          ? formatCentavos(
                              statement.totals.providerVatComponentInCentavos,
                            )
                          : maskSensitiveAmount("₱")
                      }
                    />
                  ) : null}

                  {statement.totals.withholdingDeductedInCentavos > 0 ? (
                    <StatementDetail
                      label="Withholding deducted"
                      value={
                        amountsVisible
                          ? formatCentavos(
                              statement.totals.withholdingDeductedInCentavos,
                            )
                          : maskSensitiveAmount("₱")
                      }
                    />
                  ) : null}
                </dl>
              </div>
            </details>
          </section>
        ) : null}

        {statement.skippedMalformedCount > 0 ||
        statement.missingSettlementCount > 0 ? (
          <section
            className="border-b border-border bg-warning/5 px-5 py-4 text-sm sm:px-8"
            role="status"
          >
            <p className="font-semibold">Finance records require review</p>

            <p className="mt-1 text-muted-foreground">
              {statement.skippedMalformedCount.toLocaleString("en-PH")}{" "}
              malformed earning record(s) were excluded and{" "}
              {statement.missingSettlementCount.toLocaleString("en-PH")} earning
              record(s) do not currently have a canonical settlement record.
            </p>
          </section>
        ) : null}

        <section
          className="grid gap-4 px-5 py-6 sm:px-8"
          aria-labelledby="statement-activity-heading"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="statement-activity-heading"
                className="text-lg font-black tracking-tight text-foreground"
              >
                Earnings activity
              </h2>

              <p className="mt-0.5 text-sm text-muted-foreground">
                Each row represents one verified Provider earning created from a
                successful customer payment.
              </p>
            </div>
            <p className="text-xs font-medium text-muted-foreground">
              {statement.rows.length}{" "}
              {statement.rows.length === 1 ? "record" : "records"}
            </p>
          </div>

          {statement.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-background p-6 text-center text-sm text-muted-foreground">
              {isAllTime
                ? "No Provider earnings have been recorded yet."
                : "No Provider earnings were recorded for this statement month."}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="border-b border-border bg-muted/35 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Date &amp; Source</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Original earning</th>
                    <th className="px-4 py-3 text-right">Reversed</th>
                    <th className="px-4 py-3 text-right">Net earning</th>
                    <th className="px-4 py-3 text-right">Paid out</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-border">
                  {visibleRows.map((row) => (
                    <tr
                      key={row.earningId}
                      className="align-middle transition-colors hover:bg-table-hover"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">
                          {formatDateTime(row.createdAt)}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {row.economicSource ===
                          "payment_default_reservation_compensation"
                            ? "Reservation compensation"
                            : "Service earnings"}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <StatementStatus value={row.status} />
                      </td>

                      <td className="px-4 py-3 text-right tabular-nums text-foreground">
                        {amountsVisible
                          ? formatCentavos(row.earningAmountInCentavos)
                          : maskSensitiveAmount("₱")}
                      </td>

                      <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">
                        {amountsVisible
                          ? formatCentavos(row.reversedAmountInCentavos)
                          : maskSensitiveAmount("₱")}
                      </td>

                      <td className="px-4 py-3 text-right font-bold tabular-nums text-primary-strong">
                        {amountsVisible
                          ? formatCentavos(row.netEarningAmountInCentavos)
                          : maskSensitiveAmount("₱")}
                      </td>

                      <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                        {amountsVisible
                          ? formatCentavos(
                              row.settlement?.paidOutAmountInCentavos ?? 0,
                            )
                          : maskSensitiveAmount("₱")}
                      </td>
                    </tr>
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
                pageLabel={`Showing ${rangeStart}–${rangeEnd} of ${statement.rows.length} · Page ${currentPage} of ${totalPages}`}
              />
            </div>
          ) : null}
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-5 py-4 text-xs leading-5 text-muted-foreground sm:px-8">
          <p>{statement.recordNotice}</p>
          <p className="shrink-0">
            Generated {formatDateTime(statement.generatedAt)} · Currency: PHP
          </p>
        </footer>
      </article>
    </div>
  );
}

function AmountCard({
  label,
  value,
  tooltip,
  visible,
  strong = false,
}: {
  label: string;
  value: string;
  tooltip?: string;
  visible: boolean;
  strong?: boolean;
}) {
  return (
    <div className="relative overflow-visible rounded-xl border border-border bg-card p-4 shadow-xs">
      <div className="relative flex min-w-0 items-center gap-1.5">
        <p className="min-w-0 text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        {tooltip ? <InfoTooltip label={label} text={tooltip} /> : null}
      </div>

      <p
        className={`mt-1.5 tabular-nums ${
          strong
            ? "text-xl font-black text-primary-strong"
            : "text-lg font-extrabold text-foreground"
        }`}
      >
        <SensitiveAmount
          label={label}
          value={value}
          visible={visible}
          showToggle={false}
        />
      </p>
    </div>
  );
}

function StatementDetail({label, value}: {label: string; value: string}) {
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <dt className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 font-bold tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function StatementStatus({value}: {value: string}) {
  if (value === "paid") {
    return (
      <Badge tone="success" shape="rounded" size="compact" className="border-success/25">
        Paid
      </Badge>
    );
  }
  if (value === "available") {
    return (
      <span className="inline-flex rounded-full border border-link/25 bg-primary-tint px-2.5 py-0.5 text-xs font-semibold text-primary">
        Available
      </span>
    );
  }
  if (value === "pending") {
    return (
      <Badge tone="warning" shape="rounded" size="compact" className="border-warning/25">
        Pending
      </Badge>
    );
  }
  if (value === "reversed") {
    return (
      <Badge tone="destructive" shape="rounded" size="compact" className="border-destructive/25">
        Reversed
      </Badge>
    );
  }
  return (
    <Badge tone="neutral" shape="rounded" size="compact" className="border-border">
      {formatLabel(value)}
    </Badge>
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
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}

function formatLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

function monthValueFromIso(value: string): string {
  const date = new Date(value);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(safeDate);
  const year = parts.find((part) => part.type === "year")?.value ?? "2026";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}
