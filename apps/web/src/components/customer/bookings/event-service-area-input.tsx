"use client";

import {
  LEYTE_PROVINCE_SERVICE_AREA,
  PROVIDER_MUNICIPALITY_SERVICE_AREAS,
  evaluateProviderServiceAreaCoverage,
  formatProviderServiceAreasSummary,
  resolveProviderServiceAreaEntries,
} from "@feasta/shared-types";
import {ArrowRight, CheckCircle2, MapPin, TriangleAlert} from "lucide-react";
import Link from "next/link";
import {useId, useMemo} from "react";

import {Input} from "@/components/ui/input";
import {cn} from "@/lib/utils";

export function EventServiceAreaInput({
  id,
  name,
  value,
  onChange,
  providerName,
  providerServiceAreas = [],
  placeholder = "e.g. Ormoc City",
  required = false,
  disabled = false,
  ariaInvalid = false,
  ariaDescribedBy,
  className,
}: {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  providerName?: string;
  providerServiceAreas?: readonly string[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  className?: string;
}) {
  const listId = useId();

  const resolvedProviderAreas = useMemo(
    () => resolveProviderServiceAreaEntries(providerServiceAreas),
    [providerServiceAreas],
  );

  const coveredSummary = useMemo(
    () => formatProviderServiceAreasSummary(providerServiceAreas, 5),
    [providerServiceAreas],
  );

  const coverage = useMemo(() => {
    if (!value.trim() || resolvedProviderAreas.keys.length === 0) return null;
    return evaluateProviderServiceAreaCoverage(
      providerServiceAreas,
      value,
    );
  }, [providerServiceAreas, resolvedProviderAreas.keys.length, value]);

  const showQuickPicks =
    resolvedProviderAreas.scope === "municipality" &&
    resolvedProviderAreas.labels.length > 0 &&
    resolvedProviderAreas.labels.length <= 6;

  const isProvinceWide =
    resolvedProviderAreas.scope === "province" ||
    resolvedProviderAreas.labels.includes(LEYTE_PROVINCE_SERVICE_AREA.label);

  const outOfAreaBrowseHref =
    coverage?.status === "out_of_coverage"
      ? `/customer/providers?q=${encodeURIComponent(coverage.eventArea.city)}`
      : "/customer/providers";

  return (
    <div className="grid gap-2">
      <Input
        id={id}
        name={name}
        list={listId}
        maxLength={180}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        aria-invalid={ariaInvalid || coverage?.status === "out_of_coverage"}
        aria-describedby={ariaDescribedBy}
        className={className}
        onChange={(event) => onChange(event.currentTarget.value)}
      />

      <datalist id={listId}>
        {PROVIDER_MUNICIPALITY_SERVICE_AREAS.map((area) => (
          <option key={area.key} value={area.label}>
            {area.city}
          </option>
        ))}
      </datalist>

      {showQuickPicks ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold text-feasta-text-secondary">
            Covered areas:
          </span>
          {resolvedProviderAreas.labels.map((label) => {
            const shortName = label.replace(/,\s*Leyte$/u, "");
            const active =
              coverage?.status === "covered" &&
              coverage.eventArea.label === label;
            return (
              <button
                key={label}
                type="button"
                disabled={disabled}
                onClick={() => onChange(label)}
                className={cn(
                  "inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  active
                    ? "border-primary bg-secondary text-primary-strong"
                    : "border-feasta-border-soft bg-feasta-canvas text-foreground hover:border-primary/40 hover:bg-secondary/60",
                )}
              >
                <MapPin aria-hidden="true" className="size-3 text-primary" />
                {shortName}
              </button>
            );
          })}
        </div>
      ) : isProvinceWide ? (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-feasta-text-secondary">
          <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
          {providerName ? `${providerName} serves` : "Serves"} all 43 cities &amp; municipalities in Leyte.
        </p>
      ) : coveredSummary ? (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-feasta-text-secondary">
          <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
          Covered areas: {coveredSummary}
        </p>
      ) : null}

      {coverage?.status === "covered" ? (
        <p
          role="status"
          className="flex items-center gap-1.5 text-xs font-bold text-success"
        >
          <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
          {providerName
            ? `${providerName} serves ${coverage.eventArea.label}.`
            : `Covered: ${coverage.eventArea.label}.`}
        </p>
      ) : coverage?.status === "out_of_coverage" ? (
        <div
          role="alert"
          className="grid gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs leading-5 text-foreground"
        >
          <div className="flex items-start gap-2">
            <TriangleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-warning"
            />
            <div>
              <p className="font-extrabold">
                {providerName ?? "This provider"} does not serve{" "}
                {coverage.eventArea.label}
              </p>
              <p className="mt-0.5 text-feasta-text-secondary">
                {coveredSummary
                  ? `Covered areas: ${coveredSummary}. `
                  : ""}
                Choose a covered location or browse providers serving{" "}
                {coverage.eventArea.city}. Your other event details stay saved.
              </p>
            </div>
          </div>
          <Link
            href={outOfAreaBrowseHref}
            className="inline-flex w-fit items-center gap-1 font-bold text-primary-strong underline underline-offset-4 hover:text-primary"
          >
            Browse providers serving {coverage.eventArea.city}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
