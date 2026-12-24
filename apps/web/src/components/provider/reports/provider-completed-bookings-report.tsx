"use client";

import {Eye, Printer} from "lucide-react";
import {useEffect, useMemo, useRef, useState} from "react";

import {
  loadProviderBookingAction,
  loadProviderBookingTimelineAction,
} from "@/app/provider/bookings/actions";
import {ProviderBookingDetailDrawer} from "@/app/provider/bookings/provider-booking-detail-drawer";
import {loadProviderCompletedBookingsReportAction} from "@/app/provider/reports/actions";
import {CursorPagination} from "@/components/data/cursor-pagination";
import {DataTable, type DataTableColumn} from "@/components/data/data-table";
import {ProviderReportDateFilterBar} from "@/components/provider/reports/provider-report-date-filter-bar";
import {ReportExportMenu} from "@/components/shared/report-export-menu";
import {Button} from "@/components/ui/button";
import {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {computeTotalPages, formatPageLabel} from "@/lib/pagination";
import {formatEventTimeRange} from "@/lib/presentation/event-time";
import type {
  ProviderBooking,
  ProviderBookingTimeline,
} from "@/lib/provider/bookings/provider-booking-types";
import {
  DEFAULT_PROVIDER_COMPLETED_BOOKINGS_FILTERS,
  type ProviderCompletedBookingsReportFilters,
  type ProviderCompletedBookingsReportPayload,
  type ProviderCompletedBookingsReportRow,
} from "@/lib/provider/reports/provider-completed-bookings-report-types";
import {validateProviderDateFilter} from "@/lib/provider/reports/provider-report-dates";
import {buildProviderCompletedBookingsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import {
  downloadProviderCompletedBookingsReportCsv,
  downloadProviderCompletedBookingsReportExcel,
} from "@/lib/provider/reports/provider-report-spreadsheet";

const PAGE_SIZE = 20;

type ProviderCompletedBookingsReportProps = {
  initialPayload: ProviderCompletedBookingsReportPayload;
};

function formatPeso(pesos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pesos)}`;
}

function formatEventDate(
  iso: string,
  time?: string | null,
  endTime?: string | null,
): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const formatted = new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(new Date(ms));
  const timeLabel = formatEventTimeRange(time, endTime) || time;
  return timeLabel ? `${formatted} · ${timeLabel}` : formatted;
}

function formatEventLabel(value: string): string {
  return value
    .replace(/[_-]+/gu, " ")
    .replace(/\b\w/gu, (char) => char.toUpperCase());
}

export function ProviderCompletedBookingsReport({
  initialPayload,
}: ProviderCompletedBookingsReportProps) {
  const [payload, setPayload] = useState(initialPayload);
  const [draftFilters, setDraftFilters] =
    useState<ProviderCompletedBookingsReportFilters>(initialPayload.filters);
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<
    "excel" | "pdf" | null
  >(null);
  const [amountsVisible, setAmountsVisible] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    null,
  );
  const [selectedBooking, setSelectedBooking] =
    useState<ProviderBooking | null>(null);
  const [selectedTimeline, setSelectedTimeline] =
    useState<ProviderBookingTimeline | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);

  useEffect(
    () => () => {
      requestIdRef.current += 1;
      detailRequestIdRef.current += 1;
    },
    [],
  );

  const printableSpec = useMemo(
    () => buildProviderCompletedBookingsReportSpec(payload),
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

  function syncUrl(nextFilters: ProviderCompletedBookingsReportFilters) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "completed");
    params.delete("dateFrom");
    params.delete("dateTo");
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
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      query ? `${window.location.pathname}?${query}` : window.location.pathname,
    );
  }

  async function fetchReport(
    nextFilters: ProviderCompletedBookingsReportFilters,
  ) {
    const dateError = validateProviderDateFilter(nextFilters);
    if (dateError) {
      setValidationError(dateError);
      return;
    }

    const requestId = ++requestIdRef.current;
    setValidationError(null);
    setError(null);
    setActionError(null);
    setLoading(true);
    syncUrl(nextFilters);

    try {
      const result = await loadProviderCompletedBookingsReportAction(nextFilters);
      if (requestId !== requestIdRef.current) return;
      setPayload(result);
      setDraftFilters(result.filters);
      setPageIndex(0);
    } catch (loadError) {
      if (requestId !== requestIdRef.current) return;
      setError(
        loadError instanceof Error &&
          loadError.message.includes("5,000-record safety limit")
          ? loadError.message
          : "Completed bookings could not be loaded. Please try again.",
      );
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }

  function handleApply() {
    void fetchReport(draftFilters);
  }

  function handleReset() {
    setDraftFilters(DEFAULT_PROVIDER_COMPLETED_BOOKINGS_FILTERS);
    void fetchReport(DEFAULT_PROVIDER_COMPLETED_BOOKINGS_FILTERS);
  }

  async function handleExportExcel() {
    setActionError(null);
    setExportingFormat("excel");
    try {
      await downloadProviderCompletedBookingsReportExcel(payload);
    } catch {
      setActionError(
        "The Excel report could not be generated. Please try again.",
      );
    } finally {
      setExportingFormat(null);
    }
  }

  function handleExportCsv() {
    setActionError(null);
    try {
      downloadProviderCompletedBookingsReportCsv(payload);
    } catch {
      setActionError(
        "The CSV report could not be generated. Please try again.",
      );
    }
  }

  async function handleExportPdf() {
    setActionError(null);
    setExportingFormat("pdf");
    try {
      await downloadSubModuleReportPdf({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError("The PDF report could not be generated. Please try again.");
    } finally {
      setExportingFormat(null);
    }
  }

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

  function handlePrintValues() {
    setActionError(null);
    try {
      printSubModuleReport({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError("Print preview could not be opened. Please try again.");
    }
  }

  async function openBookingDetail(providerRequestId: string) {
    const requestId = ++detailRequestIdRef.current;
    setSelectedRequestId(providerRequestId);
    setSelectedBooking(null);
    setSelectedTimeline(null);
    setDetailError(null);
    setDetailLoading(true);
    setDrawerOpen(true);

    try {
      const [booking, timeline] = await Promise.all([
        loadProviderBookingAction(providerRequestId),
        loadProviderBookingTimelineAction(providerRequestId).catch(() => null),
      ]);
      if (requestId !== detailRequestIdRef.current) return;
      setSelectedBooking(booking);
      setSelectedTimeline(timeline);
    } catch {
      if (requestId !== detailRequestIdRef.current) return;
      setDetailError(
        "The latest booking details could not be loaded. Please try again.",
      );
    } finally {
      if (requestId === detailRequestIdRef.current) setDetailLoading(false);
    }
  }

  const columns = useMemo<
    readonly DataTableColumn<ProviderCompletedBookingsReportRow>[]
  >(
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
            {formatEventDate(booking.eventDate, booking.eventTime, booking.eventEndTime)}
          </span>
        ),
      },
      {
        id: "guests",
        header: "Guests",
        headerClassName: "text-right",
        cellClassName: "text-right",
        cell: (booking) => (
          <span className="whitespace-nowrap text-sm tabular-nums text-foreground">
            {booking.guestCount.toLocaleString("en-PH")} pax
          </span>
        ),
      },
      {
        id: "net",
        header: "Booking Value",
        headerClassName: "text-right",
        cellClassName: "text-right",
        cell: (booking) => {
          const formatted = formatPeso(booking.providerNetAmount);
          return (
            <span className="whitespace-nowrap font-semibold tabular-nums text-primary-strong">
              {amountsVisible ? formatted : maskSensitiveAmount(formatted)}
            </span>
          );
        },
      },
    ],
    [amountsVisible],
  );

  const hasFilters = payload.filters.datePreset !== "all_time";

  return (
    <div className="grid min-w-0 gap-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            id="completed-bookings-report-heading"
            className="text-xl font-bold text-foreground"
          >
            Completed Bookings Report
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Fulfilled event records and completed booking value (provider share)
            for{" "}
            <span className="font-semibold text-foreground">
              {payload.periodLabel}
            </span>
            .
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2" data-print-hidden>
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={() => setAmountsVisible((current) => !current)}
          />
          <ReportExportMenu
            disabled={loading || Boolean(error) || hasUnappliedFilterChanges}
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
            disabled={loading || Boolean(error) || hasUnappliedFilterChanges}
            onClick={handlePrintValues}
          >
            <Printer aria-hidden="true" className="size-4" />
            Print
          </Button>
        </div>
      </div>

      <ProviderReportDateFilterBar
        value={draftFilters}
        onChange={setDraftFilters}
        onApply={handleApply}
        onReset={handleReset}
        loading={loading}
        hasActiveFilters={hasFilters}
        dateLabel="Event period"
        startDateLabel="From event date"
        endDateLabel="To event date"
        ariaLabel="Completed bookings report filters"
      />

      {hasUnappliedFilterChanges ? (
        <p
          role="status"
          className="rounded-xl border border-warning/30 bg-warning-subtle/50 px-4 py-2.5 text-xs font-medium text-foreground"
        >
          Filter changes have not been applied yet. Apply your filters before exporting or printing.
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

      {actionError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-medium text-destructive"
        >
          {actionError}
        </div>
      ) : null}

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
            onClick={() => void fetchReport(draftFilters)}
          >
            Try again
          </Button>
        </div>
      ) : null}

      <section aria-label="Completed bookings summary">
        <dl className="grid gap-3 sm:grid-cols-2">
          {printableSpec.summary.map((item) => {
            const helper =
              item.label === "Completed Bookings"
                ? "Fulfilled events in selected period"
                : "Provider share of completed events only; excludes upcoming & cancelled bookings";
            return (
              <div
                key={item.label}
                className="rounded-card border border-border bg-card px-4 py-3.5 shadow-card"
              >
                <dt className="text-xs font-semibold text-muted-foreground">
                  {item.label}
                </dt>
                <dd className="mt-1 truncate text-xl font-black tabular-nums text-primary-strong">
                  {item.label === "Completed Bookings" ? (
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

      <section
        className="grid min-w-0 gap-3"
        aria-labelledby="completed-bookings-report-heading"
      >
        <p className="text-sm text-muted-foreground" role="status">
          {loading
            ? "Loading completed bookings..."
            : `${payload.summary.completedCount.toLocaleString("en-PH")} completed ${payload.summary.completedCount === 1 ? "booking" : "bookings"} in ${payload.periodLabel}.`}
        </p>

        <DataTable
          columns={columns}
          rows={loading || error ? [] : visibleRows}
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
              ? "Try widening or resetting the event date filter."
              : "Completed customer events will appear here once fulfilled."
          }
          rowActionsLabel="Record"
          rowActions={(booking) => (
            <Button
              type="button"
              variant="secondary"
              size="compact"
              onClick={() => void openBookingDetail(booking.providerRequestId)}
              aria-label={`View booking for ${booking.customerDisplayName}`}
            >
              <Eye aria-hidden="true" className="size-4" />
              View
            </Button>
          )}
          renderMobileRow={(booking) => (
            <article className="grid gap-3 rounded-card border border-border bg-card p-4 shadow-card">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-foreground">
                    {booking.customerDisplayName}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {formatEventLabel(booking.eventType)} ·{" "}
                    {booking.packageName ?? booking.serviceSummary}
                  </p>
                </div>
                <span className="font-bold tabular-nums text-primary-strong">
                  {amountsVisible
                    ? formatPeso(booking.providerNetAmount)
                    : maskSensitiveAmount(
                        formatPeso(booking.providerNetAmount),
                      )}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                <span>
                  {formatEventDate(booking.eventDate, booking.eventTime, booking.eventEndTime)} ·{" "}
                  {booking.guestCount.toLocaleString("en-PH")} pax
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  onClick={() =>
                    void openBookingDetail(booking.providerRequestId)
                  }
                  aria-label={`View booking for ${booking.customerDisplayName}`}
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
            pageLabel={formatPageLabel(safePageIndex + 1, totalPages)}
            previousCursor={safePageIndex > 0 ? safePageIndex - 1 : null}
            nextCursor={safePageIndex + 1 < totalPages ? safePageIndex + 1 : null}
            loading={loading}
            onPrevious={(prev) => setPageIndex(prev)}
            onNext={(next) => setPageIndex(next)}
          />
        ) : null}
      </section>

      <ProviderBookingDetailDrawer
        booking={selectedBooking}
        timeline={selectedTimeline}
        open={drawerOpen}
        loading={detailLoading}
        error={detailError}
        backLabel="Back to Reports"
        onOpenChange={(open) => {
          setDrawerOpen(open);
          if (!open) {
            detailRequestIdRef.current += 1;
            setDetailLoading(false);
          }
        }}
        onRetry={() => {
          if (selectedRequestId) void openBookingDetail(selectedRequestId);
        }}
      />
    </div>
  );
}
