"use client";

import {
  ChevronRight,
  Eye,
  FileClock,
  FileDown,
  Printer,
} from "lucide-react";

import {useEffect, useMemo, useRef, useState} from "react";

import {
  PAYMENT_STATUSES,
} from "@feasta/shared-types";

import {
  CursorPagination,
  DataTable,
  type DataTableColumn,
} from "@/components/data";
import {formatPageLabel} from "@/lib/pagination";
import {PageHeading} from "@/components/layout/page-heading";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {buildProviderPaymentsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import type {
  ProviderFinanceOverview,
} from "@/lib/provider/payments/provider-finance-types";
import type {
  ProviderPayment,
  ProviderPaymentDetail,
  ProviderPaymentFilter,
  ProviderPaymentFilters,
  ProviderPaymentPage,
} from "@/lib/provider/payments/provider-payment-types";

import {
  loadProviderPaymentAction,
  loadProviderPaymentsAction,
} from "./actions";
import {ProviderFinancePanel} from "./provider-finance-panel";
import {ProviderPaymentDetailDrawer} from "./provider-payment-detail-drawer";
import {PaymentFlowOverview} from "@/components/shared/payment-flow-overview";

type ProviderPaymentsClientProps = {
  initialPage: ProviderPaymentPage;
  initialFilters: ProviderPaymentFilters;
  initialFinance?: ProviderFinanceOverview;
  hideHeading?: boolean;
};

const EMPTY_PROVIDER_FINANCE: ProviderFinanceOverview = {
  payoutAccount: {
    setupStatus: "not_started",
    linkedAccountType: null,
    invitationStatus: null,
    activationStatus: null,
    payoutReady: false,
    relationshipStatus: null,
    settlementTransportMode: "disabled",
    settlementTransportReady: false,
    paymongoAccountId: null,
    childAccountPresent: false,
    activationProfileComplete: false,
    identityVerificationStatus: null,
    gatewayLastStatusCode: null,
    updatedAt: null,
  },
  earningSummary: {
    pendingAmountInCentavos: 0,
    availableAmountInCentavos: 0,
    paidAmountInCentavos: 0,
    reversedAmountInCentavos: 0,
  },
  earnings: [],
  settlementSummary: {
    awaitingAvailabilityAmountInCentavos: 0,
    readyAmountInCentavos: 0,
    reservedAmountInCentavos: 0,
    paidOutAmountInCentavos: 0,
    reconciliationRequiredCount: 0,
  },
  settlements: [],
  mockWithdrawals: [],
};

const FIRST_PAGE_CURSOR = "__first_provider_payment_page__";

const filterOptions: readonly {
  value: ProviderPaymentFilter;
  label: string;
}[] = [
  {value: "all", label: "All"},
  ...PAYMENT_STATUSES.map((status) => ({
    value: status,
    label: formatLabel(status),
  })),
];

export function ProviderPaymentsClient({
  initialPage,
  initialFilters,
  initialFinance = EMPTY_PROVIDER_FINANCE,
  hideHeading = false,
}: ProviderPaymentsClientProps) {

  const [page, setPage] = useState(initialPage);
  const [filters, setFilters] = useState(initialFilters);
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<ProviderPaymentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const listRequestId = useRef(0);
  const detailRequestId = useRef(0);
  const statusPageCacheRef = useRef<
    Map<ProviderPaymentFilter, Omit<ProviderPaymentPage, "summary">>
  >(new Map());
  useEffect(() => {
    if (!initialFilters.cursor) {
      const {
        payments,
        nextCursor,
        hasMore,
        skippedMalformedCount,
        totalCount,
        totalPages,
      } = initialPage;
      statusPageCacheRef.current.set(initialFilters.status, {
        payments,
        nextCursor,
        hasMore,
        skippedMalformedCount,
        totalCount,
        totalPages,
      });
    }
  }, [initialFilters.cursor, initialFilters.status, initialPage]);
  useEffect(() => () => { detailRequestId.current += 1; listRequestId.current += 1; }, []);

  const visibleFilterOptions = useMemo(() => {
    if (!initialPage.availableStatuses) {
      return filterOptions;
    }
    const availableSet = new Set<ProviderPaymentFilter>([
      "all",
      ...initialPage.availableStatuses,
      filters.status,
    ]);
    return filterOptions.filter((option) => availableSet.has(option.value));
  }, [filters.status, initialPage.availableStatuses]);

  const columns = useMemo<readonly DataTableColumn<ProviderPayment>[]>(() => [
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
      header: "Payment amount",
      cell: (payment) => (
        <div className="min-w-[8rem]">
          <span className="block font-semibold tabular-nums text-primary-strong">
            {formatCentavos(payment.amountInCentavos)}
          </span>
          {payment.formattedProviderNetAmount ? (
            <span className="mt-0.5 block text-xs font-semibold tabular-nums text-foreground">
              Net {payment.formattedProviderNetAmount}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "status",
      header: "Payment status",
      cell: (payment) => <PaymentStatus payment={payment} />,
    },
    {
      id: "activity",
      header: "Activity date",
      cell: (payment) => (
        <span>
          <span className="block font-medium">{activityLabel(payment)}</span>
          <span className="text-muted-foreground">
            {formatDateTime(activityDate(payment))}
          </span>
        </span>
      ),
    },
  ], []);

  const loadPage = async (
    nextFilters: ProviderPaymentFilters,
    nextHistory: string[],
    nextPageNumber: number,
  ) => {
    const requestId = ++listRequestId.current;
    setFilters(nextFilters);
    setCursorHistory(nextHistory);
    setPageNumber(nextPageNumber);
    setLoading(true);
    setLoadError(null);

    try {
      const result = await loadProviderPaymentsAction(nextFilters);
      if (requestId !== listRequestId.current) return;
      if (!nextFilters.cursor) {
        statusPageCacheRef.current.set(nextFilters.status, result);
      }
      setPage(current => ({...current, ...result, summary: current.summary}));
      setFilters(nextFilters);
      setCursorHistory(nextHistory);
      setPageNumber(nextPageNumber);
    } catch {
      if (requestId !== listRequestId.current) return;
      setLoadError("Payment activity could not be loaded. Please try again.");
    } finally {
      if (requestId === listRequestId.current) setLoading(false);
    }
  };

  const selectFilter = (status: ProviderPaymentFilter) => {
    if (status === filters.status) return;
    const url = new URL(window.location.href);
    if (status === "all") url.searchParams.delete("status");
    else url.searchParams.set("status", status);
    window.history.pushState(null, "", url);

    const cached = statusPageCacheRef.current.get(status);
    if (cached) {
      listRequestId.current += 1;
      setPage(current => ({...current, ...cached, summary: current.summary}));
      setFilters({...filters, status, cursor: null});
      setCursorHistory([]);
      setPageNumber(1);
      setLoadError(null);
      setLoading(false);
      return;
    }

    void loadPage({...filters, status, cursor: null}, [], 1);
  };

  useEffect(() => {
    const restore = () => {
      const requested = new URL(window.location.href).searchParams.get("status");
      const status = filterOptions.find(option => option.value === requested)?.value ?? "all";
      void loadPage({status, pageSize: initialFilters.pageSize, cursor: null}, [], 1);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initialFilters.pageSize]);

  const openPayment = async (paymentId: string) => {
    const requestId = ++detailRequestId.current;
    setSelectedPaymentId(paymentId);
    setSelectedPayment(null);
    setDetailError(null);
    setDetailLoading(true);
    setDrawerOpen(true);

    try {
      const result = await loadProviderPaymentAction(paymentId);
      if (requestId !== detailRequestId.current) return;
      setSelectedPayment(result);
    } catch {
      if (requestId !== detailRequestId.current) return;
      setDetailError("The latest payment details could not be loaded. Please try again.");
    } finally {
      if (requestId === detailRequestId.current) setDetailLoading(false);
    }
  };

  const previousCursor = cursorHistory.at(-1) ?? null;
  const emptyCopy = getEmptyCopy(filters.status);

  const printableSpec = useMemo(
    () =>
      buildProviderPaymentsReportSpec({
        payments: page.payments,
        summary: page.summary,
        finance: initialFinance,
        statusFilter: filters.status,
        pageNumber,
        hasMore: page.hasMore,
      }),
    [
      filters.status,
      initialFinance,
      page.hasMore,
      page.payments,
      page.summary,
      pageNumber,
    ],
  );

  const handleExportPdf = async () => {
    setExportError(null);
    setIsExportingPdf(true);
    try {
      await downloadSubModuleReportPdf({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setExportError("The PDF report could not be generated. Please try again.");
    } finally {
      setIsExportingPdf(false);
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

  return (
    <div className="grid min-w-0 gap-6">
      {hideHeading ? null : (
        <PageHeading
          eyebrow="Provider finance"
          title="Payments"
          description="Track direct customer payments, manage your payout destination, and review settlement history."
        />
      )}

      <details className="group rounded-xl border border-border/80 bg-secondary/50 transition-colors duration-fast open:bg-secondary/35">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground sm:px-4 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-primary transition-transform duration-fast group-open:rotate-90 motion-reduce:transition-none"
          />
          <span>How direct payments, earnings, and refunds work</span>
        </summary>
        <div className="px-3.5 pb-4 pt-1 sm:px-4">
          <PaymentFlowOverview embedded />
        </div>
      </details>

      <ProviderFinancePanel
        initialFinance={initialFinance}
      />

      {page.summary.refundAwaitingConfirmation > 0 ? (
        <p role="status" aria-label="Refunds awaiting confirmation" className="rounded-md border border-warning/20 bg-warning/5 px-3 py-2 text-sm">
          {page.summary.refundAwaitingConfirmation.toLocaleString("en-PH")}{" "}
          {page.summary.refundAwaitingConfirmation === 1 ? "refund is" : "refunds are"} awaiting confirmation.
        </p>
      ) : null}

      <p className="text-sm text-muted-foreground">Customer payments split directly to your linked payout account and FEASTA’s service fee. Reload the page to refresh all financial summaries.</p>

      <section
        className="rounded-card border border-border bg-card p-3 shadow-card"
        aria-labelledby="provider-payment-filter-heading"
      >
        <h2 id="provider-payment-filter-heading" className="sr-only">
          Filter booking payments
        </h2>
        <div
          className="flex max-w-full gap-2 overflow-x-auto pb-1"
          role="group"
          aria-label="Payment status filters"
        >
          {visibleFilterOptions.map((option) => (
            <Button
              key={option.value}
              variant={filters.status === option.value ? "primary" : "secondary"}
              size="compact"
              className="shrink-0"
              aria-pressed={filters.status === option.value}
              onClick={() => selectFilter(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </section>

      <section className="grid min-w-0 gap-4" aria-labelledby="payment-history-heading">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="payment-history-heading" className="text-xl font-bold">
              Customer Payments
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Customer payment records linked to your provider requests.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2" data-print-hidden>
            <Button
              type="button"
              size="compact"
              disabled={loading || loadError !== null || isExportingPdf}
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
              disabled={loading || loadError !== null}
              onClick={handlePrintValues}
            >
              <Printer aria-hidden="true" className="size-4" />
              Print
            </Button>
          </div>
        </div>

        {exportError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-medium text-destructive"
          >
            {exportError}
          </div>
        ) : null}

        <p role="status" className={loading ? "sr-only" : "text-sm text-muted-foreground"}>{loading ? "" : loadError ? "Payment results unavailable." : `${page.payments.length} payments shown.`}</p>
        <DataTable
          columns={columns}
          rows={loading || loadError ? [] : page.payments}
          getRowId={(payment) => payment.paymentId}
          caption="Provider booking payment results"
          updating={loading}
          error={loadError ?? undefined}
          onRetry={() => void loadPage(filters, cursorHistory, pageNumber)}
          emptyTitle={emptyCopy.title}
          emptyDescription={emptyCopy.description}
          rowActionsLabel="View payment"
          rowActions={(payment) => (
            <Button
              variant="ghost"
              size="compact"
              aria-label={`View payment for ${payment.customerDisplayName}`}
              onClick={() => void openPayment(payment.paymentId)}
            >
              <Eye aria-hidden="true" className="size-4" />
              View
            </Button>
          )}
          renderMobileRow={(payment) => (
            <PaymentMobileCard
              payment={payment}
              onView={() => void openPayment(payment.paymentId)}
            />
          )}
        />
      </section>

      <CursorPagination
        previousCursor={previousCursor}
        nextCursor={page.nextCursor}
        loading={loading || loadError !== null}
        pageLabel={formatPageLabel(pageNumber, page.totalPages, {hasMore: page.hasMore})}
        onPrevious={(cursor) => {
          const nextHistory = cursorHistory.slice(0, -1);
          const nextCursor = cursor === FIRST_PAGE_CURSOR ? null : cursor;
          void loadPage(
            {...filters, cursor: nextCursor},
            nextHistory,
            Math.max(1, pageNumber - 1),
          );
        }}
        onNext={(cursor) => {
          const currentCursor = filters.cursor ?? FIRST_PAGE_CURSOR;
          void loadPage(
            {...filters, cursor},
            [...cursorHistory, currentCursor],
            pageNumber + 1,
          );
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
            setSelectedPaymentId(null);
            setSelectedPayment(null);
            setDetailError(null);
          }
        }}
        onRetry={() => selectedPaymentId && void openPayment(selectedPaymentId)}
      />
    </div>
  );
}

function PaymentStatus({payment}: {payment: ProviderPayment}) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <StatusBadge status={payment.status} />
      {payment.status === "paid" && payment.refundStatus === "requested" ? (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning">
          <FileClock aria-hidden="true" className="size-3.5" />
          Refund pending
        </span>
      ) : null}
    </span>
  );
}

function PaymentMobileCard({
  payment,
  onView,
}: {
  payment: ProviderPayment;
  onView: () => void;
}) {
  return (
    <article className="grid gap-4 rounded-card border border-border bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-bold">{payment.customerDisplayName}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatLabel(payment.eventType)}
          </p>
        </div>
        <PaymentStatus payment={payment} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Payment amount</dt>
          <dd className="mt-1 font-semibold text-primary-strong">
            {formatCentavos(payment.amountInCentavos)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Activity</dt>
          <dd className="mt-1 font-medium">{formatDateTime(activityDate(payment))}</dd>
        </div>
        {payment.formattedProviderNetAmount ? (
          <div>
            <dt className="text-muted-foreground">Provider net</dt>
            <dd className="mt-1 font-semibold">{payment.formattedProviderNetAmount}</dd>
          </div>
        ) : null}
      </dl>
      <Button
        variant="secondary"
        size="compact"
        onClick={onView}
        aria-label={`View payment for ${payment.customerDisplayName}`}
      >
        <Eye aria-hidden="true" className="size-4" />
        View payment
      </Button>
    </article>
  );
}

function getEmptyCopy(status: ProviderPaymentFilter) {
  if (status === "all") {
    return {
      title: "No payment activity yet",
      description: "Customer payment activity for your booking requests will appear here.",
    };
  }

  return {
    title: "No payments match this status",
    description: `No ${formatLabel(status).toLowerCase()} payment records are available.`,
  };
}

function activityDate(payment: ProviderPayment): string {
  if (payment.status === "paid" && payment.paidAt) return payment.paidAt;
  if (payment.status === "failed" && payment.failedAt) return payment.failedAt;
  if (payment.status === "expired" && payment.expiredAt) return payment.expiredAt;
  if (payment.status === "refunded" && payment.refundedAt) return payment.refundedAt;
  return payment.updatedAt ?? payment.createdAt;
}

function activityLabel(payment: ProviderPayment): string {
  if (payment.status === "paid" && payment.paidAt) return "Paid";
  if (payment.status === "failed" && payment.failedAt) return "Failed";
  if (payment.status === "expired" && payment.expiredAt) return "Expired";
  if (payment.status === "refunded" && payment.refundedAt) return "Refunded";
  return payment.updatedAt ? "Updated" : "Created";
}

function formatCentavos(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function formatLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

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
