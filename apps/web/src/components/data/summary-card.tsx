import type {ReactNode} from "react";

import {LoadingSkeleton} from "@/components/feedback/loading";
import {InfoTooltip} from "@/components/ui/info-tooltip";
import {cn} from "@/lib/utils";

type SummaryCardProps = {
  label: string;
  subtitle?: ReactNode;
  value?: ReactNode;
  supportingMetric?: ReactNode;
  tooltip?: string;
  trend?: {label: string; direction: "up" | "down" | "neutral"};
  icon?: ReactNode;
  loading?: boolean;
  className?: string;
  onClick?: () => void;
  disabled?: boolean;
};

function SummaryCard({
  label,
  subtitle,
  value,
  supportingMetric,
  tooltip,
  trend,
  icon,
  loading = false,
  className,
  onClick,
  disabled = false,
}: SummaryCardProps) {
  const interactive = typeof onClick === "function";
  const sharedClassName = cn(
    "min-w-0 max-w-full rounded-card border border-border bg-card p-4 shadow-card sm:p-5",
    tooltip ? "overflow-visible" : "overflow-hidden",
    interactive &&
      "w-full text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60",
    className,
  );

  const content = (
    <>
      <div className="relative flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="min-w-0 break-words text-sm font-semibold text-muted-foreground">
              {label}
            </p>
            {tooltip ? <InfoTooltip label={label} text={tooltip} /> : null}
          </div>
          {subtitle != null ? (
            <p className="mt-0.5 text-xs font-medium text-muted-foreground">
              {subtitle}
            </p>
          ) : null}
        </div>
        {icon ? (
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary"
          >
            {icon}
          </span>
        ) : null}
      </div>
      {loading ? (
        <LoadingSkeleton className="mt-4 h-10 w-2/3" label={`Loading ${label}`} />
      ) : (
        <p className="mt-3 min-w-0 break-words text-2xl font-black tracking-tight text-primary sm:text-3xl">
          {value ?? "—"}
        </p>
      )}
      {!loading && supportingMetric != null ? (
        <p className="mt-3 break-words text-sm text-muted-foreground">
          {supportingMetric}
        </p>
      ) : null}
      {!loading && trend ? (
        <p
          className={cn(
            "mt-3 text-sm font-semibold",
            trend.direction === "up" && "text-success",
            trend.direction === "down" && "text-destructive",
            trend.direction === "neutral" && "text-muted-foreground",
          )}
        >
          <span className="sr-only">Trend {trend.direction}: </span>
          {trend.label}
        </p>
      ) : null}
    </>
  );

  if (interactive) {
    return (
      <button
        type="button"
        className={sharedClassName}
        aria-label={label}
        onClick={onClick}
        disabled={disabled || loading}
      >
        {content}
      </button>
    );
  }

  return (
    <section className={sharedClassName} aria-label={label}>
      {content}
    </section>
  );
}

export {SummaryCard, type SummaryCardProps};
