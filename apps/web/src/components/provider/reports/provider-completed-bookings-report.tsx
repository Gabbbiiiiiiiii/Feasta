"use client";

import {
  CalendarCheck2,
  ExternalLink,
  FileDown,
  Printer,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import {useMemo, useRef, useState, type FormEvent} from "react";

import {
  loadProviderCompletedBookingsExportAction,
  loadProviderCompletedBookingsReportAction,
} from "@/app/provider/reports/actions";
import {
  CursorPagination,
  DataTable,
  SummaryCard,
  type DataTableColumn,
} from "@/components/data";
import {Button} from "@/components/ui/button";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {formatPageLabel} from "@/lib/pagination";
import type {
  ProviderBooking,
  ProviderBookingPage,
} from "@/lib/provider/bookings/provider-booking-types";
import {buildProviderCompletedBookingsReportSpec} from "@/lib/provider/reports/provider-report-specs";

function formatPeso(pesos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pesos)}`;
}

function formatEventDate(value: string, time: string | null): string {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value || "—";
  const datePart = new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(new Date(ms));
  return time ? `${datePart} · ${time}` : datePart;
}

function formatEventLabel(value: string): string {
  return value
    .replace(/[_-]+/gu, " ")
    .replace(/\b\w/gu, (char) => char.toUpperCase());
}

type ProviderCompletedBookingsReportProps = {
  initialPage: ProviderBookingPage;
  initialDateFrom?: string;
  initialDateTo?: string;
};

export function ProviderCompletedBookingsReport({
  initialPage,
  initialDateFrom = "",
  initialDateTo = "",
}: ProviderCompletedBookingsReportProps) {
  const [page, setPage] = useState(initialPage);
  const [dateFrom, setDateFrom] = useState(initialDateFrom);
  const [dateTo, setDateTo] = useState(initialDateTo);
  const [appliedRange, setAppliedRange] = useState({
    dateFrom: initialDateFrom,
    dateTo: initialDateTo,
  });
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const requestIdRef = useRef(0);

  const summary = useMemo(() => {
    const shownCount = page.bookings.length;
    const totalCount = page.totalCount ?? shownCount;
    const totalGuests = page.bookings.reduce(
      (sum, booking) => sum + (booking.guestCount || 0),
      0,
    );
    const totalNetPesos = page.bookings.reduce(
      (sum, booking) => sum + (booking.providerNetAmount || 0),
      0,
    );
    return {shownCount, totalCount, totalGuests, totalNetPesos};
  }, [page.bookings, page.totalCount]);

  async function fetchReport(input: {
    nextDateFrom: string;
    nextDateTo: string;
    cursor: string | null;
    nextHistory: string[];
    nextPageNumber: number;
  }) {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setActionError(null);

    try {
      const result = await loadProviderCompletedBookingsReportAction({
        pageSize: 20,
        cursor: input.cursor,
        dateFrom: input.nextDateFrom || null,
        dateTo: input.nextDateTo || null,
      });
      if (requestId !== requestIdRef.current) return;
      setPage(result);
      setAppliedRange({
        dateFrom: input.nextDateFrom,
        dateTo: input.nextDateTo,
      });
      setCursorHistory(input.nextHistory);
      setPageNumber(input.nextPageNumber);
    } catch {
      if (requestId !== requestIdRef.current) return;
      setError("Completed bookings could not be loaded. Please try again.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }

  function onSubmitFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError("Start date cannot be later than end date.");
      return;
    }
    void fetchReport({
      nextDateFrom: dateFrom,
      nextDateTo: dateTo,
      cursor: null,
      nextHistory: [],
      nextPageNumber: 1,
    });
  }

  function onClearFilter() {
    setDateFrom("");
    setDateTo("");
    void fetchReport({
      nextDateFrom: "",
      nextDateTo: "",
      cursor: null,
      nextHistory: [],
      nextPageNumber: 1,
    });
  }

  async function resolveReportRows(): Promise<readonly ProviderBooking[]> {
    if (!page.hasMore && cursorHistory.length === 0) {
      return page.bookings;
    }
    return loadProviderCompletedBookingsExportAction({
      dateFrom: appliedRange.dateFrom || null,
      dateTo: appliedRange.dateTo || null,
    });
  }

  async function handleExportPdf() {
    setActionError(null);
    setIsExportingPdf(true);
    try {
      const rows = await resolveReportRows();
      const spec = buildProviderCompletedBookingsReportSpec({
        bookings: rows,
        dateFrom: appliedRange.dateFrom,
        dateTo: appliedRange.dateTo,
      });
      await downloadSubModuleReportPdf(spec);
    } catch {
      setActionError("The PDF report could not be generated. Please try again.");
    } finally {
      setIsExportingPdf(false);
    }
  }

  function handlePrintValues() {
    setActionError(null);
    if (!page.hasMore && cursorHistory.length === 0) {
      try {
        const spec = buildProviderCompletedBookingsReportSpec({
          bookings: page.bookings,
          dateFrom: appliedRange.dateFrom,
          dateTo: appliedRange.dateTo,
        });
        printSubModuleReport(spec);
      } catch {
        setActionError("Print preview could not be opened. Please try again.");
      }
      return;
    }

    setIsPrinting(true);
    void resolveReportRows()
      .then((rows) => {
        const spec = buildProviderCompletedBookingsReportSpec({
          bookings: rows,
          dateFrom: appliedRange.dateFrom,
          dateTo: appliedRange.dateTo,
        });
        printSubModuleReport(spec);
      })
      .catch(() => {
        setActionError("Print preview could not be opened. Please try again.");
      })
      .finally(() => {
        setIsPrinting(false);
      });
  }

  const currentSpecPreview = useMemo(
    () =>
      buildProviderCompletedBookingsReportSpec({
        bookings: page.bookings,
        dateFrom: appliedRange.dateFrom,
        dateTo: appliedRange.dateTo,
      }),
    [appliedRange.dateFrom, appliedRange.dateTo, page.bookings],
  );

  const columns = useMemo<readonly DataTableColumn<ProviderBooking>[]>(
    () => [
      {
        id: "customer",
        header: "Customer",
        cell: (booking) => (
          <span className="block min-w-[9rem] font-semibold text-foreground">
            {booking.customerDisplayName}
          </span>
        ),
      },
      {
        id: "event",
        header: "Event",
        cell: (booking) => (
          <span className="whitespace-nowrap text-sm text-foreground">
            {formatEventLabel(booking.eventType)}
          </span>
        ),
      },
      {
        id: "package",
        header: "Package / Service",
        cell: (booking) => (
          <span className="block max-w-[16rem] truncate text-sm text-foreground">
            {booking.packageName ?? booking.serviceSummary}
          </span>
        ),
      },
      {
        id: "eventDate",
        header: "Event Date",
        cell: (booking) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {formatEventDate(booking.eventDate, booking.eventTime)}
          </span>
        ),
      },
      {
        id: "guests",
        header: "Guests",
        cell: (booking) => (
          <span className="whitespace-nowrap text-sm tabular-nums text-foreground">
            {booking.guestCount.toLocaleString("en-PH")} pax
          </span>
        ),
      },
      {
        id: "net",
        header: "Provider Net",
        cell: (booking) => (
          <span className="whitespace-nowrap font-semibold tabular-nums text-primary-strong">
            {formatPeso(booking.providerNetAmount)}
          </span>
        ),
      },
      {
        id: "action",
        header: "Record",
        cell: (booking) => (
          <Link
            href={`/provider/bookings?request=${encodeURIComponent(booking.providerRequestId)}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-link hover:text-link-hover"
          >
            View
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        ),
      },
    ],
    [],
  );

  const hasFilters = Boolean(appliedRange.dateFrom || appliedRange.dateTo);

  return (
    <div className="grid min-w-0 gap-6">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            id="completed-bookings-report-heading"
            className="text-lg font-black tracking-tight text-foreground"
          >
            Completed Bookings Report
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Settled and fulfilled event records with guest totals and provider net
            amounts.
          </p>
          <p className="mt-1.5 text-xs font-semibold text-primary-strong">
            Period: {currentSpecPreview.periodLabel}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2" data-print-hidden>
          <Button
            type="button"
            size="compact"
            disabled={loading || Boolean(error) || isExportingPdf || isPrinting}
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
            disabled={loading || Boolean(error) || isExportingPdf || isPrinting}
            onClick={handlePrintValues}
          >
            <Printer aria-hidden="true" className="size-4" />
            {isPrinting ? "Preparing print..." : "Print"}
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

      <section
        className="grid gap-4 sm:grid-cols-3"
        aria-label="Completed bookings summary"
      >
        <SummaryCard
          label="Completed bookings"
          value={summary.totalCount.toLocaleString("en-PH")}
          supportingMetric={
            hasFilters ? "Within selected date range" : "All completed events"
          }
          icon={<CalendarCheck2 className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Guests served (page)"
          value={summary.totalGuests.toLocaleString("en-PH")}
          supportingMetric={`Across ${summary.shownCount} shown ${summary.shownCount === 1 ? "booking" : "bookings"}`}
          icon={<Users className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Provider net (page)"
          value={formatPeso(summary.totalNetPesos)}
          supportingMetric="Net provider share for shown records"
          icon={<Wallet className="size-5" aria-hidden="true" />}
        />
      </section>

      <section
        className="flex flex-col gap-4 rounded-card border border-border bg-card p-4 shadow-card lg:flex-row lg:items-end lg:justify-between"
        aria-label="Completed bookings report filters"
      >
        <form
          onSubmit={onSubmitFilter}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
            From event date
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              disabled={loading}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
            To event date
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              disabled={loading}
              className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              size="compact"
              disabled={loading}
              className="h-10 min-h-10 rounded-full px-4 text-xs font-semibold"
            >
              Apply
            </Button>
            {dateFrom || dateTo || hasFilters ? (
              <Button
                type="button"
                variant="secondary"
                size="compact"
                disabled={loading}
                className="h-10 min-h-10 rounded-full px-4 text-xs font-semibold"
                onClick={onClearFilter}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </section>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            className="h-9 min-h-9 rounded-full px-3.5 text-xs"
            onClick={() =>
              void fetchReport({
                nextDateFrom: appliedRange.dateFrom,
                nextDateTo: appliedRange.dateTo,
                cursor: null,
                nextHistory: [],
                nextPageNumber: 1,
              })
            }
          >
            Try again
          </Button>
        </div>
      ) : null}

      <section
        className="grid min-w-0 gap-3"
        aria-labelledby="completed-bookings-report-heading"
      >
        <div className="flex flex-wrap items-baseline justify-end gap-2">
          <p className="text-xs font-medium text-muted-foreground" role="status">
            {loading
              ? "Loading completed bookings…"
              : `${page.bookings.length} ${page.bookings.length === 1 ? "booking" : "bookings"} shown`}
          </p>
        </div>

        <DataTable
          columns={columns}
          rows={loading || error ? [] : page.bookings}
          getRowId={(booking) => booking.providerRequestId}
          caption="Completed bookings report"
          updating={loading}
          emptyTitle={
            hasFilters
              ? "No completed bookings in this range"
              : "No completed bookings yet"
          }
          emptyDescription={
            hasFilters
              ? "Try widening or clearing the event date filter."
              : "Completed customer events will appear here once fulfilled."
          }
        />

        {page.hasMore || cursorHistory.length > 0 ? (
          <CursorPagination
            pageLabel={formatPageLabel(pageNumber, page.totalPages ?? null)}
            previousCursor={
              cursorHistory.length > 0
                ? (cursorHistory.slice(0, -1).at(-1) ?? "")
                : null
            }
            nextCursor={page.hasMore ? page.nextCursor : null}
            loading={loading}
            onPrevious={(targetCursor) => {
              const priorHistory = cursorHistory.slice(0, -1);
              void fetchReport({
                nextDateFrom: appliedRange.dateFrom,
                nextDateTo: appliedRange.dateTo,
                cursor: targetCursor || null,
                nextHistory: priorHistory,
                nextPageNumber: Math.max(1, pageNumber - 1),
              });
            }}
            onNext={(nextCursor) => {
              void fetchReport({
                nextDateFrom: appliedRange.dateFrom,
                nextDateTo: appliedRange.dateTo,
                cursor: nextCursor,
                nextHistory: [...cursorHistory, nextCursor],
                nextPageNumber: pageNumber + 1,
              });
            }}
          />
        ) : null}
      </section>
    </div>
  );
}
