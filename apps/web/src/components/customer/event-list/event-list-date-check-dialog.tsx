"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import {useEffect, useMemo, useState} from "react";

import {PhilippineDateInput} from "@/components/forms/philippine-date-input";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {ActiveEventListPlan} from "@/lib/customer/event-list/event-list-interactive-helpers";
import {
  checkProviderEventDateReadiness,
  manilaTomorrowDateKey,
  type ProviderEventDateReadiness,
} from "@/lib/customer/event-list/event-list-provider-readiness";
import {formatCustomerEventDate} from "@/lib/customer/planning/event-planning-context";
import {cn} from "@/lib/utils";

type Choice = "same_date" | "different_date";

type EventListDateCheckDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetProviderId: string;
  targetProviderName: string;
  targetPackageId: string;
  targetPackageName: string;
  targetProviderServiceAreas?: readonly string[] | null;
  activePlan: ActiveEventListPlan;
  initialMode?: Choice;
  proposedDifferentDate?: string | null;
  onRescheduleEventList?: (nextDate: string) => Promise<void>;
  onConfirmAdd: (resolvedEventDate: string | null) => Promise<void> | void;
};

export function EventListDateCheckDialog(props: EventListDateCheckDialogProps) {
  if (!props.open) return null;
  return <EventListDateCheckDialogInner {...props} />;
}

function EventListDateCheckDialogInner({
  open,
  onOpenChange,
  targetProviderId,
  targetProviderName,
  targetPackageName,
  targetProviderServiceAreas,
  activePlan,
  initialMode = "same_date",
  proposedDifferentDate,
  onConfirmAdd,
}: EventListDateCheckDialogProps) {
  const activeDate = activePlan.eventDate;
  const [choice, setChoice] = useState<Choice>(initialMode);
  const [nextDate, setNextDate] = useState<string>(
    proposedDifferentDate && proposedDifferentDate !== activeDate
      ? proposedDifferentDate
      : "",
  );
  const [currentReadinessState, setCurrentReadinessState] = useState<{
    forDate: string;
    result: ProviderEventDateReadiness;
  } | null>(null);
  const [differentDateReadinessState, setDifferentDateReadinessState] = useState<{
    forDate: string;
    result: ProviderEventDateReadiness;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minDate = useMemo(() => manilaTomorrowDateKey(), []);
  const formattedActiveDate = formatCustomerEventDate(activeDate);

  // Live availability & service-area check for the target provider on the active Event List date.
  useEffect(() => {
    if (!activeDate) return;
    let cancelled = false;
    void checkProviderEventDateReadiness({
      providerId: targetProviderId,
      providerName: targetProviderName,
      eventDate: activeDate,
      eventLocation: activePlan.eventLocation,
      providerServiceAreas: targetProviderServiceAreas,
    }).then((result) => {
      if (cancelled) return;
      setCurrentReadinessState({forDate: activeDate, result});
      if (result.status === "unavailable" || result.status === "out_of_coverage") {
        setChoice("different_date");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeDate,
    activePlan.eventLocation,
    targetProviderId,
    targetProviderName,
    targetProviderServiceAreas,
  ]);

  const validDifferentDate =
    choice === "different_date" &&
    Boolean(nextDate) &&
    /^\d{4}-\d{2}-\d{2}$/u.test(nextDate) &&
    nextDate >= minDate;

  // Optional live availability check for the target provider only when the customer previews another date.
  useEffect(() => {
    if (!validDifferentDate) return;
    let cancelled = false;
    void checkProviderEventDateReadiness({
      providerId: targetProviderId,
      providerName: targetProviderName,
      eventDate: nextDate,
      eventLocation: activePlan.eventLocation,
      providerServiceAreas: targetProviderServiceAreas,
      bypassCache: true,
    }).then((result) => {
      if (cancelled) return;
      setDifferentDateReadinessState({forDate: nextDate, result});
    });
    return () => {
      cancelled = true;
    };
  }, [
    validDifferentDate,
    nextDate,
    activePlan.eventLocation,
    targetProviderId,
    targetProviderName,
    targetProviderServiceAreas,
  ]);

  const checkingCurrent =
    Boolean(activeDate) && currentReadinessState?.forDate !== activeDate;
  const currentReadiness =
    currentReadinessState?.forDate === activeDate
      ? currentReadinessState.result
      : null;
  const checkingDifferentDate =
    validDifferentDate && differentDateReadinessState?.forDate !== nextDate;
  const differentDateReadiness =
    validDifferentDate && differentDateReadinessState?.forDate === nextDate
      ? differentDateReadinessState.result
      : null;

  const sameDateBlocked =
    currentReadiness?.status === "unavailable" ||
    currentReadiness?.status === "out_of_coverage";
  const differentDateBlocked =
    differentDateReadiness?.status === "unavailable" ||
    differentDateReadiness?.status === "out_of_coverage";

  const canConfirmAdd =
    !submitting &&
    (choice === "same_date"
      ? !checkingCurrent && !sameDateBlocked
      : !checkingDifferentDate && !differentDateBlocked);

  async function handleConfirmAdd() {
    if (!canConfirmAdd) return;
    setError(null);
    setSubmitting(true);
    try {
      const resolvedDate =
        choice === "same_date"
          ? activeDate
          : validDifferentDate
            ? nextDate
            : null;
      await onConfirmAdd(resolvedDate);
      onOpenChange(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not add this selection to your Event List.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,42rem)] max-w-lg flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-feasta-divider px-5 py-4 pr-14">
          <DialogTitle className="text-lg">
            {activePlan.hasDateMismatch
              ? "Add to your Event List?"
              : `Book for your ${formattedActiveDate} event?`}
          </DialogTitle>
          <DialogDescription className="text-sm leading-5">
            {activePlan.hasDateMismatch ? (
              <>
                Your Event List already has{" "}
                <strong className="font-semibold text-foreground">
                  {activePlan.distinctDates.length} event dates
                </strong>
                . Choose whether{" "}
                <strong className="font-semibold text-foreground">
                  {targetProviderName} &middot; {targetPackageName}
                </strong>{" "}
                is for {formattedActiveDate} or a different date.
              </>
            ) : (
              <>
                Your Event List is planned for{" "}
                <strong className="font-semibold text-foreground">
                  {formattedActiveDate}
                </strong>
                {activePlan.eventLocation ? ` in ${activePlan.eventLocation}` : ""}.{" "}
                Confirm whether{" "}
                <strong className="font-semibold text-foreground">
                  {targetProviderName} &middot; {targetPackageName}
                </strong>{" "}
                is for the same date or a different date.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {/* Live readiness status banner for active Event List date */}
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-5",
              checkingCurrent
                ? "border-feasta-border-soft bg-feasta-canvas text-feasta-text-secondary"
                : sameDateBlocked
                  ? "border-destructive/25 bg-destructive/5 text-destructive"
                  : "border-primary/20 bg-primary-tint/50 text-primary-strong",
            )}
          >
            {checkingCurrent ? (
              <Loader2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin" />
            ) : sameDateBlocked ? (
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">
                {checkingCurrent
                  ? `Checking ${targetProviderName}'s availability on ${formattedActiveDate}…`
                  : currentReadiness?.label ?? "Ready to check on review"}
              </p>
              {!checkingCurrent && currentReadiness?.detail ? (
                <p className="mt-0.5 text-[11px] opacity-90">{currentReadiness.detail}</p>
              ) : null}
            </div>
          </div>

          {/* Same date vs Different date radios */}
          <div role="radiogroup" aria-label="Event date option" className="grid gap-2">
            <label
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3 transition-colors",
                sameDateBlocked
                  ? "cursor-not-allowed border-feasta-border-soft bg-feasta-canvas/60 opacity-60"
                  : choice === "same_date"
                    ? "cursor-pointer border-primary bg-primary-tint/35 ring-1 ring-primary/20"
                    : "cursor-pointer border-feasta-border-soft bg-white hover:border-primary/35",
              )}
            >
              <input
                type="radio"
                name="event-list-date-choice"
                value="same_date"
                disabled={sameDateBlocked}
                checked={choice === "same_date"}
                onChange={() => {
                  setChoice("same_date");
                  setError(null);
                }}
                className="mt-0.5 accent-primary"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground">
                  Same date &mdash; {formattedActiveDate}
                </p>
                <p className="mt-0.5 text-xs text-feasta-text-secondary">
                  {sameDateBlocked
                    ? "Not available on this date. Select Different date below to add it for another date."
                    : "Add to your Event List for this same event date."}
                </p>
              </div>
            </label>

            <label
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                choice === "different_date"
                  ? "border-primary bg-primary-tint/35 ring-1 ring-primary/20"
                  : "border-feasta-border-soft bg-white hover:border-primary/35",
              )}
            >
              <input
                type="radio"
                name="event-list-date-choice"
                value="different_date"
                checked={choice === "different_date"}
                onChange={() => {
                  setChoice("different_date");
                  setError(null);
                }}
                className="mt-0.5 accent-primary"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-foreground">
                  Different date
                </p>
                <p className="mt-0.5 text-xs text-feasta-text-secondary">
                  Add to your Event List for another date without changing your {formattedActiveDate} booking.
                </p>
              </div>
            </label>
          </div>

          {/* Optional date preview for the target provider only */}
          {choice === "different_date" ? (
            <div className="space-y-2.5 rounded-xl border border-feasta-border-soft bg-feasta-canvas p-3.5">
              <label className="grid gap-1 text-xs font-semibold text-foreground">
                Check date availability for {targetProviderName} (optional)
                <PhilippineDateInput
                  min={minDate}
                  value={nextDate}
                  className="min-h-11 pr-10 text-sm"
                  displayClassName="left-3.5 right-10 text-sm font-medium"
                  onChange={(event) => {
                    setNextDate(event.currentTarget.value);
                    setError(null);
                  }}
                />
              </label>

              {checkingDifferentDate ? (
                <p className="flex items-center gap-1.5 text-xs text-feasta-text-secondary">
                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                  Checking {targetProviderName} on {formatCustomerEventDate(nextDate)}…
                </p>
              ) : differentDateReadiness ? (
                <div
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2 text-xs",
                    differentDateBlocked
                      ? "border-destructive/25 text-destructive"
                      : "border-primary/20 text-primary-strong",
                  )}
                >
                  <span className="truncate font-medium text-foreground">
                    {targetProviderName} &middot; {formatCustomerEventDate(nextDate)}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                      differentDateBlocked
                        ? "bg-destructive/10 text-destructive"
                        : "bg-primary-tint text-primary-strong",
                    )}
                  >
                    {differentDateReadiness.label}
                  </span>
                </div>
              ) : (
                <p className="text-[11px] leading-4 text-feasta-text-secondary">
                  You can set the exact date and time when customizing this package from your Event List. Existing saved bookings stay unchanged.
                </p>
              )}
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 border-t border-feasta-divider bg-white px-5 py-3.5">
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="compact"
            disabled={!canConfirmAdd}
            loading={submitting}
            loadingLabel="Adding"
            onClick={() => void handleConfirmAdd()}
          >
            Add to Event List
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
