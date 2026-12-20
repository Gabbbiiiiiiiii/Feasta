"use client";

import type {
  BookingChangeEditableField,
  BookingChangeStatusResponse,
} from "@feasta/shared-types";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  LoaderCircle,
  MessageSquareText,
  Undo2,
  XCircle,
} from "lucide-react";
import {useCallback, useEffect, useState} from "react";

import {feastaToast} from "@/components/feedback/toast";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {Button} from "@/components/ui/button";
import {formatPhilippineDate} from "@/lib/dates/philippine-date";
import {
  getCustomerBookingChangeStatus,
  withdrawCustomerBookingChangeRequest,
} from "@/lib/customer/bookings/customer-booking-change-client";
import {formatManilaTime} from "@/lib/presentation/event-time";

type CustomerBookingChangeStatusProps = {
  providerRequestId: string;
  requestStatus: string;
  hasChangeHistory?: boolean;
  refreshToken?: number;
  triggerId: string;
  canMessageProvider: boolean;
  onOpenDialog: (statusData: BookingChangeStatusResponse) => void;
  onMessageProvider: () => void | Promise<void>;
  onStatusChanged: () => void | Promise<void>;
};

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
      return "City";
    case "eventAddress":
      return "Venue address";
    case "specialRequest":
      return "Event notes";
  }
}

export function CustomerBookingChangeStatus({
  providerRequestId,
  requestStatus,
  hasChangeHistory = false,
  refreshToken = 0,
  triggerId,
  canMessageProvider,
  onOpenDialog,
  onMessageProvider,
  onStatusChanged,
}: CustomerBookingChangeStatusProps) {
  const shouldRender = requestStatus === "confirmed" || hasChangeHistory;
  const [statusData, setStatusData] = useState<BookingChangeStatusResponse | null>(null);
  const [loading, setLoading] = useState(shouldRender);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);

  const triggerReload = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setReloadCount((count) => count + 1);
  }, []);

  useEffect(() => {
    if (!shouldRender) return;
    let active = true;
    void getCustomerBookingChangeStatus(providerRequestId)
      .then((data) => {
        if (!active) return;
        setStatusData(data);
        setLoadError(null);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Could not load booking change status.",
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [providerRequestId, shouldRender, refreshToken, reloadCount]);

  if (!shouldRender) return null;

  if (loading && !statusData) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-primary" />
        <span>Checking reschedule options…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/25 px-3.5 py-2.5 text-xs">
        <span className="text-muted-foreground">{loadError}</span>
        <Button variant="ghost" size="compact" onClick={triggerReload}>
          Retry
        </Button>
      </div>
    );
  }

  if (!statusData) return null;

  const active = statusData.activeRequest;
  const latest = statusData.latestRequest;
  const history = statusData.history ?? [];

  if (requestStatus !== "confirmed" && history.length === 0) {
    return null;
  }

  async function handleWithdraw() {
    if (!active || withdrawing) return;
    setWithdrawing(true);
    try {
      await withdrawCustomerBookingChangeRequest({
        providerRequestId,
        changeRequestId: active.id,
      });
      setConfirmWithdraw(false);
      feastaToast.success(
        "Change request withdrawn. Your original confirmed booking remains active.",
      );
      triggerReload();
      await Promise.resolve(onStatusChanged());
    } catch (error) {
      feastaToast.error(
        error instanceof Error ? error.message : "Could not withdraw change request.",
      );
    } finally {
      setWithdrawing(false);
    }
  }

  // 1. Active pending change request
  if (active) {
    return (
      <section
        aria-label="Pending booking change request"
        className="grid gap-3 rounded-xl border border-warning/35 bg-warning-subtle/45 p-3.5 text-sm"
      >
        <div className="flex items-start gap-2.5">
          <CalendarClock aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-foreground">Booking change request pending</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              Waiting for {statusData.providerName} to check calendar availability and respond. Your
              original confirmed booking on{" "}
              <strong className="text-foreground">
                {formatSafeDate(active.previousDetails.eventDate)}
              </strong>{" "}
              remains active.
            </p>
          </div>
        </div>

        <ul className="grid gap-1.5 rounded-lg border border-border bg-card p-2.5 text-xs">
          {active.changedFields.map((field) => (
            <li key={field} className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-muted-foreground">
                {fieldLabel(field, statusData.serviceTier)}:
              </span>
              <span className="line-through text-muted-foreground">
                {formatField(field, active.previousDetails)}
              </span>
              <ArrowRight aria-hidden="true" className="size-3 text-primary" />
              <span className="font-bold text-primary-strong">
                {formatField(field, active.requestedDetails)}
              </span>
            </li>
          ))}
        </ul>

        <p className="text-xs text-muted-foreground">
          <strong className="text-foreground">Your reason:</strong> {active.reason}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="compact"
            onClick={() => setConfirmWithdraw(true)}
          >
            <Undo2 aria-hidden="true" className="size-3.5" />
            Withdraw request
          </Button>
        </div>

        <ConfirmationDialog
          open={confirmWithdraw}
          onOpenChange={(open) => {
            if (!open && !withdrawing) setConfirmWithdraw(false);
          }}
          title="Withdraw booking change request?"
          description={`Your change request to ${statusData.providerName} will be cancelled, and your original confirmed booking on ${formatSafeDate(active.previousDetails.eventDate)} will remain unchanged.`}
          confirmLabel="Withdraw request"
          loadingLabel="Withdrawing…"
          loading={withdrawing}
          onConfirm={handleWithdraw}
        />

        <CustomerBookingChangeHistoryList
          history={history}
          providerName={statusData.providerName}
          serviceTier={statusData.serviceTier}
        />
      </section>
    );
  }

  // 2. Latest request was declined -> Recovery card with "Choose another date" & "Message Provider"
  if (latest?.status === "declined") {
    return (
      <section
        aria-label="Declined booking change request"
        role="status"
        className="grid gap-3 rounded-xl border border-destructive/25 bg-destructive-subtle/40 p-3.5 text-sm"
      >
        <div className="flex items-start gap-2.5">
          <XCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-foreground">Booking change request declined</p>
            <p className="mt-1 text-xs leading-5 text-foreground">
              {statusData.providerName} couldn&apos;t approve moving to{" "}
              <strong>{formatSafeDate(latest.requestedDetails.eventDate)}</strong>.
            </p>
            {latest.declineReason ? (
              <p className="mt-1.5 rounded-lg border border-border bg-card px-2.5 py-2 text-xs leading-5 text-foreground">
                <span className="font-semibold text-muted-foreground">Provider&apos;s reason: </span>
                {latest.declineReason}
              </p>
            ) : null}
            <p className="mt-2 text-xs font-semibold text-primary-strong">
              Your original confirmed booking for {formatSafeDate(statusData.currentDetails.eventDate)}{" "}
              remains active and unchanged.
            </p>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {statusData.eligible ? (
            <Button
              id={triggerId}
              type="button"
              variant="primary"
              fullWidth
              onClick={() => onOpenDialog(statusData)}
            >
              <CalendarClock aria-hidden="true" className="size-4" />
              Choose another date
            </Button>
          ) : null}
          {canMessageProvider ? (
            <Button
              type="button"
              variant="secondary"
              fullWidth
              onClick={() => void onMessageProvider()}
            >
              <MessageSquareText aria-hidden="true" className="size-4" />
              Message Provider
            </Button>
          ) : null}
        </div>

        <CustomerBookingChangeHistoryList
          history={history}
          providerName={statusData.providerName}
          serviceTier={statusData.serviceTier}
        />
      </section>
    );
  }

  // 3. Normal eligible / approved / ineligible state
  return (
    <div className="grid gap-2.5">
      {latest?.status === "approved" ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-success/25 bg-success-subtle p-3 text-xs leading-5"
        >
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
          <div className="min-w-0">
            <p className="font-bold text-success">Booking change approved</p>
            <p className="mt-0.5 text-foreground">
              Updated to <strong>{formatSafeDate(latest.requestedDetails.eventDate)}</strong>
              {latest.providerNote ? ` · Provider note: "${latest.providerNote}"` : ""}
            </p>
          </div>
        </div>
      ) : null}

      {requestStatus === "confirmed" ? (
        statusData.eligible ? (
          <Button
            id={triggerId}
            type="button"
            variant="secondary"
            fullWidth
            onClick={() => onOpenDialog(statusData)}
          >
            <CalendarClock aria-hidden="true" className="size-4" />
            Request booking change
          </Button>
        ) : statusData.ineligibleMessage ? (
          <p className="rounded-xl border border-border bg-muted/25 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            {statusData.ineligibleMessage}
          </p>
        ) : null
      ) : null}

      <CustomerBookingChangeHistoryList
        history={history}
        providerName={statusData.providerName}
        serviceTier={statusData.serviceTier}
      />
    </div>
  );
}

function CustomerBookingChangeHistoryList({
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
    <details className="rounded-xl border border-border bg-card/80 p-3 text-xs">
      <summary className="cursor-pointer font-bold text-foreground">
        Rescheduling &amp; change history ({history.length})
      </summary>
      <ol aria-label="Booking change history" className="mt-2.5 grid gap-2">
        {history.map((entry) => (
          <li
            key={entry.id}
            className="grid gap-1 rounded-lg border border-border bg-background p-2.5 leading-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold capitalize text-foreground">
                Decision: {entry.status}
              </span>
              {entry.submittedAt ? (
                <span className="text-muted-foreground">
                  Requested {formatSafeDateTime(entry.submittedAt)}
                </span>
              ) : null}
            </div>
            <p className="text-foreground">
              <span className="font-semibold text-muted-foreground">Original schedule: </span>
              {formatSafeDate(entry.previousDetails.eventDate)}
              {entry.previousDetails.eventTime
                ? ` · ${formatField("eventTime", entry.previousDetails)}`
                : ""}
            </p>
            <p className="text-foreground">
              <span className="font-semibold text-muted-foreground">Requested schedule: </span>
              {formatSafeDate(entry.requestedDetails.eventDate)}
              {entry.requestedDetails.eventTime
                ? ` · ${formatField("eventTime", entry.requestedDetails)}`
                : ""}
            </p>
            {entry.changedFields.some((f) => f !== "eventDate" && f !== "eventTime") ? (
              <p className="text-muted-foreground">
                <span className="font-semibold text-foreground">Other changes: </span>
                {entry.changedFields
                  .filter((f) => f !== "eventDate" && f !== "eventTime")
                  .map(
                    (field) =>
                      `${fieldLabel(field, serviceTier)}: ${formatField(field, entry.previousDetails)} → ${formatField(field, entry.requestedDetails)}`,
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
                {entry.reviewedByName || providerName} on {formatSafeDateTime(entry.reviewedAt)}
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

function formatSafeDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    hour12: true,
    timeZone: "Asia/Manila",
  }).format(date)} PHT`;
}

function formatField(
  field: BookingChangeEditableField,
  details: BookingChangeStatusResponse["currentDetails"],
): string {
  switch (field) {
    case "eventDate":
      return formatSafeDate(details.eventDate);
    case "eventTime":
      return formatManilaTime(details.eventTime) || details.eventTime || "Not set";
    case "eventEndTime":
      return details.eventEndTime
        ? formatManilaTime(details.eventEndTime) || details.eventEndTime
        : "None";
    case "eventLocation":
      return details.eventLocation || "Not set";
    case "eventAddress":
      return details.eventAddress || "Not set";
    case "specialRequest":
      return details.specialRequest || "No notes";
  }
}

function formatSafeDate(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(dateKey)) return dateKey || "Date unavailable";
  return formatPhilippineDate(dateKey);
}
