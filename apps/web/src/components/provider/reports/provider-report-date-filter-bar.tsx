"use client";

import {RotateCcw} from "lucide-react";
import type {ReactNode} from "react";

import {PhilippineDateInput} from "@/components/forms/philippine-date-input";
import {Button} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {
  PROVIDER_REPORT_DATE_PRESETS,
  PROVIDER_REPORT_RECORD_LIMIT_HINT,
  type ProviderReportDateFilter,
  type ProviderReportDatePreset,
} from "@/lib/provider/reports/provider-report-dates";

type ProviderReportDateFilterBarProps = {
  value: ProviderReportDateFilter;
  onChange: (next: ProviderReportDateFilter) => void;
  onApply: () => void;
  onReset: () => void;
  loading?: boolean;
  hasActiveFilters?: boolean;
  dateLabel?: string;
  startDateLabel?: string;
  endDateLabel?: string;
  extraFilters?: ReactNode;
  showAllTimeLimitHint?: boolean;
  ariaLabel?: string;
};

export function ProviderReportDateFilterBar({
  value,
  onChange,
  onApply,
  onReset,
  loading = false,
  hasActiveFilters = false,
  dateLabel = "Date range",
  startDateLabel = "From date",
  endDateLabel = "To date",
  extraFilters,
  showAllTimeLimitHint = true,
  ariaLabel = "Report filters",
}: ProviderReportDateFilterBarProps) {
  const handlePresetChange = (preset: ProviderReportDatePreset) => {
    onChange({
      datePreset: preset,
      startDate: preset === "custom" ? value.startDate : null,
      endDate: preset === "custom" ? value.endDate : null,
    });
  };

  return (
    <section
      aria-label={ariaLabel}
      data-print-hidden
      className="grid gap-3 rounded-card border border-border bg-card p-4 shadow-card"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onApply();
        }}
        className="grid gap-3"
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid min-w-[12rem] flex-1 gap-1.5 sm:max-w-[15rem]">
            <label
              htmlFor="provider-report-date-preset"
              className="text-xs font-semibold text-muted-foreground"
            >
              {dateLabel}
            </label>
            <Select
              id="provider-report-date-preset"
              aria-label={dateLabel}
              value={value.datePreset}
              disabled={loading}
              onChange={(event) =>
                handlePresetChange(event.target.value as ProviderReportDatePreset)
              }
            >
              {PROVIDER_REPORT_DATE_PRESETS.map(([presetValue, label]) => (
                <option key={presetValue} value={presetValue}>
                  {label}
                </option>
              ))}
            </Select>
          </div>

          {extraFilters}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="compact" disabled={loading}>
              {loading ? "Applying..." : "Apply"}
            </Button>
            {hasActiveFilters || value.datePreset !== "all_time" ? (
              <Button
                type="button"
                variant="secondary"
                size="compact"
                disabled={loading}
                onClick={onReset}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Reset
              </Button>
            ) : null}
          </div>
        </div>

        {value.datePreset === "custom" ? (
          <div className="grid gap-3 border-t border-border/70 pt-3 sm:grid-cols-2 sm:max-w-lg">
            <label className="grid gap-1.5 text-xs font-semibold text-muted-foreground">
              <span>{startDateLabel}</span>
              <PhilippineDateInput
                aria-label={startDateLabel}
                value={value.startDate ?? ""}
                disabled={loading}
                onChange={(event) =>
                  onChange({
                    ...value,
                    startDate: event.target.value || null,
                  })
                }
              />
            </label>
            <label className="grid gap-1.5 text-xs font-semibold text-muted-foreground">
              <span>{endDateLabel}</span>
              <PhilippineDateInput
                aria-label={endDateLabel}
                value={value.endDate ?? ""}
                disabled={loading}
                onChange={(event) =>
                  onChange({
                    ...value,
                    endDate: event.target.value || null,
                  })
                }
              />
            </label>
          </div>
        ) : null}
      </form>

      {showAllTimeLimitHint && value.datePreset === "all_time" ? (
        <p className="text-xs font-medium text-muted-foreground">
          {PROVIDER_REPORT_RECORD_LIMIT_HINT}
        </p>
      ) : null}
    </section>
  );
}
