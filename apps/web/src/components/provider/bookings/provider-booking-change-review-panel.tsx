"use client";

import {
  BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH,
  BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH,
  BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH,
  type BookingChangeEditableField,
  type BookingChangeStatusResponse,
  type ProviderChangeAvailabilityInspection,
} from "@feasta/shared-types";
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useCallback, useEffect, useId, useState} from "react";

import {feastaToast} from "@/components/feedback/toast";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {Button} from "@/components/ui/button";
import {formatPhilippineDate} from "@/lib/dates/philippine-date";
import {openProviderRequestChat} from "@/lib/messaging/messaging-client";
import {formatManilaTime} from "@/lib/presentation/event-time";
import {updateProviderAvailability} from "@/lib/provider/availability/provider-availability-client";
import {
  acceptProviderRequestChangeRequest,
  declineProviderRequestChangeRequest,
  getProviderBookingChangeStatus,
  inspectProviderChangeRequestAvailability,
  setProviderDateCapacityOverride,
} from "@/lib/provider/bookings/provider-booking-change-client";

type ProviderBookingChangeReviewPanelProps = {
  providerRequestId: string;
  bookingStatus: string;
  activeChangeRequestId?: string | null;
  latestChangeRequestStatus?: string | null;
  onChangeResolved: () => void | Promise<void>;
};

const QUICK_DECLINE_REASONS = [
  "Fully booked on the requested date.",
  "Unavailable for events on the requested date.",
  "Cannot accommodate the requested schedule or venue change.",
] as const;

function fieldLabel(
  field: BookingChangeEditableField,
  serviceTier: string | null | undefined,
): string {
  const isDropOff = serviceTier === "drop_off";
  switch (field) {
    case "eventDate":
      return "Event date";
    case "eventTime":
      return isDropOff ? "Estimated drop-off start" : "Event start time";
    case "eventEndTime":
      return isDropOff ? "Estimated drop-off end" : "Event end time";
    case "eventLocation":
      return "City / municipality";
    case "eventAddress":
      return "Venue address";
    case "specialRequest":
      return "Event notes";
  }
}

export function ProviderBookingChangeReviewPanel({
  providerRequestId,
  bookingStatus,
  activeChangeRequestId,
  latestChangeRequestStatus,
  onChangeResolved,
}: ProviderBookingChangeReviewPanelProps) {
  const router = useRouter();
  const [statusData, setStatusData] = useState<BookingChangeStatusResponse | null>(null);
  const [inspection, setInspection] = useState<ProviderChangeAvailabilityInspection | null>(null);
  const [loading, setLoading] = useState(false);
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inspectionError, setInspectionError] = useState<string | null>(null);

  const [leadTimeAck, setLeadTimeAck] = useState(false);
  const [targetCapacity, setTargetCapacity] = useState<number>(2);
  const [adjustingCapacity, setAdjustingCapacity] = useState(false);
  const [unblockingDate, setUnblockingDate] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);

  const [decisionModal, setDecisionModal] = useState<"accept" | "decline" | null>(null);
  const [providerNote, setProviderNote] = useState("");
  const [declineReason, setDeclineReason] = useState("");
  const [decisionAttemptKey, setDecisionAttemptKey] = useState<string | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const declineReasonId = useId();
  const providerNoteId = useId();
  const capacityInputId = useId();

  const shouldLoad =
    bookingStatus === "confirmed" ||
    Boolean(activeChangeRequestId) ||
    Boolean(latestChangeRequestStatus);

  const [reloadCount, setReloadCount] = useState(0);

  const runAvailabilityCheck = useCallback(
    async (changeRequestId: string) => {
      setCheckingAvailability(true);
      setInspectionError(null);
      try {
        const result = await inspectProviderChangeRequestAvailability({
          providerRequestId,
          changeRequestId,
        });
        setInspection(result);
        setTargetCapacity(
          Math.min(100, Math.max(result.occupancy.occupiedSlots + 1, result.occupancy.dailyCapacity + 1)),
        );
      } catch (error) {
        setInspectionError(
          error instanceof Error
            ? error.message
            : "Could not verify calendar availability. Try again.",
        );
      } finally {
        setCheckingAvailability(false);
      }
    },
    [providerRequestId],
  );

  const triggerReload = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setReloadCount((count) => count + 1);
  }, []);

  useEffect(() => {
    if (!shouldLoad) return;
    let active = true;
    void getProviderBookingChangeStatus(providerRequestId)
      .then(async (data) => {
        if (!active) return;
        setStatusData(data);
        setLoadError(null);
        setLoading(false);
        if (data.activeRequest) {
          setCheckingAvailability(true);
          setInspectionError(null);
          try {
            const result = await inspectProviderChangeRequestAvailability({
              providerRequestId,
              changeRequestId: data.activeRequest.id,
            });
            if (!active) return;
            setInspection(result);
            setTargetCapacity(
              Math.min(
                100,
                Math.max(result.occupancy.occupiedSlots + 1, result.occupancy.dailyCapacity + 1),
              ),
            );
          } catch (error) {
            if (!active) return;
            setInspectionError(
              error instanceof Error
                ? error.message
                : "Could not verify calendar availability. Try again.",
            );
          } finally {
            if (active) setCheckingAvailability(false);
          }
        } else {
          setInspection(null);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not load booking change requests.",
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [providerRequestId, shouldLoad, reloadCount]);

  if (!shouldLoad) return null;

  if (loading && !statusData) {
    return (
      <section
        aria-label="Booking change request"
        className="flex items-center gap-2.5 rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground shadow-card"
      >
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-primary" />
        <span>Checking for customer reschedule or detail change requests…</span>
      </section>
    );
  }

  if (loadError) {
    return (
      <section
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive-subtle p-4 text-sm"
      >
        <p className="font-medium text-destructive">{loadError}</p>
        <Button variant="secondary" size="compact" onClick={triggerReload}>
          Try again
        </Button>
      </section>
    );
  }

  const active = statusData?.activeRequest ?? null;
  const latest = statusData?.latestRequest ?? null;
  const history = statusData?.history ?? [];

  if (!active) {
    if (!latest && history.length === 0) return null;
    if (history.length === 0 && latest?.status === "withdrawn") return null;
    return (
      <section
        aria-label="Recent booking change history"
        className="grid gap-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-foreground">
            <CalendarClock aria-hidden="true" className="size-4 text-primary" />
            <span>
              {latest?.status === "approved"
                ? "Booking schedule updated"
                : latest?.status === "declined"
                  ? "Last booking change request declined"
                  : latest?.status === "withdrawn"
                    ? "Last booking change request withdrawn"
                    : "Booking change history"}
            </span>
          </div>
          <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
            {statusData?.approvedChangeCount ?? 0} of {statusData?.maxApprovedChanges ?? 2} changes used
          </span>
        </div>
        {latest?.status === "approved" ? (
          <p className="text-xs leading-5 text-muted-foreground">
            Moved from {formatDateKey(latest.previousDetails.eventDate)} to{" "}
            <strong className="text-foreground">
              {formatDateKey(latest.requestedDetails.eventDate)}
            </strong>
            .
          </p>
        ) : latest?.declineReason ? (
          <p className="text-xs leading-5 text-muted-foreground">
            Decline reason shared with customer: &ldquo;{latest.declineReason}&rdquo;
          </p>
        ) : null}
        <ProviderBookingChangeHistoryList
          history={history}
          providerName={statusData?.providerName ?? "Provider"}
          serviceTier={statusData?.serviceTier}
        />
      </section>
    );
  }

  const handleUnblockDate = async () => {
    if (!inspection || unblockingDate) return;
    setUnblockingDate(true);
    try {
      await updateProviderAvailability({
        date: inspection.requestedDateKey,
        action: "mark_available",
      });
      feastaToast.success(
        `Unblocked ${formatDateKey(inspection.requestedDateKey)}. Re-checking availability…`,
      );
      await runAvailabilityCheck(active.id);
    } catch (error) {
      feastaToast.error(
        error instanceof Error ? error.message : "Could not unblock that date.",
      );
    } finally {
      setUnblockingDate(false);
    }
  };

  const handleCapacityOverride = async () => {
    if (!inspection || adjustingCapacity) return;
    if (!Number.isInteger(targetCapacity) || targetCapacity < 1 || targetCapacity > 100) {
      feastaToast.error("Enter a valid daily capacity between 1 and 100.");
      return;
    }
    setAdjustingCapacity(true);
    try {
      await setProviderDateCapacityOverride({
        date: inspection.requestedDateKey,
        maxEvents: targetCapacity,
      });
      feastaToast.success(
        `Capacity for ${formatDateKey(inspection.requestedDateKey)} updated to ${targetCapacity} event(s).`,
      );
      await runAvailabilityCheck(active.id);
    } catch (error) {
      feastaToast.error(
        error instanceof Error ? error.message : "Could not update capacity for this date.",
      );
    } finally {
      setAdjustingCapacity(false);
    }
  };

  const handleMessageCustomer = async () => {
    if (openingChat) return;
    setOpeningChat(true);
    try {
      const room = await openProviderRequestChat(providerRequestId, {
        sessionExpiredMessage: "Your provider session has expired. Sign in again.",
      });
      router.push(`/provider/messages?room=${encodeURIComponent(room.chatRoomId)}`);
    } catch (error) {
      feastaToast.error(
        error instanceof Error ? error.message : "Could not open conversation with the customer.",
      );
    } finally {
      setOpeningChat(false);
    }
  };

  const openDecision = (mode: "accept" | "decline") => {
    setDecisionAttemptKey(
      `provider-change-${mode}:${active.id}:${crypto.randomUUID()}`.slice(0, 200),
    );
    setDecisionModal(mode);
  };

  const handleConfirmDecision = async () => {
    if (!decisionModal || submittingDecision) return;
    const idempotencyKey =
      decisionAttemptKey ??
      `provider-change-${decisionModal}:${active.id}:${crypto.randomUUID()}`.slice(0, 200);
    setDecisionAttemptKey(idempotencyKey);
    setSubmittingDecision(true);

    try {
      if (decisionModal === "accept") {
        await acceptProviderRequestChangeRequest({
          providerRequestId,
          changeRequestId: active.id,
          idempotencyKey,
          acknowledgeLeadTimeWarning: leadTimeAck,
          providerNote: providerNote.trim() || undefined,
        });
        feastaToast.success("Booking change approved. The customer has been notified.");
      } else {
        await declineProviderRequestChangeRequest({
          providerRequestId,
          changeRequestId: active.id,
          declineReason: declineReason.trim(),
          idempotencyKey,
        });
        feastaToast.success(
          "Change request declined. The customer's original confirmed booking remains active.",
        );
      }

      setDecisionModal(null);
      setProviderNote("");
      setDeclineReason("");
      setDecisionAttemptKey(null);
      triggerReload();
      await Promise.resolve(onChangeResolved());
      router.refresh();
    } catch (error) {
      feastaToast.error(
        error instanceof Error
          ? error.message
          : "Could not complete this decision. Please refresh and try again.",
      );
      if (decisionModal === "accept") {
        await runAvailabilityCheck(active.id);
      }
    } finally {
      setSubmittingDecision(false);
    }
  };

  const canClickAccept =
    Boolean(inspection?.canAcceptNow) &&
    !checkingAvailability &&
    (!inspection?.requiresLeadTimeAck || leadTimeAck);

  const hasCapacityIssue = Boolean(
    inspection?.issues.some((issue) => issue.fixType === "increase_capacity"),
  );
  const hasBlockedDateIssue = Boolean(
    inspection?.issues.some((issue) => issue.fixType === "unblock_date"),
  );
  const hasOperatingDayIssue = Boolean(
    inspection?.issues.some((issue) => issue.fixType === "update_operating_days"),
  );

  const declineReasonTrimmed = declineReason.trim();
  const declineDisabled =
    declineReasonTrimmed.length < BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH ||
    declineReasonTrimmed.length > BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH;

  return (
    <section
      aria-labelledby="provider-pending-change-heading"
      className="grid gap-4 rounded-2xl border-2 border-warning/40 bg-warning-subtle/35 p-5 shadow-card"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning">
            <CalendarClock aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-warning">
              Action required · Change request pending
            </p>
            <h3
              id="provider-pending-change-heading"
              className="mt-0.5 text-base font-black tracking-tight text-foreground"
            >
              Customer requested a booking change
            </h3>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Review the requested schedule changes and automatic calendar availability check below.
              The original booking remains confirmed until you accept.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="compact"
          disabled={checkingAvailability}
          onClick={() => void runAvailabilityCheck(active.id)}
        >
          <RefreshCw
            aria-hidden="true"
            className={`size-3.5 ${checkingAvailability ? "animate-spin" : ""}`}
          />
          Re-check calendar
        </Button>
      </header>

      <div className="grid gap-3 rounded-xl border border-border bg-card p-4">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          Requested changes
        </p>
        <div className="grid gap-2.5">
          {active.changedFields.map((field) => {
            const oldVal = formatDetailFieldValue(field, active.previousDetails);
            const newVal = formatDetailFieldValue(field, active.requestedDetails);
            return (
              <div
                key={field}
                className="grid gap-1 rounded-lg border border-border/80 bg-muted/25 p-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-3"
              >
                <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {fieldLabel(field, statusData?.serviceTier)}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="line-through decoration-muted-foreground/70 text-muted-foreground">
                    {oldVal}
                  </span>
                  <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                  <span className="font-bold text-primary-strong">{newVal}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-lg border border-border/70 bg-secondary/45 p-3 text-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            Customer&apos;s reason
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-foreground">{active.reason}</p>
        </div>
      </div>

      <div
        aria-live="polite"
        className={`grid gap-3 rounded-xl border p-4 ${
          checkingAvailability
            ? "border-border bg-card"
            : inspectionError
              ? "border-destructive/30 bg-destructive-subtle"
              : inspection?.canAcceptNow
                ? "border-success/30 bg-success-subtle"
                : "border-destructive/30 bg-card"
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            {checkingAvailability ? (
              <LoaderCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0 animate-spin text-primary" />
            ) : inspection?.canAcceptNow ? (
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
            ) : (
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
            )}
            <div>
              <p className="text-sm font-bold text-foreground">
                {checkingAvailability
                  ? "Checking your calendar availability and daily capacity…"
                  : inspectionError
                    ? "Calendar check failed"
                    : inspection?.canAcceptNow
                      ? `Available on ${formatDateKey(inspection.requestedDateKey)}`
                      : `Unavailable on ${formatDateKey(inspection?.requestedDateKey ?? active.requestedDetails.eventDate)}`}
              </p>
              {inspection && !checkingAvailability ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Occupied slots on {formatDateKey(inspection.requestedDateKey)}:{" "}
                  <strong className="text-foreground">
                    {inspection.occupancy.occupiedSlots} of {inspection.occupancy.dailyCapacity}
                  </strong>{" "}
                  ({inspection.occupancy.onlineEventCount} online, {inspection.occupancy.walkInCount}{" "}
                  walk-in, {inspection.occupancy.specialOfferHoldCount} hold)
                  {inspection.occupancy.dateCapacityOverride != null
                    ? ` · Date-specific limit active (default: ${inspection.occupancy.defaultDailyCapacity})`
                    : ""}
                </p>
              ) : null}
            </div>
          </div>

          {inspection ? (
            <Button asChild variant="ghost" size="compact">
              <Link href={`/provider/calendar?date=${encodeURIComponent(inspection.requestedDateKey)}`}>
                <CalendarDays aria-hidden="true" className="size-3.5" />
                View calendar
              </Link>
            </Button>
          ) : null}
        </div>

        {inspectionError ? (
          <p className="text-sm text-destructive">{inspectionError}</p>
        ) : null}

        {inspection && inspection.issues.length > 0 ? (
          <ul className="grid gap-2 text-sm">
            {inspection.issues.map((issue, idx) => (
              <li
                key={`${issue.code}-${idx}`}
                className={`rounded-lg border px-3 py-2 text-xs leading-5 ${
                  issue.blocksAcceptance
                    ? "border-destructive/25 bg-destructive-subtle/70 text-foreground"
                    : "border-warning/35 bg-warning-subtle/70 text-foreground"
                }`}
              >
                <span className="font-bold">
                  {issue.blocksAcceptance ? "Blocker: " : "Notice: "}
                </span>
                {issue.message}
              </li>
            ))}
          </ul>
        ) : null}

        {inspection && (hasBlockedDateIssue || hasCapacityIssue || hasOperatingDayIssue) ? (
          <div className="grid gap-3 rounded-xl border border-border bg-muted/25 p-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <SlidersHorizontal aria-hidden="true" className="size-3.5 text-primary" />
              <span>Make this date available without leaving</span>
            </div>

            {hasBlockedDateIssue ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
                <p className="text-xs text-foreground">
                  <strong>{formatDateKey(inspection.requestedDateKey)}</strong> is currently marked unavailable on your calendar.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  loading={unblockingDate}
                  loadingLabel="Unblocking…"
                  onClick={() => void handleUnblockDate()}
                >
                  Unblock {formatDateKey(inspection.requestedDateKey)}
                </Button>
              </div>
            ) : null}

            {hasCapacityIssue ? (
              <div className="grid gap-2.5 rounded-lg border border-border bg-card p-3">
                <div>
                  <p className="text-xs font-bold text-foreground">
                    Increase capacity for {formatDateKey(inspection.requestedDateKey)} only
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Sets a one-day limit for this date so you can accommodate this customer without changing your global daily capacity ({inspection.occupancy.defaultDailyCapacity}/day).
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2.5">
                  <label className="grid gap-1 text-xs font-semibold text-foreground" htmlFor={capacityInputId}>
                    <span>Events allowed on {formatDateKey(inspection.requestedDateKey)}</span>
                    <input
                      id={capacityInputId}
                      type="number"
                      min={Math.max(1, inspection.occupancy.occupiedSlots + 1)}
                      max={100}
                      value={targetCapacity}
                      disabled={adjustingCapacity}
                      onChange={(event) => setTargetCapacity(Number(event.currentTarget.value))}
                      className="h-10 w-28 rounded-lg border border-input bg-card px-3 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    loading={adjustingCapacity}
                    loadingLabel="Saving capacity…"
                    onClick={() => void handleCapacityOverride()}
                  >
                    Save capacity for this date
                  </Button>
                </div>
              </div>
            ) : null}

            {hasOperatingDayIssue ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
                <p className="text-xs text-foreground">
                  The requested day of week is outside your operating days.
                </p>
                <Button asChild variant="secondary" size="compact">
                  <Link href="/provider/availability">Edit operating days</Link>
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {inspection?.requiresLeadTimeAck && inspection.canAcceptNow ? (
          <label className="flex items-start gap-2.5 rounded-lg border border-warning/35 bg-card p-3 text-xs leading-5 text-foreground">
            <input
              type="checkbox"
              checked={leadTimeAck}
              onChange={(event) => setLeadTimeAck(event.currentTarget.checked)}
              className="mt-0.5 size-4 rounded border-input accent-primary"
            />
            <span>
              I confirm I can prepare and fulfill this rescheduled booking within my standard{" "}
              {inspection.providerSettings.bookingLeadTimeDays}-day lead time.
            </span>
          </label>
        ) : null}

        {inspection?.canAcceptNow && inspection.deadlineImpact.newEventStartAt ? (
          <div className="rounded-lg border border-border/70 bg-card/85 p-3 text-xs text-muted-foreground">
            <p className="font-bold text-foreground">Automatic schedule &amp; deadline update</p>
            <p className="mt-1">
              Accepting moves this reservation to{" "}
              <strong className="text-foreground">
                {formatDateKey(inspection.requestedDateKey)}
              </strong>{" "}
              and frees the original date automatically.
              {inspection.deadlineImpact.newRemainingBalanceDueAt
                ? ` Remaining balance due date updates to ${formatDateTime(inspection.deadlineImpact.newRemainingBalanceDueAt)}.`
                : ""}
              {inspection.deadlineImpact.newCancellationCutoffAt
                ? ` Cancellation cutoff updates to ${formatDateTime(inspection.deadlineImpact.newCancellationCutoffAt)}.`
                : ""}
            </p>
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          variant="primary"
          disabled={!canClickAccept || submittingDecision}
          onClick={() => openDecision("accept")}
        >
          <CalendarCheck2 aria-hidden="true" className="size-4" />
          Accept change
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={submittingDecision}
          onClick={() => openDecision("decline")}
        >
          <XCircle aria-hidden="true" className="size-4" />
          Decline request
        </Button>
        <Button
          type="button"
          variant="secondary"
          loading={openingChat}
          loadingLabel="Opening chat…"
          disabled={submittingDecision}
          onClick={() => void handleMessageCustomer()}
        >
          <MessageSquareText aria-hidden="true" className="size-4" />
          Message customer
        </Button>
      </div>

      <ConfirmationDialog
        open={decisionModal !== null}
        onOpenChange={(open) => {
          if (!open && !submittingDecision) {
            setDecisionModal(null);
          }
        }}
        destructive={decisionModal === "decline"}
        title={
          decisionModal === "accept"
            ? "Approve this booking change?"
            : "Decline this booking change request?"
        }
        description={
          decisionModal === "accept"
            ? `Your calendar will immediately reserve ${formatDateKey(active.requestedDetails.eventDate)} and release ${formatDateKey(active.previousDetails.eventDate)}. The customer will be notified right away.`
            : `The customer will be notified with your reason and guided to pick another date or message you. Their original confirmed booking on ${formatDateKey(active.previousDetails.eventDate)} remains active.`
        }
        confirmLabel={decisionModal === "accept" ? "Confirm & update booking" : "Decline request"}
        loadingLabel={decisionModal === "accept" ? "Updating booking…" : "Declining request…"}
        loading={submittingDecision}
        confirmDisabled={decisionModal === "decline" && declineDisabled}
        onConfirm={handleConfirmDecision}
      >
        {decisionModal === "accept" ? (
          <div className="grid gap-1.5">
            <label className="text-sm font-bold text-foreground" htmlFor={providerNoteId}>
              Optional note for customer
            </label>
            <textarea
              id={providerNoteId}
              rows={3}
              maxLength={BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH}
              value={providerNote}
              disabled={submittingDecision}
              placeholder="For example: Looking forward to serving your event on the new date."
              onChange={(event) => setProviderNote(event.currentTarget.value)}
              className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        ) : decisionModal === "decline" ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_DECLINE_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={submittingDecision}
                  onClick={() => setDeclineReason(preset)}
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="grid gap-1.5">
              <label className="text-sm font-bold text-foreground" htmlFor={declineReasonId}>
                Reason for declining (required)
              </label>
              <textarea
                id={declineReasonId}
                rows={3}
                maxLength={BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH}
                value={declineReason}
                disabled={submittingDecision}
                placeholder="Explain why you cannot accommodate this change (minimum 5 characters)."
                onChange={(event) => setDeclineReason(event.currentTarget.value)}
                className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <span className="text-xs text-muted-foreground">
                {declineReasonTrimmed.length}/{BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH} characters
                {declineReasonTrimmed.length < BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH
                  ? ` (at least ${BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH} characters required)`
                  : ""}
              </span>
            </div>
          </div>
        ) : null}
      </ConfirmationDialog>

      {history.length > 1 ? (
        <ProviderBookingChangeHistoryList
          history={history}
          providerName={statusData?.providerName ?? "Provider"}
          serviceTier={statusData?.serviceTier}
        />
      ) : null}
    </section>
  );
}

function ProviderBookingChangeHistoryList({
  history,
  providerName,
  serviceTier,
}: {
  history: BookingChangeStatusResponse["history"];
  providerName: string;
  serviceTier: string | null | undefined;
}) {
  if (!history || history.length === 0) return null;

  return (
    <details className="rounded-xl border border-border bg-muted/20 p-3 text-xs">
      <summary className="cursor-pointer font-bold text-foreground">
        Rescheduling &amp; change audit log ({history.length})
      </summary>
      <ol aria-label="Provider booking change history" className="mt-2.5 grid gap-2">
        {history.map((entry) => (
          <li
            key={entry.id}
            className="grid gap-1 rounded-lg border border-border bg-card p-2.5 leading-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold capitalize text-foreground">
                Decision: {entry.status}
              </span>
              {entry.submittedAt ? (
                <span className="text-muted-foreground">
                  Requested {formatDateTime(entry.submittedAt)}
                </span>
              ) : null}
            </div>
            <p className="text-foreground">
              <span className="font-semibold text-muted-foreground">Original schedule: </span>
              {formatDateKey(entry.previousDetails.eventDate)}
              {entry.previousDetails.eventTime
                ? ` · ${formatDetailFieldValue("eventTime", entry.previousDetails)}`
                : ""}
            </p>
            <p className="text-foreground">
              <span className="font-semibold text-muted-foreground">Requested schedule: </span>
              {formatDateKey(entry.requestedDetails.eventDate)}
              {entry.requestedDetails.eventTime
                ? ` · ${formatDetailFieldValue("eventTime", entry.requestedDetails)}`
                : ""}
            </p>
            {entry.changedFields.some((f) => f !== "eventDate" && f !== "eventTime") ? (
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">Other fields: </span>
                {entry.changedFields
                  .filter((f) => f !== "eventDate" && f !== "eventTime")
                  .map(
                    (field) =>
                      `${fieldLabel(field, serviceTier)}: ${formatDetailFieldValue(field, entry.previousDetails)} → ${formatDetailFieldValue(field, entry.requestedDetails)}`,
                  )
                  .join("; ")}
              </p>
            ) : null}
            <p className="text-muted-foreground">
              <span className="font-semibold text-foreground">Requested by: </span>
              {entry.customerName || "Customer"}
            </p>
            <p className="text-muted-foreground">
              <span className="font-semibold text-foreground">Reason: </span>
              {entry.reason}
            </p>
            {entry.reviewedAt ? (
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">Reviewed by: </span>
                {entry.reviewedByName || providerName} on {formatDateTime(entry.reviewedAt)}
              </p>
            ) : null}
            {entry.declineReason ? (
              <p className="text-destructive">
                <span className="font-semibold">Decline reason: </span>
                {entry.declineReason}
              </p>
            ) : null}
            {entry.providerNote ? (
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">Provider note: </span>
                {entry.providerNote}
              </p>
            ) : null}
            {entry.updatedBookingStatus ? (
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">Updated booking status: </span>
                <span className="capitalize">{entry.updatedBookingStatus.replaceAll("_", " ")}</span>
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

function formatDetailFieldValue(
  field: BookingChangeEditableField,
  details: BookingChangeStatusResponse["currentDetails"],
): string {
  switch (field) {
    case "eventDate":
      return formatDateKey(details.eventDate);
    case "eventTime":
      return formatManilaTime(details.eventTime) || details.eventTime || "Not set";
    case "eventEndTime":
      return details.eventEndTime
        ? formatManilaTime(details.eventEndTime) || details.eventEndTime
        : "None";
    case "eventLocation":
      return details.eventLocation || "Not provided";
    case "eventAddress":
      return details.eventAddress || "Not provided";
    case "specialRequest":
      return details.specialRequest || "No special notes";
  }
}

function formatDateKey(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(dateKey)) return dateKey || "Date unavailable";
  return formatPhilippineDate(dateKey);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
    timeZone: "Asia/Manila",
  }).format(date)} PHT`;
}
