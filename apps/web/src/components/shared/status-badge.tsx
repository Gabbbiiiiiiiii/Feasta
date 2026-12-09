import {Badge, type BadgeProps} from "@/components/ui/badge";
import {cn} from "@/lib/utils";

type StatusTone = NonNullable<BadgeProps["tone"]>;

const toneBorderClasses: Record<StatusTone, string> = {
  neutral: "border-border",
  success: "border-success/25",
  warning: "border-warning/25",
  destructive: "border-destructive/25",
  info: "border-info/25",
};

const statusMap: Record<string, {label: string; tone: StatusTone}> = {
  draft: {label: "Draft", tone: "neutral"},
  published: {label: "Published", tone: "success"},
  archived: {label: "Archived", tone: "neutral"},
  pending: {label: "Pending", tone: "warning"},
  pending_provider_approval: {label: "Awaiting provider", tone: "warning"},
  needs_provider_replacement: {label: "Provider rejected", tone: "destructive"},
  verified: {label: "Verified", tone: "success"},
  missing: {label: "Not uploaded", tone: "neutral"},
  submitted: {label: "Submitted", tone: "info"},
  under_review: {label: "Under review", tone: "info"},
  resubmission_required: {label: "Resubmission required", tone: "warning"},
  approved: {label: "Approved", tone: "success"},
  accepted: {label: "Accepted", tone: "success"},
  confirmed: {label: "Confirmed", tone: "success"},
  completed: {label: "Completed", tone: "success"},
  paid: {label: "Paid", tone: "success"},
  processing: {label: "Processing", tone: "info"},
  payment_processing: {label: "Payment processing", tone: "info"},
  waiting_for_down_payment: {label: "Awaiting payment", tone: "warning"},
  waiting_payment: {label: "Waiting for payment", tone: "warning"},
  in_progress: {label: "In progress", tone: "info"},
  partially_paid: {label: "Partially paid", tone: "warning"},
  rejected: {label: "Rejected", tone: "destructive"},
  failed: {label: "Failed", tone: "destructive"},
  suspended: {label: "Suspended", tone: "destructive"},
  cancelled: {label: "Cancelled", tone: "destructive"},
  expired: {label: "Expired", tone: "neutral"},
  refunded: {label: "Refunded", tone: "info"},
  resolved: {label: "Resolved", tone: "success"},
  escalated: {label: "Escalated", tone: "destructive"},
  closed: {label: "Closed", tone: "success"},
};

function humanize(status: string) {
  const normalized = status.trim().toLowerCase().replaceAll("-", "_");
  if (!normalized) return "Unknown";
  return normalized
    .split("_")
    .filter(Boolean)
    .map((part) => `${part[0].toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  const normalized = status.trim().toLowerCase().replaceAll("-", "_");
  const presentation = statusMap[normalized] ?? {
    label: humanize(normalized),
    tone: "neutral" as const,
  };
  const visibleLabel = label ?? presentation.label;
  return (
    <Badge
      tone={presentation.tone}
      shape="rounded"
      size="compact"
      title={visibleLabel}
      aria-label={`Status: ${visibleLabel}`}
      className={cn(
        "whitespace-nowrap",
        toneBorderClasses[presentation.tone],
        className,
      )}
    >
      {visibleLabel}
    </Badge>
  );
}

export {StatusBadge, humanize};
