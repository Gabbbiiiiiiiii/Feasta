import {PAYMENT_STATUSES} from "@feasta/shared-types";

import {
  computeRetentionExpiry,
  formatManilaDateLabel,
  isShorterThanDefaultRetention,
  resolveArchiveRetentionStatus,
  type ArchiveRetentionEvaluation,
  type ComputedArchiveRetention,
} from "@/lib/admin/reports/admin-report-archive-policy";
import type {ProviderPaymentFilter} from "@/lib/provider/payments/provider-payment-types";

import {
  DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
  type ProviderPaymentsReportFilters,
} from "./provider-payments-report-types";
import {
  ARCHIVABLE_PROVIDER_REPORT_MODULE_LABELS,
  isArchivableProviderReportModule,
  type ArchivableProviderReportModuleId,
  type ProviderReportArchiveRetentionInput,
} from "./provider-report-archive-types";
import {
  normalizeProviderDatePreset,
  normalizeProviderIsoDate,
  validateProviderDateFilter,
} from "./provider-report-dates";

export {
  computeRetentionExpiry,
  formatManilaDateLabel,
  isShorterThanDefaultRetention,
  resolveArchiveRetentionStatus,
  type ArchiveRetentionEvaluation,
  type ComputedArchiveRetention,
};

export type ValidatedProviderArchiveCreateInput = {
  module: ArchivableProviderReportModuleId;
  filters: ProviderPaymentsReportFilters;
  title: string;
  notes: string;
  retention: ProviderReportArchiveRetentionInput;
  computedRetention: ComputedArchiveRetention;
};

export function defaultProviderArchiveTitle(
  periodLabel: string,
  module: ArchivableProviderReportModuleId = "payments",
): string {
  return `${ARCHIVABLE_PROVIDER_REPORT_MODULE_LABELS[module]} — ${periodLabel}`.slice(
    0,
    140,
  );
}

export function validateCreateProviderArchiveInput(
  raw: unknown,
  now: Date = new Date(),
): ValidatedProviderArchiveCreateInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid archive request.");
  }

  const input = raw as Record<string, unknown>;
  const moduleId = input.module === undefined ? "payments" : input.module;
  if (!isArchivableProviderReportModule(moduleId)) {
    throw new Error("Only the Payments Report can be archived.");
  }

  if (
    !input.filters ||
    typeof input.filters !== "object" ||
    Array.isArray(input.filters)
  ) {
    throw new Error("Report filters are required to archive a report.");
  }

  if (
    !input.retention ||
    typeof input.retention !== "object" ||
    Array.isArray(input.retention)
  ) {
    throw new Error("Choose a retention period before archiving.");
  }

  const rawFilters = input.filters as Record<string, unknown>;
  const datePreset = normalizeProviderDatePreset(
    rawFilters.datePreset ?? DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS.datePreset,
  );
  const status: ProviderPaymentFilter =
    rawFilters.status === "all" ||
    (typeof rawFilters.status === "string" &&
      (PAYMENT_STATUSES as readonly string[]).includes(rawFilters.status))
      ? (rawFilters.status as ProviderPaymentFilter)
      : "all";

  const filters: ProviderPaymentsReportFilters = {
    datePreset,
    startDate:
      datePreset === "custom"
        ? normalizeProviderIsoDate(rawFilters.startDate)
        : null,
    endDate:
      datePreset === "custom"
        ? normalizeProviderIsoDate(rawFilters.endDate)
        : null,
    status,
  };

  const dateValidationError = validateProviderDateFilter(filters);
  if (dateValidationError) {
    throw new Error(dateValidationError);
  }

  const rawTitle =
    typeof input.title === "string"
      ? input.title.trim().replace(/\s+/gu, " ")
      : "";
  if (rawTitle && (rawTitle.length < 3 || rawTitle.length > 140)) {
    throw new Error("Archive title must be between 3 and 140 characters.");
  }

  const rawNotes = typeof input.notes === "string" ? input.notes.trim() : "";
  if (rawNotes.length > 300) {
    throw new Error("Archive notes must be 300 characters or fewer.");
  }

  const retentionRecord = input.retention as Record<string, unknown>;
  const retention: ProviderReportArchiveRetentionInput =
    retentionRecord.mode === "custom_date"
      ? {
          mode: "custom_date",
          retainUntilDate:
            typeof retentionRecord.retainUntilDate === "string"
              ? retentionRecord.retainUntilDate
              : "",
        }
      : {
          mode: "preset_years",
          years:
            typeof retentionRecord.years === "number"
              ? retentionRecord.years
              : Number.NaN,
        };

  const computedRetention = computeRetentionExpiry(now, retention);

  return {
    module: moduleId,
    filters,
    title: rawTitle,
    notes: rawNotes,
    retention,
    computedRetention,
  };
}
