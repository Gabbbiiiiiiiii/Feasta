"use client";

import {
  BOOKING_CHANGE_REASON_MAX_LENGTH,
  BOOKING_CHANGE_REASON_MIN_LENGTH,
  type BookingChangeRequestedFields,
  type BookingChangeStatusResponse,
} from "@feasta/shared-types";
import {
  CalendarClock,
  ChevronDown,
  Info,
  LoaderCircle,
  TriangleAlert,
  X,
} from "lucide-react";
import {useEffect, useId, useRef, useState} from "react";

import {ManilaTimeSelect} from "@/components/customer/bookings/manila-time-select";
import {ProviderDatePicker} from "@/components/customer/bookings/provider-date-picker";
import {feastaToast} from "@/components/feedback/toast";
import {FormField} from "@/components/forms/form-field";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {
  DROP_OFF_END_TIME_LABEL,
  DROP_OFF_TIME_LABEL,
  EVENT_END_TIME_LABEL,
  EVENT_START_TIME_LABEL,
  cateringScheduleMode,
  normalizeCateringSchedule,
} from "@/lib/catering/catering-schedule";
import {formatPhilippineDate} from "@/lib/dates/philippine-date";
import {formatManilaTimeRange} from "@/lib/presentation/event-time";
import {
  createCustomerBookingChangeIdempotencyKey,
  submitCustomerBookingChangeRequest,
} from "@/lib/customer/bookings/customer-booking-change-client";

type CustomerBookingChangeDialogProps = {
  statusData: BookingChangeStatusResponse;
  onClose: () => void;
  onSubmitted: () => void | Promise<void>;
  restoreFocusId?: string;
};

const CUSTOMER_QUICK_REASONS = [
  "I accidentally selected the wrong event date when booking.",
  "Our event schedule moved to a new date.",
  "We need to update the event time or venue details.",
] as const;

export function CustomerBookingChangeDialog({
  statusData,
  onClose,
  onSubmitted,
  restoreFocusId,
}: CustomerBookingChangeDialogProps) {
  const {currentDetails, providerId, providerName, providerServiceAreas, serviceTier, isMultiProvider} =
    statusData;
  const isDropOff = cateringScheduleMode(serviceTier) === "drop_off_time";

  const [eventDate, setEventDate] = useState(currentDetails.eventDate);
  const [eventTime, setEventTime] = useState(currentDetails.eventTime);
  const [eventEndTime, setEventEndTime] = useState(currentDetails.eventEndTime ?? "");
  const [eventLocation, setEventLocation] = useState(currentDetails.eventLocation);
  const [eventAddress, setEventAddress] = useState(currentDetails.eventAddress);
  const [specialRequest, setSpecialRequest] = useState(currentDetails.specialRequest);
  const [reason, setReason] = useState("");
  const [showOtherDetails, setShowOtherDetails] = useState(false);

  const [validationAttempted, setValidationAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const attemptKeyRef = useRef<string | null>(null);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);

  const titleId = useId();
  const descId = useId();
  const reasonId = useId();
  const timeId = useId();
  const endTimeId = useId();
  const locationId = useId();
  const addressId = useId();
  const notesId = useId();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (restoreFocusId) {
        document.getElementById(restoreFocusId)?.focus();
      }
    };
  }, [onClose, restoreFocusId, submitting]);

  const requestedChanges: BookingChangeRequestedFields = {};
  if (eventDate !== currentDetails.eventDate) requestedChanges.eventDate = eventDate;
  if (eventTime !== currentDetails.eventTime) requestedChanges.eventTime = eventTime;
  const normalizedEndTime = eventEndTime.trim() || null;
  if (normalizedEndTime !== (currentDetails.eventEndTime ?? null)) {
    requestedChanges.eventEndTime = normalizedEndTime;
  }
  if (eventLocation.trim() !== currentDetails.eventLocation) {
    requestedChanges.eventLocation = eventLocation.trim();
  }
  if (eventAddress.trim() !== currentDetails.eventAddress) {
    requestedChanges.eventAddress = eventAddress.trim();
  }
  if (specialRequest.trim() !== currentDetails.specialRequest) {
    requestedChanges.specialRequest = specialRequest.trim();
  }

  const hasAnyChange = Object.keys(requestedChanges).length > 0;
  const timeWasEdited =
    requestedChanges.eventTime !== undefined ||
    requestedChanges.eventEndTime !== undefined;
  const scheduleValidation = timeWasEdited
    ? normalizeCateringSchedule({
        serviceTier,
        eventTime,
        eventEndTime,
      })
    : null;
  const timeStartError =
    validationAttempted &&
    scheduleValidation &&
    !scheduleValidation.ok &&
    scheduleValidation.field === "eventTime"
      ? scheduleValidation.message
      : null;
  const timeEndError =
    validationAttempted &&
    scheduleValidation &&
    !scheduleValidation.ok &&
    scheduleValidation.field === "eventEndTime"
      ? scheduleValidation.message
      : null;
  const trimmedReason = reason.trim();

  const dateError =
    validationAttempted && !/^\d{4}-\d{2}-\d{2}$/u.test(eventDate)
      ? "Choose a valid event date."
      : null;
  const changeError =
    validationAttempted && !hasAnyChange
      ? "Choose a different event date or update at least one event detail."
      : null;
  const reasonError =
    validationAttempted && trimmedReason.length < BOOKING_CHANGE_REASON_MIN_LENGTH
      ? `Enter a brief reason of at least ${BOOKING_CHANGE_REASON_MIN_LENGTH} characters.`
      : trimmedReason.length > BOOKING_CHANGE_REASON_MAX_LENGTH
        ? `Keep your reason within ${BOOKING_CHANGE_REASON_MAX_LENGTH} characters.`
        : null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setValidationAttempted(true);
    setSubmitError(null);

    if (
      !/^\d{4}-\d{2}-\d{2}$/u.test(eventDate) ||
      !hasAnyChange ||
      (scheduleValidation && !scheduleValidation.ok) ||
      trimmedReason.length < BOOKING_CHANGE_REASON_MIN_LENGTH ||
      trimmedReason.length > BOOKING_CHANGE_REASON_MAX_LENGTH
    ) {
      return;
    }

    const idempotencyKey =
      attemptKeyRef.current ??
      createCustomerBookingChangeIdempotencyKey(statusData.providerRequestId);
    attemptKeyRef.current = idempotencyKey;

    setSubmitting(true);
    try {
      const result = await submitCustomerBookingChangeRequest({
        providerRequestId: statusData.providerRequestId,
        reason: trimmedReason,
        requestedChanges,
        idempotencyKey,
      });
      attemptKeyRef.current = null;
      feastaToast.success(result.advisoryAvailability.message);
      await onSubmitted();
      onClose();
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "We couldn't send your booking change request. Your entries are saved — please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        ref={setDialogContainer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative grid max-h-[92dvh] w-full max-w-xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary">
              <CalendarClock aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-black tracking-tight text-foreground">
                Request booking change
              </h2>
              <p id={descId} className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Send your preferred event date or details to <strong>{providerName}</strong> for review.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close booking change dialog"
            disabled={submitting}
            onClick={onClose}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </header>

        <form
          id="customer-booking-change-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="grid gap-4 overflow-y-auto px-5 py-4"
        >
          <div className="flex items-start gap-2.5 rounded-xl border border-primary/15 bg-primary-tint/50 p-3 text-xs leading-5 text-foreground">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
            <div>
              <p className="font-bold">
                Current confirmed schedule: {formatSafeDate(currentDetails.eventDate)}
                {formatManilaTimeRange(currentDetails.eventTime, currentDetails.eventEndTime)
                  ? ` · ${formatManilaTimeRange(currentDetails.eventTime, currentDetails.eventEndTime)}`
                  : ""}
              </p>
              <p className="mt-0.5 text-muted-foreground">
                Your confirmed booking stays active until {providerName} approves. Your package, guest
                count, and paid amount remain unchanged ({statusData.remainingChangesAllowed} of{" "}
                {statusData.maxApprovedChanges} changes remaining).
              </p>
            </div>
          </div>

          {isMultiProvider ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-subtle/60 p-3 text-xs leading-5 text-foreground">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
              <p>
                This event includes multiple booked providers. Each provider reviews schedule changes
                separately — remember to update your other providers if your full event date moves.
              </p>
            </div>
          ) : null}

          {submitError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive-subtle p-3 text-sm font-medium text-destructive"
            >
              {submitError}
            </div>
          ) : null}

          {changeError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive-subtle p-3 text-sm font-medium text-destructive"
            >
              {changeError}
            </div>
          ) : null}

          <div className="grid gap-1.5">
            <label className="text-sm font-bold text-foreground">
              Preferred event date <span className="text-destructive">*</span>
            </label>
            <ProviderDatePicker
              providerId={providerId}
              value={eventDate}
              onChange={(nextDate) => {
                setEventDate(nextDate);
                attemptKeyRef.current = null;
              }}
              planningOnly={false}
              allowUnavailableSelection
              invalid={Boolean(dateError)}
              revision={statusData.providerRequestId}
              portalContainer={dialogContainer}
            />
            {dateError ? <p className="text-xs font-medium text-destructive">{dateError}</p> : null}
            <p className="text-xs text-muted-foreground">
              Green dates are currently open on {providerName}&apos;s calendar. Requests must be at
              least 24 hours before the event.
            </p>
          </div>

          <div className="grid gap-2">
            <label className="text-sm font-bold text-foreground" htmlFor={reasonId}>
              Reason for change <span className="text-destructive">*</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CUSTOMER_QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={submitting}
                  onClick={() => setReason(preset)}
                  className="rounded-full border border-border bg-muted/45 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {preset}
                </button>
              ))}
            </div>
            <Textarea
              id={reasonId}
              rows={3}
              maxLength={BOOKING_CHANGE_REASON_MAX_LENGTH}
              value={reason}
              disabled={submitting}
              placeholder="Explain why you need to change your event date or details (e.g., accidentally clicked Dec 31 instead of Dec 30)."
              onChange={(event) => setReason(event.currentTarget.value)}
            />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className={reasonError ? "font-medium text-destructive" : "text-muted-foreground"}>
                {reasonError ?? `Minimum ${BOOKING_CHANGE_REASON_MIN_LENGTH} characters required.`}
              </span>
              <span className="tabular-nums text-muted-foreground">
                {trimmedReason.length}/{BOOKING_CHANGE_REASON_MAX_LENGTH}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/20">
            <button
              type="button"
              aria-expanded={showOtherDetails}
              onClick={() => setShowOtherDetails((current) => !current)}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-sm font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Also update event time, venue, or notes (optional)</span>
              <ChevronDown
                aria-hidden="true"
                className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                  showOtherDetails ? "rotate-180" : ""
                }`}
              />
            </button>

            {showOtherDetails ? (
              <div className="grid gap-3 border-t border-border p-3.5">
                <div className="grid gap-2.5">
                  {isDropOff ? (
                    <p className="text-xs leading-5 text-muted-foreground">
                      Delivery window for your event location, for example 10:30 AM to 11:00 AM
                      (Philippine Standard Time, Manila).
                    </p>
                  ) : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField
                      id={timeId}
                      label={isDropOff ? DROP_OFF_TIME_LABEL : EVENT_START_TIME_LABEL}
                      error={timeStartError ?? undefined}
                    >
                      <ManilaTimeSelect
                        id={timeId}
                        label={isDropOff ? DROP_OFF_TIME_LABEL : EVENT_START_TIME_LABEL}
                        value={eventTime}
                        disabled={submitting}
                        onChange={(nextValue) => {
                          setEventTime(nextValue);
                          attemptKeyRef.current = null;
                        }}
                      />
                    </FormField>
                    <FormField
                      id={endTimeId}
                      label={isDropOff ? DROP_OFF_END_TIME_LABEL : EVENT_END_TIME_LABEL}
                      error={timeEndError ?? undefined}
                    >
                      <ManilaTimeSelect
                        id={endTimeId}
                        label={isDropOff ? "Estimated drop-off end time" : EVENT_END_TIME_LABEL}
                        value={eventEndTime}
                        disabled={submitting}
                        onChange={(nextValue) => {
                          setEventEndTime(nextValue);
                          attemptKeyRef.current = null;
                        }}
                      />
                    </FormField>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatManilaTimeRange(eventTime, eventEndTime)
                      ? `${isDropOff ? "Selected delivery window" : "Selected schedule"}: ${formatManilaTimeRange(eventTime, eventEndTime)} · `
                      : ""}
                    Philippine Standard Time (Manila, 12-hour AM/PM).
                  </p>
                </div>

                <FormField
                  id={locationId}
                  label="City / municipality"
                  description={
                    providerServiceAreas.length > 0
                      ? `Covered areas: ${providerServiceAreas.slice(0, 5).join(", ")}${providerServiceAreas.length > 5 ? "…" : ""}`
                      : undefined
                  }
                >
                  {providerServiceAreas.length > 0 ? (
                    <select
                      id={locationId}
                      value={eventLocation}
                      disabled={submitting}
                      onChange={(event) => {
                        setEventLocation(event.currentTarget.value);
                        attemptKeyRef.current = null;
                      }}
                      className="min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {!providerServiceAreas.includes(eventLocation) && eventLocation ? (
                        <option value={eventLocation}>{eventLocation}</option>
                      ) : null}
                      {providerServiceAreas.map((area) => (
                        <option key={area} value={area}>
                          {area}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id={locationId}
                      value={eventLocation}
                      maxLength={180}
                      disabled={submitting}
                      onChange={(event) => {
                        setEventLocation(event.currentTarget.value);
                        attemptKeyRef.current = null;
                      }}
                    />
                  )}
                </FormField>

                <FormField id={addressId} label="Venue / street address">
                  <Input
                    id={addressId}
                    value={eventAddress}
                    maxLength={500}
                    disabled={submitting}
                    onChange={(event) => {
                      setEventAddress(event.currentTarget.value);
                      attemptKeyRef.current = null;
                    }}
                  />
                </FormField>

                <FormField id={notesId} label="Event notes (optional)">
                  <Textarea
                    id={notesId}
                    rows={2}
                    maxLength={1000}
                    value={specialRequest}
                    disabled={submitting}
                    placeholder="Add updated delivery instructions or venue notes."
                    onChange={(event) => {
                      setSpecialRequest(event.currentTarget.value);
                      attemptKeyRef.current = null;
                    }}
                  />
                </FormField>
              </div>
            ) : null}
          </div>
        </form>

        <footer className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border bg-muted/20 px-5 py-3.5">
          <Button
            type="button"
            variant="secondary"
            disabled={submitting}
            onClick={onClose}
          >
            Keep current booking
          </Button>
          <Button
            type="submit"
            form="customer-booking-change-form"
            variant="primary"
            disabled={submitting}
          >
            {submitting ? (
              <>
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                Checking availability and sending…
              </>
            ) : (
              "Send change request"
            )}
          </Button>
        </footer>
      </div>
    </div>
  );
}

function formatSafeDate(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(dateKey)) return dateKey || "Unavailable";
  return formatPhilippineDate(dateKey);
}
