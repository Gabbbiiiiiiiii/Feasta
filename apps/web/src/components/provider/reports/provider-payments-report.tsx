"use client";

import {
  Archive,
  ArrowUpRight,
  Eye,
  Printer,
} from "lucide-react";
import Link from "next/link";
import {useEffect, useMemo, useRef, useState} from "react";
import {PAYMENT_STATUSES} from "@feasta/shared-types";

import {ProviderPaymentDetailDrawer} from "@/app/provider/payments/provider-payment-detail-drawer";
import {
  createProviderReportArchiveAction,
  loadProviderPaymentReportDetailAction,
  loadProviderPaymentsReportAction,
} from "@/app/provider/reports/actions";
import {
  CursorPagination,
  DataTable,
  type DataTableColumn,
} from "@/components/data";
import {feastaToast} from "@/components/feedback/toast";
import {ArchiveProviderPaymentsReportDialog} from "@/components/provider/reports/archive-provider-payments-report-dialog";
import {ProviderReportDateFilterBar} from "@/components/provider/reports/provider-report-date-filter-bar";
import {ReportExportMenu} from "@/components/shared/report-export-menu";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {DEFAULT_REVENUE_REPORT_RETENTION_YEARS} from "@/lib/admin/settings/admin-report-retention-policy-types";
import {computeTotalPages, formatPageLabel} from "@/lib/pagination";
import type {
  ProviderPaymentDetail,
  ProviderPaymentFilter,
} from "@/lib/provider/payments/provider-payment-types";
import {
  DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
  type ProviderPaymentsReportFilters,
  type ProviderPaymentsReportPayload,
  type ProviderPaymentsReportRow,
} from "@/lib/provider/reports/provider-payments-report-types";
import type {ProviderReportArchiveRetentionInput} from "@/lib/provider/reports/provider-report-archive-types";
import {validateProviderDateFilter} from "@/lib/provider/reports/provider-report-dates";
import {buildProviderPaymentsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import {
  downloadProviderPaymentsReportCsv,
  downloadProviderPaymentsReportExcel,
} from "@/lib/provider/reports/provider-report-spreadsheet";

const PAGE_SIZE = 10;

type ProviderPaymentsReportProps = {
  initialPayload: ProviderPaymentsReportPayload;
  initialDefaultRetentionYears?: number;
};

export function ProviderPaymentsReport({
  initialPayload,
  initialDefaultRetentionYears = DEFAULT_REVENUE_REPORT_RETENTION_YEARS,
}: ProviderPaymentsReportProps) {
  const [payload, setPayload] = useState(initialPayload);
  const [draftFilters, setDraftFilters] =
    useState<ProviderPaymentsReportFilters>(initialPayload.filters);
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<
    "excel" | "pdf" | null
  >(null);
  const [amountsVisible, setAmountsVisible] = useState(false);

  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveSubmitting, setArchiveSubmitting] = useState(false);
  const [archiveSubmitError, setArchiveSubmitError] = useState<string | null>(
    null,
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const [selectedPayment, setSelectedPayment] =
    useState<ProviderPaymentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const listRequestId = useRef(0);
  const detailRequestId = useRef(0);

  useEffect(
    () => () => {
      listRequestId.current += 1;
      detailRequestId.current += 1;
    },
    [],
  );

  const printableSpec = useMemo(
    () => buildProviderPaymentsReportSpec(payload),
    [payload],
  );

  const totalPages = Math.max(
    1,
    computeTotalPages(payload.rows.length, PAGE_SIZE) ?? 1,
  );
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const visibleRows = useMemo(
    () =>
      payload.rows.slice(
        safePageIndex * PAGE_SIZE,
        (safePageIndex + 1) * PAGE_SIZE,
      ),
    [payload.rows, safePageIndex],
  );

  const statusOptions = useMemo(() => {
    const present = new Set<ProviderPaymentFilter>([
      ...payload.availableStatuses,
      draftFilters.status,
    ]);
    return PAYMENT_STATUSES.filter((status) => present.has(status));
  }, [draftFilters.status, payload.availableStatuses]);

  const syncUrl = (nextFilters: ProviderPaymentsReportFilters) => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "payments");
    if (nextFilters.datePreset !== "all_time") {
      params.set("preset", nextFilters.datePreset);
    } else {
      params.delete("preset");
    }
    if (nextFilters.datePreset === "custom" && nextFilters.startDate) {
      params.set("startDate", nextFilters.startDate);
    } else {
      params.delete("startDate");
    }
    if (nextFilters.datePreset === "custom" && nextFilters.endDate) {
      params.set("endDate", nextFilters.endDate);
    } else {
      params.delete("endDate");
    }
    if (nextFilters.status !== "all") {
      params.set("status", nextFilters.status);
    } else {
      params.delete("status");
    }
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      query ? `${window.location.pathname}?${query}` : window.location.pathname,
    );
  };

  const fetchReport = async (nextFilters: ProviderPaymentsReportFilters) => {
    const dateError = validateProviderDateFilter(nextFilters);
    if (dateError) {
      setValidationError(dateError);
      return;
    }

    const requestId = ++listRequestId.current;
    setValidationError(null);
    setLoadError(null);
    setExportError(null);
    setLoading(true);
    syncUrl(nextFilters);

    try {
      const nextPayload = await loadProviderPaymentsReportAction(nextFilters);
      if (requestId !== listRequestId.current) return;
      setPayload(nextPayload);
      setDraftFilters(nextPayload.filters);
      setPageIndex(0);
    } catch (error) {
      if (requestId !== listRequestId.current) return;
      setLoadError(
        error instanceof Error &&
          error.message.includes("5,000-record safety limit")
          ? error.message
          : "Payment report could not be loaded. Please try again.",
      );
    } finally {
      if (requestId === listRequestId.current) setLoading(false);
    }
  };

  const handleApply = () => {
    void fetchReport(draftFilters);
  };

  const handleReset = () => {
    setDraftFilters(DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS);
    void fetchReport(DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS);
  };

  const handleExportExcel = async () => {
    setExportError(null);
    setExportingFormat("excel");
    try {
      await downloadProviderPaymentsReportExcel(payload);
    } catch {
      setExportError(
        "The Excel report could not be generated. Please try again.",
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportCsv = () => {
    setExportError(null);
    try {
      downloadProviderPaymentsReportCsv(payload);
    } catch {
      setExportError(
        "The CSV report could not be generated. Please try again.",
      );
    }
  };

  const handleExportPdf = async () => {
    setExportError(null);
    setExportingFormat("pdf");
    try {
      await downloadSubModuleReportPdf({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setExportError("The PDF report could not be generated. Please try again.");
    } finally {
      setExportingFormat(null);
    }
  };

  const handlePrintValues = () => {
    setExportError(null);
    try {
      printSubModuleReport({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setExportError("Print preview could not be opened. Please try again.");
    }
  };

  const handleSubmitArchive = async (values: {
    title: string;
    notes: string;
    retention: ProviderReportArchiveRetentionInput;
  }) => {
    setArchiveSubmitError(null);
    setArchiveSubmitting(true);
    try {
      const created = await createProviderReportArchiveAction({
        module: "payments",
        filters: payload.filters,
        title: values.title,
        notes: values.notes,
        retention: values.retention,
      });
      setArchiveDialogOpen(false);
      feastaToast.success(
        `Archived "${created.title}" until ${created.retainUntilLabel}. View it in the Archives tab.`,
      );
    } catch (err: unknown) {
      setArchiveSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message
          : "This payment report could not be archived. Please try again.",
      );
    } finally {
      setArchiveSubmitting(false);
    }
  };

  const hasUnappliedFilterChanges = useMemo(
    () => JSON.stringify(draftFilters) !== JSON.stringify(payload.filters),
    [draftFilters, payload.filters],
  );

  const exportingLabel =
    exportingFormat === "excel"
      ? "Exporting Excel..."
      : exportingFormat === "pdf"
        ? "Exporting PDF..."
        : null;

  const openPaymentDetail = async (paymentId: string) => {
    const requestId = ++detailRequestId.current;
    setSelectedPaymentId(paymentId);
    setSelectedPayment(null);
    setDetailError(null);
    setDetailLoading(true);
    setDrawerOpen(true);

    try {
      const detail = await loadProviderPaymentReportDetailAction(paymentId);
      if (requestId !== detailRequestId.current) return;
      setSelectedPayment(detail);
    } catch {
      if (requestId !== detailRequestId.current) return;
      setDetailError(
        "The latest payment details could not be loaded. Please try again.",
      );
    } finally {
      if (requestId === detailRequestId.current) setDetailLoading(false);
    }
  };

  const columns = useMemo<readonly DataTableColumn<ProviderPaymentsReportRow>[]>(
    () => [
      {
        id: "customer",
        header: "Customer",
        cell: (payment) => (
          <span className="block font-semibold text-foreground">
            {payment.customerDisplayName}
          </span>
        ),
      },
      {
        id: "event",
        header: "Event",
        cell: (payment) => (
          <span>
            <span className="block font-medium text-foreground">
              {formatLabel(payment.eventType)}
            </span>
            <span className="text-muted-foreground">
              {formatDate(payment.eventDate)}
            </span>
          </span>
        ),
      },
      {
        id: "amount",
        header: "Customer paid",
        headerClassName: "text-right",
        cellClassName: "text-right",
        cell: (payment) => {
          const formatted = formatCentavos(payment.amountInCentavos);
          return (
            <span className="font-semibold tabular-nums text-foreground">
              {amountsVisible ? formatted : maskSensitiveAmount(formatted)}
            </span>
          );
        },
      },
      {
        id: "net",
        header: "Net earnings",
        headerClassName: "text-right",
        cellClassName: "text-right",
        cell: (payment) => {
          const formattedNet = formatCentavos(
            payment.providerNetAfterReversalsInCentavos,
          );
          const formattedReversed = formatCentavos(
            payment.providerReversedInCentavos,
          );
          return (
            <div className="min-w-[7.5rem] text-right">
              <span className="block font-semibold tabular-nums text-primary-strong">
                {amountsVisible
                  ? formattedNet
                  : maskSensitiveAmount(formattedNet)}
              </span>
              {payment.providerReversedInCentavos > 0 ? (
                <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
                  Reversed{" "}
                  {amountsVisible
                    ? formattedReversed
                    : maskSensitiveAmount(formattedReversed)}
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "status",
        header: "Status",
        cell: (payment) => <PaymentStatusCell payment={payment} />,
      },
      {
        id: "activity",
        header: "Activity date",
        cell: (payment) => (
          <span>
            <span className="block font-medium">{activityLabel(payment)}</span>
            <span className="text-muted-foreground">
              {formatDateTime(payment.activityDate)}
            </span>
          </span>
        ),
      },
    ],
    [amountsVisible],
  );

  const hasActiveFilters =
    payload.filters.datePreset !== "all_time" ||
    payload.filters.status !== "all" ||
    draftFilters.status !== "all";

  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-foreground">Payments Report</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Filtered customer payment history, provider earnings, refund reversals,
            and net totals for{" "}
            <span className="font-semibold text-foreground">
              {payload.periodLabel}
            </span>
            .
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2" data-print-hidden>
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={() => setAmountsVisible((current) => !current)}
          />
          <Button asChild variant="secondary" size="compact">
            <Link href="/provider/payments">
              Payments &amp; Payouts
              <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
          </Button>
          <ReportExportMenu
            disabled={loading || loadError !== null || hasUnappliedFilterChanges}
            exportingLabel={exportingLabel}
            onExportExcel={() => {
              void handleExportExcel();
            }}
            onExportCsv={handleExportCsv}
            onExportPdf={() => {
              void handleExportPdf();
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={loading || loadError !== null || hasUnappliedFilterChanges}
            onClick={handlePrintValues}
          >
            <Printer aria-hidden="true" className="size-4" />
            Print
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={loading || loadError !== null || hasUnappliedFilterChanges}
            onClick={() => {
              setArchiveSubmitError(null);
              setArchiveDialogOpen(true);
            }}
          >
            <Archive aria-hidden="true" className="size-4" />
            Archive report
          </Button>
        </div>
      </div>

      <ProviderReportDateFilterBar
        value={draftFilters}
        onChange={(nextDate) =>
          setDraftFilters((current) => ({...current, ...nextDate}))
        }
        onApply={handleApply}
        onReset={handleReset}
        loading={loading}
        hasActiveFilters={hasActiveFilters}
        dateLabel="Payment period"
        startDateLabel="From date"
        endDateLabel="To date"
        ariaLabel="Filter payment report"
        extraFilters={
          <div className="grid min-w-[11rem] flex-1 gap-1.5 sm:max-w-[14rem]">
            <label
              htmlFor="provider-payment-status-filter"
              className="text-xs font-semibold text-muted-foreground"
            >
              Payment status
            </label>
            <Select
              id="provider-payment-status-filter"
              aria-label="Payment status"
              value={draftFilters.status}
              disabled={loading}
              onChange={(event) => {
                const nextStatus = event.target.value as ProviderPaymentFilter;
                const nextFilters: ProviderPaymentsReportFilters = {
                  ...draftFilters,
                  status: nextStatus,
                };
                setDraftFilters(nextFilters);
                if (nextFilters.datePreset !== "custom") {
                  void fetchReport(nextFilters);
                }
              }}
            >
              <option value="all">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {formatLabel(status)}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      {hasUnappliedFilterChanges ? (
        <p
          role="status"
          className="rounded-xl border border-warning/30 bg-warning-subtle/50 px-4 py-2.5 text-xs font-medium text-foreground"
        >
          Filter changes have not been applied yet. Apply your filters before exporting, printing, or archiving.
        </p>
      ) : null}

      {validationError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-semibold text-destructive"
        >
          {validationError}
        </div>
      ) : null}

      {exportError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-medium text-destructive"
        >
          {exportError}
        </div>
      ) : null}

      {payload.summary.refundAwaitingConfirmation > 0 ? (
        <p
          role="status"
          aria-label="Refunds awaiting confirmation"
          className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-2.5 text-sm text-foreground"
        >
          {payload.summary.refundAwaitingConfirmation.toLocaleString("en-PH")}{" "}
          {payload.summary.refundAwaitingConfirmation === 1
            ? "refund is"
            : "refunds are"}{" "}
          awaiting confirmation in this period.
        </p>
      ) : null}

      {(payload.unmatchedEarningsCount ?? 0) > 0 &&
      (payload.unmatchedEarningsNetInCentavos ?? 0) > 0 ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-secondary/40 px-4 py-2.5 text-xs text-muted-foreground"
        >
          {(payload.unmatchedEarningsCount ?? 0).toLocaleString("en-PH")}{" "}
          historical or unlinked earning{" "}
          {payload.unmatchedEarningsCount === 1 ? "record" : "records"} (
          <span className="font-semibold tabular-nums text-foreground">
            {amountsVisible
              ? formatCentavos(payload.unmatchedEarningsNetInCentavos ?? 0)
              : maskSensitiveAmount(
                  formatCentavos(payload.unmatchedEarningsNetInCentavos ?? 0),
                )}
          </span>{" "}
          net) could not be matched to an active booking payment row and{" "}
          {payload.unmatchedEarningsCount === 1 ? "is" : "are"} excluded from
          this payment list.
        </p>
      ) : null}

      <section aria-label="Payments report summary">
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {printableSpec.summary.map((item) => {
            const helper =
              item.label === "Payments"
                ? "Matching online payment records"
                : item.label === "Earned"
                  ? "Provider share before refunds"
                  : item.label === "Refunded / Reversed"
                    ? "Provider share reversed on refunds"
                    : "Earned minus refunded / reversed";
            return (
              <div
                key={item.label}
                className="rounded-card border border-border bg-card px-4 py-3.5 shadow-card"
              >
                <dt className="text-xs font-semibold text-muted-foreground">
                  {item.label}
                </dt>
                <dd className="mt-1 truncate text-xl font-black tabular-nums text-primary-strong">
                  {item.label === "Payments" ? (
                    item.value
                  ) : (
                    <SensitiveAmount
                      label={item.label}
                      value={item.value}
                      visible={amountsVisible}
                      showToggle={false}
                    />
                  )}
                </dd>
                <p className="mt-1 text-xs text-muted-foreground">{helper}</p>
              </div>
            );
          })}
        </dl>
      </section>

      <section className="grid min-w-0 gap-3" aria-label="Customer payment records">
        <p
          role="status"
          className={loading ? "sr-only" : "text-sm text-muted-foreground"}
        >
          {loading
            ? "Loading payment report..."
            : loadError
              ? "Payment report unavailable."
              : `${payload.rows.length.toLocaleString("en-PH")} ${payload.rows.length === 1 ? "payment" : "payments"} in ${payload.periodLabel}.`}
        </p>

        <DataTable
          columns={columns}
          rows={loading || loadError ? [] : visibleRows}
          getRowId={(payment) => payment.paymentId}
          caption="Provider payment report results"
          updating={loading}
          error={loadError ?? undefined}
          onRetry={() => void fetchReport(draftFilters)}
          emptyTitle={
            hasActiveFilters
              ? "No payments match these filters"
              : "No payment activity yet"
          }
          emptyDescription={
            hasActiveFilters
              ? "Try choosing a broader date range or another payment status."
              : "Customer payment records linked to your booking requests will appear here."
          }
          emptyKind={hasActiveFilters ? "search" : "payments"}
          rowActionsLabel="View payment"
          rowActions={(payment) => (
            <Button
              type="button"
              variant="secondary"
              size="compact"
              onClick={() => void openPaymentDetail(payment.paymentId)}
              aria-label={`View payment for ${payment.customerDisplayName}`}
            >
              <Eye aria-hidden="true" className="size-4" />
              View
            </Button>
          )}
          renderMobileRow={(payment) => (
            <article className="grid gap-3 rounded-card border border-border bg-card p-4 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-foreground">
                    {payment.customerDisplayName}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {formatLabel(payment.eventType)} · {formatDate(payment.eventDate)}
                  </p>
                </div>
                <PaymentStatusCell payment={payment} />
              </div>

              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">
                    Customer paid
                  </dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                    {amountsVisible
                      ? formatCentavos(payment.amountInCentavos)
                      : maskSensitiveAmount(
                          formatCentavos(payment.amountInCentavos),
                        )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">
                    Net earnings
                  </dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-primary-strong">
                    {amountsVisible
                      ? formatCentavos(
                          payment.providerNetAfterReversalsInCentavos,
                        )
                      : maskSensitiveAmount(
                          formatCentavos(
                            payment.providerNetAfterReversalsInCentavos,
                          ),
                        )}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                <span className="text-xs text-muted-foreground">
                  {activityLabel(payment)} {formatDateTime(payment.activityDate)}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  onClick={() => void openPaymentDetail(payment.paymentId)}
                  aria-label={`View payment for ${payment.customerDisplayName}`}
                >
                  <Eye aria-hidden="true" className="size-4" />
                  View
                </Button>
              </div>
            </article>
          )}
        />

        {totalPages > 1 ? (
          <CursorPagination
            previousCursor={safePageIndex > 0 ? safePageIndex - 1 : null}
            nextCursor={safePageIndex + 1 < totalPages ? safePageIndex + 1 : null}
            onPrevious={(prev) => setPageIndex(prev)}
            onNext={(next) => setPageIndex(next)}
            loading={loading}
            pageLabel={formatPageLabel(safePageIndex + 1, totalPages)}
          />
        ) : null}
      </section>

      <ArchiveProviderPaymentsReportDialog
        open={archiveDialogOpen}
        payload={payload}
        filterSummary={printableSpec.filterSummary}
        defaultRetentionYears={initialDefaultRetentionYears}
        amountsVisible={amountsVisible}
        hasUnappliedFilterChanges={hasUnappliedFilterChanges}
        submitting={archiveSubmitting}
        error={archiveSubmitError}
        onOpenChange={setArchiveDialogOpen}
        onSubmit={(values) => {
          void handleSubmitArchive(values);
        }}
      />

      <ProviderPaymentDetailDrawer
        detail={selectedPayment}
        open={drawerOpen}
        loading={detailLoading}
        error={detailError}
        onOpenChange={(open) => {
          setDrawerOpen(open);
          if (!open) {
            detailRequestId.current += 1;
            setDetailLoading(false);
          }
        }}
        onRetry={() => {
          if (selectedPaymentId) void openPaymentDetail(selectedPaymentId);
        }}
      />
    </div>
  );
}

function PaymentStatusCell({payment}: {payment: ProviderPaymentsReportRow}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <StatusBadge status={payment.status} />
      {payment.refundStatus && payment.status !== "refunded" ? (
        <StatusBadge
          status={payment.refundStatus}
          label={
            payment.refundStatus === "requested"
              ? "Refund pending"
              : payment.refundStatus === "processing"
                ? "Refund processing"
                : "Refund completed"
          }
        />
      ) : null}
    </div>
  );
}

function activityLabel(payment: ProviderPaymentsReportRow): string {
  if (payment.status === "paid" && payment.paidAt) return "Paid";
  if (payment.status === "failed" && payment.failedAt) return "Failed";
  if (payment.status === "expired" && payment.expiredAt) return "Expired";
  if (payment.status === "refunded" && payment.refundedAt) return "Refunded";
  return "Recorded";
}

function formatLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

function formatCentavos(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(date);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}
