"use client";

import {CalendarDays, Clock3, ListChecks, MapPin, UsersRound} from "lucide-react";

import {Button} from "@/components/ui/button";
import {cateringPackageServiceTierLabel} from "@/lib/catering/catering-service-tier";
import type {SharedEventCandidate} from "@/lib/customer/event-list/shared-event-details";
import {formatPhilippineDate} from "@/lib/dates/philippine-date";
import {formatEventTime} from "@/lib/presentation/event-time";

function formatEventTypeDisplay(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\b\w/gu, (char) => char.toUpperCase());
}

function formatTimeRange(start: string, end: string): string | null {
  const startText = formatEventTime(start);
  const endText = formatEventTime(end);
  if (startText && endText) return `${startText} – ${endText}`;
  return startText || endText || null;
}

export function SharedEventDetailsCard({
  candidates,
  busySignature = null,
  compact = false,
  onSelect,
  onDismiss,
}: {
  candidates: readonly SharedEventCandidate[];
  busySignature?: string | null;
  compact?: boolean;
  onSelect: (candidate: SharedEventCandidate) => void;
  onDismiss: () => void;
}) {
  if (candidates.length === 0) return null;

  const hasConflict = candidates.length > 1;
  const anyBusy = busySignature !== null;

  return (
    <section
      aria-label="Reuse event details"
      className="space-y-3 rounded-2xl border border-primary/20 bg-primary-tint/45 p-4 text-foreground"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary-strong"
        >
          <ListChecks className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground">
            {hasConflict
              ? "Saved event details conflict. Choose the event plan to reuse, or enter new details."
              : "Reuse your saved event details for this provider?"}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-feasta-text-secondary">
            All details stay editable. Availability is checked for this provider before applying.
          </p>
        </div>
      </div>

      <div className="grid gap-2.5">
        {candidates.map((candidate) => {
          const {event} = candidate;
          const dateLabel =
            formatPhilippineDate(event.eventDate) || event.eventDate;
          const timeLabel = formatTimeRange(event.eventTime, event.eventEndTime);
          const occasionLabel = formatEventTypeDisplay(event.eventType);
          const tierLabel = candidate.serviceTier
            ? cateringPackageServiceTierLabel(candidate.serviceTier)
            : null;
          const isChecking = busySignature === candidate.signature;

          return (
            <div
              key={candidate.signature}
              className="space-y-2.5 rounded-xl border border-feasta-border-soft bg-white p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground">
                  From {candidate.providerName}
                  {candidate.packageName ? ` · ${candidate.packageName}` : ""}
                </p>
                {tierLabel ? (
                  <span className="rounded-full bg-primary-tint px-2.5 py-0.5 text-[11px] font-semibold text-primary-strong">
                    {tierLabel}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-feasta-text-secondary">
                {occasionLabel ? (
                  <span className="font-semibold text-foreground">
                    {occasionLabel}
                  </span>
                ) : null}
                {dateLabel ? (
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays aria-hidden="true" className="size-3.5 text-primary-strong" />
                    {dateLabel}
                  </span>
                ) : null}
                {timeLabel ? (
                  <span className="inline-flex items-center gap-1">
                    <Clock3 aria-hidden="true" className="size-3.5 text-primary-strong" />
                    {timeLabel}
                  </span>
                ) : null}
                {!compact && event.guestCount > 0 ? (
                  <span className="inline-flex items-center gap-1">
                    <UsersRound aria-hidden="true" className="size-3.5 text-primary-strong" />
                    {event.guestCount} guests
                  </span>
                ) : null}
              </div>

              {(event.eventAddress || event.eventLocation) ? (
                <p className="flex items-start gap-1.5 text-xs text-feasta-text-secondary">
                  <MapPin aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary-strong" />
                  <span className="break-words">
                    {[event.eventAddress, event.eventLocation]
                      .filter(Boolean)
                      .filter((part, index, list) => index === 0 || part !== list[0])
                      .join(" · ")}
                  </span>
                </p>
              ) : null}

              <Button
                type="button"
                variant="secondary"
                size="compact"
                disabled={anyBusy}
                loading={isChecking}
                loadingLabel="Checking availability"
                className="w-full justify-center"
                onClick={() => onSelect(candidate)}
              >
                Use {candidate.providerName}: apply saved details
              </Button>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="compact"
          disabled={anyBusy}
          onClick={onDismiss}
        >
          Enter new details
        </Button>
      </div>
    </section>
  );
}
