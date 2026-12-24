import {
  ARCHIVABLE_REPORT_MODULE_LABELS,
  isArchivableAdminReportModule,
  type AdminReportArchiveRetentionInput,
  type AdminReportArchiveRetentionStatus,
  type ArchivableAdminReportModuleId,
  type CreateAdminReportArchiveInput,
} from "@/lib/admin/reports/admin-report-archive-types";
import {
  MAX_REVENUE_REPORT_RETENTION_YEARS,
  MIN_REVENUE_REPORT_RETENTION_YEARS,
} from "@/lib/admin/settings/admin-report-retention-policy-types";

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CUSTOM_RETENTION_YEARS = 15;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;

const manilaDateLabelFormatter = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "Asia/Manila",
});

type ManilaDateParts = {
  year: number;
  month: number; // 0-based
  day: number;
};

export type ComputedArchiveRetention = {
  retentionMode: "preset_years" | "custom_date";
  retentionYears: number | null;
  retainUntil: Date;
  retainUntilDateKey: string;
  retainUntilLabel: string;
};

export type ArchiveRetentionEvaluation = {
  status: AdminReportArchiveRetentionStatus;
  statusLabel: string;
  canDelete: boolean;
  daysUntilEligible: number;
};

export type ValidatedArchiveCreateInput = CreateAdminReportArchiveInput & {
  title: string;
  notes: string;
  computedRetention: ComputedArchiveRetention;
};

export function getManilaDateParts(date: Date): ManilaDateParts {
  const shifted = new Date(date.getTime() + MANILA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
  };
}

export function createManilaStartOfDay(parts: ManilaDateParts): Date {
  return new Date(
    Date.UTC(parts.year, parts.month, parts.day) - MANILA_OFFSET_MS,
  );
}

export function formatManilaDateKey(parts: ManilaDateParts): string {
  const year = String(parts.year).padStart(4, "0");
  const month = String(parts.month + 1).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatManilaDateLabel(date: Date): string {
  return manilaDateLabelFormatter.format(date);
}

export function parseManilaDateKey(
  value: string,
  fieldLabel = "retention date",
): ManilaDateParts {
  const trimmed = value.trim();
  const match = ISO_DATE_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(`Enter a valid ${fieldLabel} in YYYY-MM-DD format.`);
  }
  const parts: ManilaDateParts = {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
  const canonical = getManilaDateParts(createManilaStartOfDay(parts));
  if (
    canonical.year !== parts.year ||
    canonical.month !== parts.month ||
    canonical.day !== parts.day
  ) {
    throw new Error(`Enter a valid calendar ${fieldLabel}.`);
  }
  return parts;
}

export function shiftManilaCalendarYears(
  parts: ManilaDateParts,
  years: number,
): ManilaDateParts {
  const targetYear = parts.year + years;
  const lastDayOfMonth = new Date(
    Date.UTC(targetYear, parts.month + 1, 0),
  ).getUTCDate();
  return {
    year: targetYear,
    month: parts.month,
    day: Math.min(parts.day, lastDayOfMonth),
  };
}

export function computeRetentionExpiry(
  archivedAt: Date,
  retention: AdminReportArchiveRetentionInput,
): ComputedArchiveRetention {
  if (Number.isNaN(archivedAt.getTime())) {
    throw new Error("The archive timestamp is invalid.");
  }
  const todayManila = getManilaDateParts(archivedAt);

  if (retention.mode === "preset_years") {
    const years = retention.years;
    if (
      typeof years !== "number" ||
      !Number.isInteger(years) ||
      years < MIN_REVENUE_REPORT_RETENTION_YEARS ||
      years > MAX_REVENUE_REPORT_RETENTION_YEARS
    ) {
      throw new Error(
        `Retention period must be between ${MIN_REVENUE_REPORT_RETENTION_YEARS} and ${MAX_REVENUE_REPORT_RETENTION_YEARS} years.`,
      );
    }
    const targetParts = shiftManilaCalendarYears(todayManila, years);
    const retainUntil = createManilaStartOfDay(targetParts);
    return {
      retentionMode: "preset_years",
      retentionYears: years,
      retainUntil,
      retainUntilDateKey: formatManilaDateKey(targetParts),
      retainUntilLabel: formatManilaDateLabel(retainUntil),
    };
  }

  if (retention.mode === "custom_date") {
    const targetParts = parseManilaDateKey(
      retention.retainUntilDate,
      "retention date",
    );
    const retainUntil = createManilaStartOfDay(targetParts);
    const tomorrowManila = new Date(
      createManilaStartOfDay(todayManila).getTime() + DAY_MS,
    );
    const maxParts = shiftManilaCalendarYears(
      todayManila,
      MAX_CUSTOM_RETENTION_YEARS,
    );
    const maxRetainUntil = createManilaStartOfDay(maxParts);

    if (retainUntil.getTime() < tomorrowManila.getTime()) {
      throw new Error(
        "Choose a retention date after today (Asia/Manila).",
      );
    }
    if (retainUntil.getTime() > maxRetainUntil.getTime()) {
      throw new Error(
        `Custom retention dates cannot exceed ${MAX_CUSTOM_RETENTION_YEARS} years from today.`,
      );
    }

    return {
      retentionMode: "custom_date",
      retentionYears: null,
      retainUntil,
      retainUntilDateKey: formatManilaDateKey(targetParts),
      retainUntilLabel: formatManilaDateLabel(retainUntil),
    };
  }

  throw new Error("Choose a valid retention option.");
}

export function resolveArchiveRetentionStatus(
  retainUntil: Date,
  now: Date = new Date(),
): ArchiveRetentionEvaluation {
  const diffMs = retainUntil.getTime() - now.getTime();
  if (diffMs <= 0) {
    return {
      status: "eligible_for_deletion",
      statusLabel: "Eligible for deletion",
      canDelete: true,
      daysUntilEligible: 0,
    };
  }

  return {
    status: "protected",
    statusLabel: "Protected",
    canDelete: false,
    daysUntilEligible: Math.ceil(diffMs / DAY_MS),
  };
}

export function defaultArchiveTitle(
  module: ArchivableAdminReportModuleId,
  periodLabel: string,
): string {
  return `${ARCHIVABLE_REPORT_MODULE_LABELS[module]} — ${periodLabel}`.slice(
    0,
    140,
  );
}

export function validateCreateArchiveInput(
  raw: unknown,
  now: Date = new Date(),
): ValidatedArchiveCreateInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid archive request.");
  }
  const input = raw as Record<string, unknown>;
  if (!isArchivableAdminReportModule(input.module)) {
    throw new Error(
      "Only revenue reports (Total Revenue, FEASTA Service Fees, and Provider Subscriptions) can be archived.",
    );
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
  const retention: AdminReportArchiveRetentionInput =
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
    module: input.module,
    filters: input.filters as CreateAdminReportArchiveInput["filters"],
    title: rawTitle,
    notes: rawNotes,
    retention,
    computedRetention,
  } as ValidatedArchiveCreateInput;
}

export function isShorterThanDefaultRetention(
  retainUntil: Date,
  archivedAt: Date,
  defaultRetentionYears: number,
): boolean {
  const defaultExpiry = computeRetentionExpiry(archivedAt, {
    mode: "preset_years",
    years: defaultRetentionYears,
  });
  return retainUntil.getTime() < defaultExpiry.retainUntil.getTime();
}
