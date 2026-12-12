"use client";

import {
  CalendarDays,
  Check,
  Loader2,
  MapPin,
  X,
} from "lucide-react";
import {useEffect, useMemo, useState} from "react";

import {PhilippineDateInput} from "@/components/forms/philippine-date-input";
import {Button} from "@/components/ui/button";
import type {ActiveEventListPlan} from "@/lib/customer/event-list/event-list-interactive-helpers";
import {
  checkProviderEventDateReadiness,
  manilaTomorrowDateKey,
  type ProviderEventDateReadiness,
} from "@/lib/customer/event-list/event-list-provider-readiness";
import {formatCustomerEventDate} from "@/lib/customer/planning/event-planning-context";
import {cn} from "@/lib/utils";

export function EventListPlanBar({
  plan,
  disabled = false,
  compact = false,
  onRescheduleDate,
  onReadinessChange,
}: {
  plan: ActiveEventListPlan;
  disabled?: boolean;
  compact?: boolean;
  onRescheduleDate: (nextDate: string) => Promise<void>;
  onReadinessChange?: (
    byProviderId: ReadonlyMap<string, ProviderEventDateReadiness>,
  ) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftDate, setDraftDate] = useState(plan.eventDate);
  const [previewState, setPreviewState] = useState<{
    forDate: string;
    rows: readonly {providerId: string; providerName: string; result: ProviderEventDateReadiness}[];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minDate = useMemo(() => manilaTomorrowDateKey(), []);
  const providers = useMemo(() => {
    const map = new Map<
      string,
      {providerId: string; providerName: string; eventDate: string; eventLocation: string}
    >();
    for (const row of plan.configuredProviders) {
      if (!map.has(row.providerId)) {
        map.set(row.providerId, {
          providerId: row.providerId,
          providerName: row.providerName,
          eventDate: row.eventDate,
          eventLocation: row.eventLocation,
        });
      }
    }
    return [...map.values()];
  }, [plan.configuredProviders]);

  // Background readiness check for each provider against its own saved event date.
  useEffect(() => {
    if (!onReadinessChange || providers.length === 0) return;
    let cancelled = false;
    void Promise.all(
      providers.map((provider) =>
        checkProviderEventDateReadiness({
          providerId: provider.providerId,
          providerName: provider.providerName,
          eventDate: provider.eventDate || plan.eventDate,
          eventLocation: provider.eventLocation || plan.eventLocation,
        }),
      ),
    ).then((results) => {
      if (cancelled) return;
      onReadinessChange(new Map(results.map((r) => [r.providerId, r])));
    });
    return () => {
      cancelled = true;
    };
  }, [onReadinessChange, plan.eventDate, plan.eventLocation, providers]);

  const shouldPreview =
    editing &&
    Boolean(draftDate) &&
    draftDate !== plan.eventDate &&
    draftDate >= minDate;

  // Preview availability when editing the shared event date.
  useEffect(() => {
    if (!shouldPreview) return;
    let cancelled = false;
    void Promise.all(
      providers.map((provider) =>
        checkProviderEventDateReadiness({
          providerId: provider.providerId,
          providerName: provider.providerName,
          eventDate: draftDate,
          eventLocation: provider.eventLocation || plan.eventLocation,
          bypassCache: true,
        }).then((result) => ({
          providerId: provider.providerId,
          providerName: provider.providerName,
          result,
        })),
      ),
    ).then((results) => {
      if (cancelled) return;
      setPreviewState({forDate: draftDate, rows: results});
    });
    return () => {
      cancelled = true;
    };
  }, [shouldPreview, draftDate, plan.eventLocation, providers]);

  const checkingPreview = shouldPreview && previewState?.forDate !== draftDate;
  const previewReadiness =
    shouldPreview && previewState?.forDate === draftDate
      ? previewState.rows
      : [];

  async function saveDate() {
    if (!draftDate || draftDate < minDate) {
      setError("Choose a future event date.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onRescheduleDate(draftDate);
      setEditing(false);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update the event date.",
      );
    } finally {
      setSaving(false);
    }
  }

  const formattedDate = formatCustomerEventDate(plan.eventDate);
  const conflictCount = previewReadiness.filter(
    (row) =>
      row.result.status === "unavailable" ||
      row.result.status === "out_of_coverage",
  ).length;

  return (
    <div
      data-testid="event-list-plan-bar"
      className={cn(
        "border-b border-feasta-divider bg-primary-tint/40",
        compact ? "px-4 py-3 sm:px-5" : "rounded-[20px] border px-5 py-4",
      )}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold text-foreground">
            <span className="inline-flex items-center gap-1.5 text-primary-strong">
              <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
              {plan.hasDateMismatch
                ? `${plan.distinctDates.length} event dates`
                : formattedDate}
            </span>
          </div>

          {plan.eventLocation ? (
            <p className="flex items-center gap-1.5 truncate text-xs text-feasta-text-secondary">
              <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
              <span className="truncate">{plan.eventLocation}</span>
            </p>
          ) : null}

          {plan.hasDateMismatch ? (
            <p className="text-[11px] text-feasta-text-secondary">
              Each provider keeps its own date, or align all onto one date.
            </p>
          ) : null}
        </div>

        <button
          type="button"
          disabled={disabled || saving}
          onClick={() => {
            setEditing((current) => {
              const next = !current;
              if (next) setDraftDate(plan.eventDate);
              return next;
            });
            setError(null);
          }}
          className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-white px-3 text-xs font-semibold text-primary-strong outline-none transition-colors hover:bg-primary-tint focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          {editing ? (
            <>
              <X aria-hidden="true" className="size-3" />
              Close
            </>
          ) : plan.hasDateMismatch ? (
            "Align dates"
          ) : (
            "Change"
          )}
        </button>
      </div>

      {editing ? (
        <div className="mt-3 space-y-2.5 rounded-xl border border-primary/15 bg-white p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="grid flex-1 gap-1 text-xs font-semibold text-foreground">
              Shared event date
              <PhilippineDateInput
                min={minDate}
                value={draftDate}
                className="min-h-11 pr-10 text-sm"
                displayClassName="left-3.5 right-10 text-sm font-medium"
                onChange={(event) => {
                  setDraftDate(event.currentTarget.value);
                  setError(null);
                }}
              />
            </label>
            <Button
              type="button"
              size="compact"
              disabled={
                disabled ||
                saving ||
                checkingPreview ||
                !draftDate ||
                draftDate < minDate ||
                (!plan.hasDateMismatch && draftDate === plan.eventDate)
              }
              loading={saving}
              loadingLabel="Saving"
              onClick={() => void saveDate()}
              className="shrink-0"
            >
              <Check aria-hidden="true" className="size-3.5" />
              Apply date
            </Button>
          </div>

          {checkingPreview ? (
            <p className="flex items-center gap-1.5 text-xs text-feasta-text-secondary">
              <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
              Checking saved providers on {formatCustomerEventDate(draftDate)}…
            </p>
          ) : previewReadiness.length > 0 ? (
            <div className="space-y-1.5">
              {conflictCount > 0 ? (
                <p className="text-[11px] font-medium text-amber-800">
                  {conflictCount}{" "}
                  {conflictCount === 1 ? "provider is" : "providers are"}{" "}
                  unavailable on {formatCustomerEventDate(draftDate)}.
                </p>
              ) : null}
              <ul className="space-y-1 text-xs">
                {previewReadiness.map((row) => {
                  const blocked =
                    row.result.status === "unavailable" ||
                    row.result.status === "out_of_coverage";
                  return (
                    <li
                      key={row.providerId}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate font-medium text-foreground">
                        {row.providerName}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          blocked
                            ? "bg-destructive/10 text-destructive"
                            : "bg-primary-tint text-primary-strong",
                        )}
                      >
                        {row.result.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
