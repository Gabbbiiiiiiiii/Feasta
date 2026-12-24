"use client";

import {type FormEvent, useState, useTransition} from "react";

import {updateAdminReportRetentionPolicyAction} from "@/app/admin/settings/actions";
import {Button} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {Textarea} from "@/components/ui/textarea";
import {
  MAX_REVENUE_REPORT_RETENTION_YEARS,
  MIN_REVENUE_REPORT_RETENTION_YEARS,
  validateAdminReportRetentionPolicyUpdate,
  type AdminReportRetentionPolicySettings,
} from "@/lib/admin/settings/admin-report-retention-policy-types";

const YEAR_OPTIONS = Array.from(
  {
    length:
      MAX_REVENUE_REPORT_RETENTION_YEARS -
      MIN_REVENUE_REPORT_RETENTION_YEARS +
      1,
  },
  (_, index) => MIN_REVENUE_REPORT_RETENTION_YEARS + index,
);

export function AdminReportRetentionPolicyClient({
  initialSettings,
}: {
  initialSettings: AdminReportRetentionPolicySettings;
}) {
  const [saved, setSaved] = useState(initialSettings);
  const [years, setYears] = useState(initialSettings.defaultRetentionYears);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const reasonValid = reason.trim().length >= 10 && reason.trim().length <= 1000;

  function restore(settings: AdminReportRetentionPolicySettings) {
    setYears(settings.defaultRetentionYears);
    setReason("");
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    setSuccess(null);
    setError(null);

    if (!reasonValid) {
      setError(
        "Enter an internal administrative reason of 10 to 1000 characters.",
      );
      return;
    }

    const input = {
      defaultRetentionYears: years,
      internalReason: reason.trim(),
    };

    try {
      validateAdminReportRetentionPolicyUpdate(input);
    } catch (validationError) {
      setError(
        validationError instanceof Error
          ? validationError.message
          : "Choose a valid retention period.",
      );
      return;
    }

    startTransition(async () => {
      try {
        const result = await updateAdminReportRetentionPolicyAction(input);
        setSaved(result.settings);
        restore(result.settings);
        setSuccess(
          result.changed
            ? `Default revenue report retention updated to ${result.settings.defaultRetentionYears} ${result.settings.defaultRetentionYears === 1 ? "year" : "years"}.`
            : "No retention policy changes were required.",
        );
      } catch (err) {
        setError(
          err instanceof Error && err.message.trim()
            ? err.message
            : "The retention policy could not be updated. Please try again.",
        );
      }
    });
  }

  return (
    <section
      aria-labelledby="report-retention-policy-heading"
      className="rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
    >
      <h2
        id="report-retention-policy-heading"
        className="text-xl font-bold text-foreground"
      >
        Revenue report retention policy
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Sets the default retention lock for newly archived revenue reports
        (Total Revenue, FEASTA Service Fees, and Provider Subscriptions).
      </p>

      <div className="mt-4 rounded-lg border border-border bg-muted/30 p-4 text-sm leading-6">
        <p className="font-semibold text-foreground">Current saved policy</p>
        <p>
          Default archive retention:{" "}
          <span className="font-semibold">
            {saved.defaultRetentionYears}{" "}
            {saved.defaultRetentionYears === 1 ? "year" : "years"}
          </span>
        </p>
        <p className="text-muted-foreground">
          {saved.updatedAt
            ? `Last updated: ${new Intl.DateTimeFormat("en-PH", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Asia/Manila",
              }).format(new Date(saved.updatedAt))} (Asia/Manila)`
            : "Using platform default (3 years)."}
        </p>
      </div>

      <form onSubmit={submit} className="mt-6 grid gap-5" aria-busy={pending}>
        <div className="grid gap-2">
          <label
            htmlFor="report-retention-default-years"
            className="font-semibold text-foreground"
          >
            Default retention period
          </label>
          <Select
            id="report-retention-default-years"
            value={String(years)}
            disabled={pending}
            aria-describedby="report-retention-default-help"
            onChange={(event) => {
              const parsed = Number(event.currentTarget.value);
              if (Number.isInteger(parsed)) {
                setYears(parsed);
                setSuccess(null);
              }
            }}
          >
            {YEAR_OPTIONS.map((option) => (
              <option key={option} value={String(option)}>
                {option} {option === 1 ? "year" : "years"}
                {option === 3 ? " (Standard default)" : ""}
              </option>
            ))}
          </Select>
          <p
            id="report-retention-default-help"
            className="text-sm leading-6 text-muted-foreground"
          >
            Archived revenue reports stay protected from deletion until their
            retention date passes. Updating this default applies only to newly
            archived reports; existing archives keep their original retention
            date.
          </p>
        </div>

        <div className="grid gap-2">
          <label
            htmlFor="report-retention-internal-reason"
            className="font-semibold text-foreground"
          >
            Reason for change
          </label>
          <Textarea
            id="report-retention-internal-reason"
            value={reason}
            disabled={pending}
            required
            minLength={10}
            maxLength={1000}
            aria-describedby="report-retention-reason-help"
            onChange={(event) => setReason(event.target.value)}
          />
          <p
            id="report-retention-reason-help"
            className="text-sm text-muted-foreground"
          >
            Enter 10 to 1000 characters. This reason is recorded in the admin
            activity log.
          </p>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {success ? (
          <p role="status" className="text-sm text-success">
            {success}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={pending || !reasonValid}>
            {pending ? "Saving..." : "Save retention policy"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => {
              restore(saved);
              setError(null);
              setSuccess(null);
            }}
          >
            Discard changes
          </Button>
        </div>
      </form>
    </section>
  );
}
