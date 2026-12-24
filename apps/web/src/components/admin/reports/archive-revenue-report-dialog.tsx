"use client";

import {Archive, Lock} from "lucide-react";
import {type FormEvent, useMemo, useState} from "react";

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
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {maskSensitiveAmount} from "@/components/ui/sensitive-amount";
import {Textarea} from "@/components/ui/textarea";
import {
  computeRetentionExpiry,
  defaultArchiveTitle,
  isShorterThanDefaultRetention,
} from "@/lib/admin/reports/admin-report-archive-policy";
import {
  ARCHIVABLE_REPORT_MODULE_LABELS,
  type AdminReportArchiveRetentionInput,
  type ArchivableAdminReportPayload,
} from "@/lib/admin/reports/admin-report-archive-types";
import {
  DEFAULT_REVENUE_REPORT_RETENTION_YEARS,
  REVENUE_REPORT_RETENTION_PRESET_YEARS,
} from "@/lib/admin/settings/admin-report-retention-policy-types";

type RetentionChoice = "preset" | "custom_date";

type ArchiveRevenueReportDialogProps = {
  open: boolean;
  payload: ArchivableAdminReportPayload;
  filterSummary: string;
  defaultRetentionYears: number;
  amountsVisible: boolean;
  hasUnappliedFilterChanges?: boolean;
  submitting: boolean;
  error?: string | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: {
    title: string;
    notes: string;
    retention: AdminReportArchiveRetentionInput;
  }) => void;
};

function headlineInfo(payload: ArchivableAdminReportPayload): {
  label: string;
  formatted: string;
} {
  switch (payload.module) {
    case "total_revenue":
      return {
        label: "Total FEASTA revenue",
        formatted: payload.summary.totalRevenueFormatted,
      };
    case "service_fees":
      return {
        label: "Net FEASTA fees",
        formatted: payload.summary.netFeeFormatted,
      };
    case "subscriptions":
      return {
        label: "Subscription revenue",
        formatted: payload.summary.subscriptionRevenueFormatted,
      };
  }
}

export function ArchiveRevenueReportDialog(
  props: ArchiveRevenueReportDialogProps,
) {
  if (!props.open) return null;
  return (
    <ArchiveRevenueReportDialogContent
      key={`${props.payload.module}:${props.payload.periodLabel}:${props.defaultRetentionYears}`}
      {...props}
    />
  );
}

function ArchiveRevenueReportDialogContent({
  open,
  payload,
  filterSummary,
  defaultRetentionYears,
  amountsVisible,
  hasUnappliedFilterChanges = false,
  submitting,
  error,
  onOpenChange,
  onSubmit,
}: ArchiveRevenueReportDialogProps) {
  const safeDefaultYears =
    Number.isInteger(defaultRetentionYears) &&
    defaultRetentionYears >= 1 &&
    defaultRetentionYears <= 10
      ? defaultRetentionYears
      : DEFAULT_REVENUE_REPORT_RETENTION_YEARS;

  const presetOptions = useMemo(() => {
    const merged = new Set<number>([
      safeDefaultYears,
      ...REVENUE_REPORT_RETENTION_PRESET_YEARS,
    ]);
    return [...merged].sort((left, right) => left - right);
  }, [safeDefaultYears]);

  const initialTitle = useMemo(
    () => defaultArchiveTitle(payload.module, payload.periodLabel),
    [payload.module, payload.periodLabel],
  );

  const [title, setTitle] = useState(initialTitle);
  const [notes, setNotes] = useState("");
  const [retentionChoice, setRetentionChoice] =
    useState<RetentionChoice>("preset");
  const [selectedYears, setSelectedYears] = useState<number>(safeDefaultYears);
  const [customDate, setCustomDate] = useState<string>("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [previewNow] = useState<Date>(() => new Date());

  const retentionPreview = useMemo(() => {
    try {
      const input: AdminReportArchiveRetentionInput =
        retentionChoice === "custom_date"
          ? {mode: "custom_date", retainUntilDate: customDate}
          : {mode: "preset_years", years: selectedYears};
      const computed = computeRetentionExpiry(previewNow, input);
      const shorter = isShorterThanDefaultRetention(
        computed.retainUntil,
        previewNow,
        safeDefaultYears,
      );
      return {
        valid: true as const,
        computed,
        shorter,
        error: null,
      };
    } catch (previewError) {
      return {
        valid: false as const,
        computed: null,
        shorter: false,
        error:
          retentionChoice === "custom_date" && !customDate
            ? "Choose a retention end date."
            : previewError instanceof Error
              ? previewError.message
              : "Choose a valid retention period.",
      };
    }
  }, [customDate, previewNow, retentionChoice, safeDefaultYears, selectedYears]);

  const headline = headlineInfo(payload);
  const displayedHeadline = amountsVisible
    ? headline.formatted
    : maskSensitiveAmount("₱");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setLocalError(null);

    const trimmedTitle = title.trim().replace(/\s+/gu, " ");
    if (trimmedTitle.length < 3 || trimmedTitle.length > 140) {
      setLocalError("Enter an archive title between 3 and 140 characters.");
      return;
    }
    const trimmedNotes = notes.trim();
    if (trimmedNotes.length > 300) {
      setLocalError("Notes must be 300 characters or fewer.");
      return;
    }
    if (!retentionPreview.valid) {
      setLocalError(retentionPreview.error);
      return;
    }

    const retention: AdminReportArchiveRetentionInput =
      retentionChoice === "custom_date"
        ? {mode: "custom_date", retainUntilDate: customDate}
        : {mode: "preset_years", years: selectedYears};

    onSubmit({
      title: trimmedTitle,
      notes: trimmedNotes,
      retention,
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!submitting) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto"
        showCloseButton={!submitting}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Archive aria-hidden="true" className="size-5 text-primary" />
            <span>Archive revenue report</span>
          </DialogTitle>
          <DialogDescription>
            Save an immutable point-in-time snapshot of this revenue report with
            a retention lock. Live payment and ledger records are never modified
            or deleted.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="grid gap-4">
          <div className="rounded-xl border border-border bg-secondary/35 p-4 text-sm">
            <dl className="grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">
                  Report type
                </dt>
                <dd className="font-bold text-foreground">
                  {ARCHIVABLE_REPORT_MODULE_LABELS[payload.module]}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">
                  {headline.label}
                </dt>
                <dd className="font-bold tabular-nums text-primary-strong">
                  {displayedHeadline}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">
                  Loaded period
                </dt>
                <dd className="font-medium text-foreground">
                  {payload.periodLabel}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">
                  Records in snapshot
                </dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {new Intl.NumberFormat("en-PH").format(payload.rows.length)}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">{filterSummary}</p>
          </div>

          {hasUnappliedFilterChanges ? (
            <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs font-medium text-foreground">
              You have unapplied filter changes in the toolbar. Archiving uses
              the currently loaded period ({payload.periodLabel}). Apply filters
              first if you want a different period.
            </p>
          ) : null}

          {payload.rows.length === 0 ? (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              This loaded period currently has 0 revenue records. You can still
              archive it as a zero-activity period snapshot.
            </p>
          ) : null}

          <label className="grid gap-1.5 text-sm font-semibold text-foreground">
            <span>Archive title</span>
            <Input
              aria-label="Archive title"
              value={title}
              disabled={submitting}
              maxLength={140}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <div className="grid gap-3">
            <label className="grid gap-1.5 text-sm font-semibold text-foreground">
              <span>Retention period</span>
              <Select
                aria-label="Retention period"
                value={
                  retentionChoice === "custom_date"
                    ? "custom_date"
                    : String(selectedYears)
                }
                disabled={submitting}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === "custom_date") {
                    setRetentionChoice("custom_date");
                  } else {
                    const parsed = Number(value);
                    if (Number.isInteger(parsed)) {
                      setRetentionChoice("preset");
                      setSelectedYears(parsed);
                    }
                  }
                  setLocalError(null);
                }}
              >
                {presetOptions.map((years) => (
                  <option key={years} value={String(years)}>
                    {years} {years === 1 ? "year" : "years"}
                    {years === safeDefaultYears ? " (Platform default)" : ""}
                  </option>
                ))}
                <option value="custom_date">Custom retention date</option>
              </Select>
            </label>

            {retentionChoice === "custom_date" ? (
              <label className="grid gap-1.5 text-sm font-semibold text-foreground">
                <span>Retain until date (Asia/Manila)</span>
                <PhilippineDateInput
                  plain
                  aria-label="Retain until date"
                  value={customDate}
                  disabled={submitting}
                  onChange={(event) => {
                    setCustomDate(event.target.value);
                    setLocalError(null);
                  }}
                  displayClassName="left-3 right-10 text-sm"
                  className="min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                />
              </label>
            ) : null}

            <div className="flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-3 text-xs">
              <Lock
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-primary"
              />
              <div className="grid gap-1">
                {retentionPreview.valid ? (
                  <>
                    <p className="font-semibold text-foreground">
                      Eligible for deletion on{" "}
                      <span className="text-primary-strong">
                        {retentionPreview.computed.retainUntilLabel}
                      </span>{" "}
                      (Asia/Manila)
                    </p>
                    <p className="text-muted-foreground">
                      Permanent deletion stays locked until this date passes.
                      You can export Excel, CSV, PDF, or print this snapshot at
                      any time.
                    </p>
                    {retentionPreview.shorter ? (
                      <p className="font-medium text-warning-foreground">
                        Note: This date is shorter than the platform default of{" "}
                        {safeDefaultYears}{" "}
                        {safeDefaultYears === 1 ? "year" : "years"}.
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    {retentionPreview.error}
                  </p>
                )}
              </div>
            </div>
          </div>

          <label className="grid gap-1.5 text-sm font-semibold text-foreground">
            <span>Notes (optional)</span>
            <Textarea
              aria-label="Archive notes"
              value={notes}
              disabled={submitting}
              maxLength={300}
              rows={2}
              placeholder="e.g., Q4 2026 closeout for accounting review"
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>

          {localError || error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {localError ?? error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              loading={submitting}
              loadingLabel="Archiving report..."
            >
              Save archive
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
