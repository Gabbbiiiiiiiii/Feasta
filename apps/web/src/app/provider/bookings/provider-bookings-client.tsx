"use client";
import {ProviderBookingStatus} from "@/components/provider/provider-booking-status";

import {formatEventTimeRange} from "@/lib/presentation/event-time";

import {Eye} from "lucide-react";
import {usePathname, useRouter} from "next/navigation";
import {useEffect, useMemo, useRef, useState} from "react";

import {
  CursorPagination,
  DataTable,
  FilterToolbar,
  type DataTableColumn,
} from "@/components/data";
import {formatPageLabel} from "@/lib/pagination";
import {feastaToast} from "@/components/feedback/toast";
import {PageHeading} from "@/components/layout/page-heading";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {
  cancelOverdueProviderBooking,
  completeProviderBooking,
  confirmDirectRemainingBalancePayment,
  markProviderBookingInProgress,
  markProviderPreparationStarted,
} from "@/lib/provider/bookings/provider-booking-client";
import type {
  DirectBalancePaymentMethod,
  ProviderBooking,
  ProviderBookingFilter,
  ProviderBookingFilters,
  ProviderBookingPage,
  ProviderBookingTimeline,
} from "@/lib/provider/bookings/provider-booking-types";
import {
  loadProviderBookingAction,
  loadProviderBookingsAction,
  loadProviderBookingTimelineAction,
} from "./actions";
import {ProviderBookingDetailDrawer} from "./provider-booking-detail-drawer";

type ProviderBookingsClientProps = {
  initialRequestId?: string;
  initialPage: ProviderBookingPage;
  initialFilters: ProviderBookingFilters;
};

type LifecycleAction =
  | "prepare"
  | "start"
  | "complete"
  | "confirm_direct_balance"
  | "cancel_overdue";

const FIRST_PAGE_CURSOR = "__first_provider_booking_page__";

const filterOptions: readonly {
  value: ProviderBookingFilter;
  label: string;
}[] = [
  {value: "upcoming", label: "Active events"},
  {value: "waiting_payment", label: "Waiting for Payment"},
  {value: "past", label: "Past Bookings"},
  {value: "all", label: "All Bookings"},
];

export function ProviderBookingsClient({
  initialRequestId,
  initialPage,
  initialFilters,
}: ProviderBookingsClientProps) {
  const listGeneration = useRef(0);
  const detailGeneration = useRef(0);
  const [searchValue, setSearchValue] = useState(initialFilters.search ?? "");
  const pathname = usePathname();
  const router = useRouter();
  const [page, setPage] = useState(initialPage);
  const [filters, setFilters] = useState(initialFilters);
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(Boolean(initialRequestId));
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(initialRequestId ?? null);
  const [selectedBooking, setSelectedBooking] = useState<ProviderBooking | null>(null);
  const [timeline, setTimeline] = useState<ProviderBookingTimeline | null>(null);
  const [detailLoading, setDetailLoading] = useState(Boolean(initialRequestId));
  const [detailError, setDetailError] = useState<string | null>(null);
  const [lifecycleAction, setLifecycleAction] = useState<LifecycleAction | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [preparationEvidence, setPreparationEvidence] = useState("");
  const [preparationKey, setPreparationKey] = useState<string | null>(null);
  const [directPaymentMethod, setDirectPaymentMethod] =
    useState<DirectBalancePaymentMethod>("cash");
  const [resolutionNote, setResolutionNote] = useState("");
  useEffect(() => {
    if (!initialRequestId) return;
    let active = true;
    const generation = ++detailGeneration.current;
    Promise.all([loadProviderBookingAction(initialRequestId), loadProviderBookingTimelineAction(initialRequestId)])
      .then(([booking, entries]) => {if (active && generation === detailGeneration.current) {setSelectedBooking(booking); setTimeline(entries);}})
      .catch(() => {if (active && generation === detailGeneration.current) setDetailError("The latest booking details could not be loaded. Please try again.");})
      .finally(() => {if (active && generation === detailGeneration.current) setDetailLoading(false);});
    return () => {active = false;};
  }, [initialRequestId]);

  const columns = useMemo<readonly DataTableColumn<ProviderBooking>[]>(() => [
    {
      id: "customer",
      header: "Customer",
      cell: (booking) => (
        <span className="font-semibold text-foreground">{booking.customerDisplayName}</span>
      ),
    },
    {
      id: "event",
      header: "Event",
      cell: (booking) => (
        <div className="min-w-0">
          <p className="font-medium text-foreground">{formatLabel(booking.eventType)}</p>
          <p className="text-xs text-muted-foreground">Online booking</p>
        </div>
      ),
    },
    {
      id: "date",
      header: "Date & Time",
      cellClassName: "whitespace-nowrap align-top",
      cell: (booking) => (
        <div className="min-w-0">
          <p className="font-medium text-foreground">{formatDate(booking.eventDate)}</p>
          <p className="text-muted-foreground">
            {formatEventTimeRange(booking.eventTime, booking.eventEndTime) || "Time not provided"}
          </p>
        </div>
      ),
    },
    {
      id: "payment",
      header: "Payment",
      headerClassName: "min-w-[8.5rem]",
      cellClassName: "min-w-[8.5rem] max-w-[12rem] align-top overflow-hidden",
      cell: (booking) => (
        <div className="relative isolate grid max-w-full gap-1">
          {booking.paymentAttention ? (
            <span className="inline-flex max-w-full rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-warning">
              {booking.paymentAttention}
            </span>
          ) : booking.paymentStatus ? (
            <StatusBadge status={booking.paymentStatus} className="max-w-full" />
          ) : (
            <span className="text-muted-foreground">Not recorded</span>
          )}
          {booking.balanceEnforcement ? (
            <span className="text-xs text-warning">
              {booking.balanceEnforcement.explanation ?? booking.balanceEnforcement.label}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      headerClassName: "min-w-[9rem]",
      cellClassName: "min-w-[9rem] max-w-[14rem] align-top overflow-hidden",
      cell: (booking) => (
        <div className="relative isolate grid max-w-full gap-1">
          <ProviderBookingStatus booking={booking} />
          {booking.activeChangeRequestId ? (
            <span className="inline-flex w-fit max-w-full rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-[11px] font-bold text-warning">
              Change request pending
            </span>
          ) : null}
        </div>
      ),
    },
  ], []);

  const loadPage = async (
    nextFilters: ProviderBookingFilters,
    nextHistory: string[],
    nextPageNumber: number,
  ) => {
    const generation = ++listGeneration.current;
    setFilters(nextFilters);
    setCursorHistory(nextHistory);
    setPageNumber(nextPageNumber);
    setLoading(true);
    setLoadError(null);

    try {
      const result = await loadProviderBookingsAction(nextFilters);
      if (generation !== listGeneration.current) return;
      setPage(result);
      setFilters(nextFilters);
      setCursorHistory(nextHistory);
      setPageNumber(nextPageNumber);
    } catch {
      if (generation !== listGeneration.current) return;
      setLoadError("Bookings could not be loaded. Please try again.");
    } finally {
      if (generation === listGeneration.current) setLoading(false);
    }
  };

  const selectFilter = (status: ProviderBookingFilter) => {
    if (status === filters.status && !filters.dashboard) return;

    const nextFilters = {...filters, search: searchValue.trim(), dashboard: undefined, status, secondary: "all" as const, cursor: null};
    const query = `?status=${encodeURIComponent(status)}${searchValue.trim() ? `&search=${encodeURIComponent(searchValue.trim())}` : ""}`;
    router.replace(`${pathname}${query}`, {scroll: false});
    void loadPage(nextFilters, [], 1);
  };

  const openBooking = async (providerRequestId: string) => {
    const generation = ++detailGeneration.current;
    setPreparationKey(null);
    setPreparationEvidence("");
    setDirectPaymentMethod("cash");
    setResolutionNote("");
    setLifecycleAction(null);
    setSelectedRequestId(providerRequestId);
    setSelectedBooking(null);
    setTimeline(null);
    setDetailError(null);
    setDetailLoading(true);
    setDrawerOpen(true);

    try {
      const [bookingResult, timelineResult] = await Promise.all([
        loadProviderBookingAction(providerRequestId),
        loadProviderBookingTimelineAction(providerRequestId),
      ]);
      if (generation !== detailGeneration.current) return;
      setSelectedBooking(bookingResult);
      setTimeline(timelineResult);
    } catch {
      if (generation !== detailGeneration.current) return;
      setDetailError("The latest booking details could not be loaded. Please try again.");
    } finally {
      if (generation === detailGeneration.current) setDetailLoading(false);
    }
  };

  const refreshSelectedBooking = async () => {
    if (!selectedRequestId) return;
    const generation = detailGeneration.current;
    const [bookingResult, timelineResult] = await Promise.all([
      loadProviderBookingAction(selectedRequestId),
      loadProviderBookingTimelineAction(selectedRequestId),
    ]);
    if (generation !== detailGeneration.current) return;
    setSelectedBooking(bookingResult);
    setTimeline(timelineResult);
  };

  const runLifecycleAction = async () => {
    if (!selectedRequestId || !lifecycleAction) return;

    setActionPending(true);

    try {
      if (lifecycleAction === "prepare") {
        const idempotencyKey = preparationKey ??
          `provider-preparation:${selectedRequestId}:${crypto.randomUUID()}`.slice(0, 200);
        setPreparationKey(idempotencyKey);
        await markProviderPreparationStarted({
          providerRequestId: selectedRequestId,
          evidence: preparationEvidence,
          idempotencyKey,
        });
      } else if (lifecycleAction === "start") {
        await markProviderBookingInProgress(selectedRequestId);
      } else if (lifecycleAction === "confirm_direct_balance") {
        await confirmDirectRemainingBalancePayment({
          providerRequestId: selectedRequestId,
          paymentMethod: directPaymentMethod,
          note: resolutionNote,
        });
      } else if (lifecycleAction === "cancel_overdue") {
        await cancelOverdueProviderBooking({
          providerRequestId: selectedRequestId,
          note: resolutionNote,
        });
      } else {
        await completeProviderBooking(selectedRequestId);
      }

      const successMessage = lifecycleAction === "prepare"
        ? "Preparation has been recorded."
        : lifecycleAction === "start"
          ? "The event is now in progress."
          : lifecycleAction === "confirm_direct_balance"
            ? "Remaining balance marked as received directly."
            : lifecycleAction === "cancel_overdue"
              ? "Booking cancelled due to unpaid remaining balance."
              : "The booking has been marked completed.";
      setLifecycleAction(null);
      setPreparationEvidence("");
      setPreparationKey(null);
      setDirectPaymentMethod("cash");
      setResolutionNote("");
      await Promise.all([
        loadPage(filters, cursorHistory, pageNumber),
        refreshSelectedBooking(),
      ]);
      router.refresh();
      feastaToast.success(successMessage);
    } catch (error) {
      feastaToast.error(
        error instanceof Error
          ? error.message
          : "The booking could not be updated. Please try again.",
      );
    } finally {
      setActionPending(false);
    }
  };

  const emptyCopy = getEmptyCopy(filters.status);
  const previousCursor = cursorHistory.at(-1) ?? null;

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading title="My Bookings" description="View your active events, payments, and past bookings." />
      <FilterToolbar searchValue={searchValue} onSearchChange={setSearchValue}
        onSearchInvalidate={() => {listGeneration.current += 1; setLoading(false);}}
        onSearchSubmit={search => void loadPage({...filters, search, cursor: null}, [], 1)}
        onClearSearch={() => {setSearchValue(""); void loadPage({...filters, search: "", cursor: null}, [], 1);}}
        onClearFilters={() => {
          setSearchValue("");
          const nextFilters = {
            ...filters,
            search: "",
            status: "all" as const,
            secondary: "all" as const,
            dashboard: undefined,
            cursor: null,
          };
          router.replace(pathname, {scroll: false});
          void loadPage(nextFilters, [], 1);
        }}
        searchLabel="Search bookings" searchPlaceholder="Customer, booking reference, event, package or service"
        searchHint="Search checks up to 150 booking records at a time. Use Next to continue through your history."
        activeFilters={[
          ...(filters.search ? [filters.search] : []),
          ...(filters.status !== "all" ? [filterOptions.find((option) => option.value === filters.status)?.label ?? filters.status] : []),
          ...(filters.secondary && filters.secondary !== "all" ? [filters.secondary] : []),
        ]}
        loading={loading}
        filterControls={filters.status === "past" || filters.status === "all" ? <label className="grid gap-1 text-sm">Booking filter
          <select aria-label="Booking filter" value={filters.secondary ?? "all"} onChange={event => void loadPage({...filters, secondary: event.target.value as ProviderBookingFilters["secondary"], cursor: null}, [], 1)} className="rounded-lg border border-input bg-card p-2">
            <option value="all">All statuses</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="refunded">Refunded</option>
          </select></label> : undefined}
      />
      <section className="rounded-card border border-border bg-card p-3 shadow-card" aria-labelledby="provider-booking-filter-heading">
        <h2 id="provider-booking-filter-heading" className="sr-only">Filter bookings</h2>
        <div className="flex max-w-full gap-2 overflow-x-auto pb-1" role="group" aria-label="Booking status filters">
          {filterOptions.map((option) => (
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

      {filters.secondary === "disputed" ? <p role="status" className="text-sm text-muted-foreground">Dispute tracking is not available in the current booking records. Choose All statuses to review unresolved bookings and their updates.</p> : null}
      {filters.status === "upcoming" ? <p className="text-sm text-muted-foreground">Events are ordered by date, then scheduled time within this page. Ended events remain available here as Awaiting completion until completed.</p> : null}
      <DataTable
        columns={columns}
        rows={page.bookings}
        getRowId={(booking) => booking.providerRequestId}
        caption="Provider booking results"
        loading={loading || searchValue.trim() !== (filters.search ?? "").trim()}
        error={loadError ?? undefined}
        onRetry={() => void loadPage(filters, cursorHistory, pageNumber)}
        emptyTitle={emptyCopy.title}
        emptyDescription={emptyCopy.description}
        rowActionsLabel="Action"
        rowActions={(booking) => (
          <Button
            variant="ghost"
            size="compact"
            className="rounded-full font-semibold"
            aria-label={`View booking for ${booking.customerDisplayName}`}
            onClick={() => void openBooking(booking.providerRequestId)}
          >
            <Eye aria-hidden="true" className="size-4" />
            View
          </Button>
        )}
        renderMobileRow={(booking) => (
          <BookingMobileCard booking={booking} onView={() => void openBooking(booking.providerRequestId)} />
        )}
      />

      {page.hasMore && !loading ? <p role="status" className="text-sm text-muted-foreground">More booking records remain. Use Next to continue; this page may contain fewer matches.</p> : null}
      <CursorPagination
        previousCursor={previousCursor}
        nextCursor={page.nextCursor}
        loading={loading || Boolean(loadError) || searchValue.trim() !== (filters.search ?? "").trim()}
        pageLabel={formatPageLabel(pageNumber, page.totalPages, {hasMore: page.hasMore})}
        onPrevious={(cursor) => {
          const nextHistory = cursorHistory.slice(0, -1);
          const nextCursor = cursor === FIRST_PAGE_CURSOR ? null : cursor;
          void loadPage({...filters, cursor: nextCursor}, nextHistory, Math.max(1, pageNumber - 1));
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

      <ProviderBookingDetailDrawer
        booking={selectedBooking}
        timeline={timeline}
        open={drawerOpen}
        loading={detailLoading}
        error={detailError}
        actionPending={actionPending}
        onOpenChange={(open) => {
          if (!actionPending) {
            setDrawerOpen(open);
            if (!open) {
              detailGeneration.current += 1;
              setSelectedRequestId(null);
              setSelectedBooking(null);
              setTimeline(null);
              setDetailError(null);
            }
          }
        }}
        onRetry={() => selectedRequestId && void openBooking(selectedRequestId)}
        onStart={() => setLifecycleAction("start")}
        onComplete={() => setLifecycleAction("complete")}
        onPreparationStarted={() => setLifecycleAction("prepare")}
        onConfirmDirectBalance={() => {
          setDirectPaymentMethod("cash");
          setResolutionNote("");
          setLifecycleAction("confirm_direct_balance");
        }}
        onCancelOverdue={() => {
          setResolutionNote("");
          setLifecycleAction("cancel_overdue");
        }}
        onBookingChangeResolved={async () => {
          await Promise.all([
            loadPage(filters, cursorHistory, pageNumber),
            refreshSelectedBooking(),
          ]);
        }}
      />

      <ConfirmationDialog
        open={lifecycleAction !== null}
        onOpenChange={(open) => {
          if (!open && !actionPending) {
            setLifecycleAction(null);
            setPreparationEvidence("");
            setPreparationKey(null);
            setDirectPaymentMethod("cash");
            setResolutionNote("");
          }
        }}
        destructive={lifecycleAction === "cancel_overdue"}
        title={
          lifecycleAction === "prepare"
            ? "Record preparation started?"
            : lifecycleAction === "start"
              ? "Start this event?"
              : lifecycleAction === "confirm_direct_balance"
                ? "Confirm direct remaining balance?"
                : lifecycleAction === "cancel_overdue"
                  ? "Cancel booking for unpaid balance?"
                  : "Mark this event as completed?"
        }
        description={
          lifecycleAction === "prepare"
            ? "Record that you have started preparing for this event? This information may be considered if the customer later requests a cancellation or refund. It does not automatically approve or determine a refund."
            : lifecycleAction === "start"
              ? "This booking will be marked as in progress and the customer will be notified."
              : lifecycleAction === "confirm_direct_balance"
                ? `Only confirm this if you already received the remaining balance${selectedBooking?.remainingBalance != null ? ` (${new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"}).format(selectedBooking.remainingBalance)})` : ""} directly from the customer outside FEASTA. Online checkout for the balance will close and this booking will be marked fully settled.`
                : lifecycleAction === "cancel_overdue"
                  ? "This cancels the booking because the overdue remaining balance was not paid. No refund will be issued — the down payment already settled to you remains yours, your event date will be freed, and the customer will be notified. This cannot be undone."
                  : "This confirms that your service for this booking has been completed."
        }
        confirmLabel={
          lifecycleAction === "prepare"
            ? "Record preparation"
            : lifecycleAction === "start"
              ? "Start Event"
              : lifecycleAction === "confirm_direct_balance"
                ? "Confirm balance received"
                : lifecycleAction === "cancel_overdue"
                  ? "Cancel booking"
                  : "Mark Completed"
        }
        loadingLabel={
          lifecycleAction === "prepare"
            ? "Recording preparation"
            : lifecycleAction === "start"
              ? "Starting event"
              : lifecycleAction === "confirm_direct_balance"
                ? "Recording payment"
                : lifecycleAction === "cancel_overdue"
                  ? "Cancelling booking"
                  : "Completing booking"
        }
        loading={actionPending}
        confirmDisabled={
          lifecycleAction === "prepare" &&
          preparationEvidence.trim().length > 0 &&
          preparationEvidence.trim().length < 3
        }
        onConfirm={runLifecycleAction}
      >
        {lifecycleAction === "prepare" ? (
          <label className="grid gap-2" htmlFor="provider-preparation-evidence">
            <span className="text-sm font-bold">Preparation note (optional)</span>
            <textarea
              id="provider-preparation-evidence"
              rows={4}
              maxLength={500}
              disabled={actionPending}
              value={preparationEvidence}
              placeholder="For example: ingredient purchasing began."
              className="w-full resize-y rounded-lg border border-input bg-card px-4 py-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onChange={(event) => setPreparationEvidence(event.currentTarget.value)}
            />
            <span className="text-sm text-muted-foreground">Facts only. This does not set or approve a refund.</span>
          </label>
        ) : lifecycleAction === "confirm_direct_balance" ? (
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <label className="text-sm font-bold" htmlFor="provider-direct-payment-method">
                How was the remaining balance received?
              </label>
              <select
                id="provider-direct-payment-method"
                disabled={actionPending}
                value={directPaymentMethod}
                onChange={(event) =>
                  setDirectPaymentMethod(event.target.value as DirectBalancePaymentMethod)
                }
                className="min-h-11 rounded-lg border border-input bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="cash">Cash</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="e_wallet">E-wallet (GCash / Maya)</option>
                <option value="other">Other direct payment</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <label className="text-sm font-bold" htmlFor="provider-direct-payment-note">
                Note or reference (optional)
              </label>
              <textarea
                id="provider-direct-payment-note"
                aria-describedby="provider-direct-payment-note-hint"
                rows={3}
                maxLength={500}
                disabled={actionPending}
                value={resolutionNote}
                placeholder="For example: Paid in cash upon setup arrival."
                className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onChange={(event) => setResolutionNote(event.target.value)}
              />
              <p id="provider-direct-payment-note-hint" className="text-xs text-muted-foreground">
                Recorded as an off-platform direct payment. No PayMongo transaction is created.
              </p>
            </div>
          </div>
        ) : lifecycleAction === "cancel_overdue" ? (
          <div className="grid gap-1.5">
            <label className="text-sm font-bold" htmlFor="provider-cancel-overdue-note">
              Cancellation note (optional)
            </label>
            <textarea
              id="provider-cancel-overdue-note"
              rows={3}
              maxLength={500}
              disabled={actionPending}
              value={resolutionNote}
              placeholder="For example: Customer did not respond to remaining-balance reminders."
              className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onChange={(event) => setResolutionNote(event.target.value)}
            />
          </div>
        ) : null}
      </ConfirmationDialog>
    </div>
  );
}

function BookingMobileCard({
  booking,
  onView,
}: {
  booking: ProviderBooking;
  onView: () => void;
}) {
  return (
    <article className="grid gap-4 rounded-card border border-border bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-bold">{booking.customerDisplayName}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{formatLabel(booking.eventType)} · Online Booking</p>
        </div>
        <div className="grid justify-items-end gap-1">
          <ProviderBookingStatus booking={booking} />
          {booking.activeChangeRequestId ? (
            <span className="inline-flex rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-warning">
              Change request pending
            </span>
          ) : null}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">Date & time</dt>
          <dd className="mt-1 font-medium">{formatDate(booking.eventDate)} · {formatEventTimeRange(booking.eventTime, booking.eventEndTime) || "TBA"}</dd>
        </div>
        <div><dt className="text-muted-foreground">Payment</dt><dd className="mt-1 font-medium">{booking.paymentAttention ?? (booking.paymentStatus ? formatLabel(booking.paymentStatus) : "Not recorded")}</dd></div>
      </dl>
      <Button
        variant="secondary"
        size="compact"
        className="rounded-full font-semibold"
        onClick={onView}
        aria-label={`View booking for ${booking.customerDisplayName}`}
      >
        <Eye aria-hidden="true" className="size-4" />
        View
      </Button>
    </article>
  );
}

function getEmptyCopy(status: ProviderBookingFilter): {title: string; description: string} {
  if (status === "all") {
    return {
      title: "No bookings on this page",
      description: "No matches in the records checked. If Next is available, continue to check more bookings.",
    };
  }

  const label = filterOptions.find((option) => option.value === status)?.label.toLowerCase() ?? "matching";
  return {
    title: status === "upcoming" ? "No active events on this page" : `No ${label} bookings on this page`,
    description: "No matches in the records checked. If Next is available, continue to check more bookings.",
  };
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
