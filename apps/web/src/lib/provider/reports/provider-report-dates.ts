export const PROVIDER_REPORT_RECORD_LIMIT = 5_000;

export const PROVIDER_REPORT_RECORD_LIMIT_HINT =
  "This report reads at most 5,000 source records. Prefer a narrower date range; All time can hit the limit as volume grows.";

export type ProviderReportDatePreset =
  | "all_time"
  | "today"
  | "last_7_days"
  | "last_30_days"
  | "last_3_months"
  | "this_year"
  | "custom";

export const PROVIDER_REPORT_DATE_PRESETS: readonly (readonly [
  ProviderReportDatePreset,
  string,
])[] = [
  ["all_time", "All time"],
  ["today", "Today"],
  ["last_7_days", "Last 7 days"],
  ["last_30_days", "Last 30 days"],
  ["last_3_months", "Last 3 calendar months"],
  ["this_year", "This year"],
  ["custom", "Custom dates"],
];

export type ProviderReportDateFilter = {
  datePreset: ProviderReportDatePreset;
  startDate: string | null;
  endDate: string | null;
};

export const DEFAULT_PROVIDER_REPORT_DATE_FILTER: ProviderReportDateFilter = {
  datePreset: "all_time",
  startDate: null,
  endDate: null,
};

export type ResolvedProviderDateWindow = {
  start: Date | null;
  endExclusive: Date | null;
  startIsoDay: string | null;
  endIsoDay: string | null;
  label: string;
};

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CUSTOM_DAYS = 366;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

const VALID_PRESETS = new Set<ProviderReportDatePreset>(
  PROVIDER_REPORT_DATE_PRESETS.map(([value]) => value),
);

const manilaDateFormatter = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "Asia/Manila",
});

export function normalizeProviderDatePreset(
  raw: unknown,
): ProviderReportDatePreset {
  if (typeof raw === "string" && VALID_PRESETS.has(raw as ProviderReportDatePreset)) {
    return raw as ProviderReportDatePreset;
  }
  return "all_time";
}

export function normalizeProviderIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = ISO_DATE.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

export function parseProviderDateFilterFromParams(params: {
  preset?: string;
  startDate?: string;
  endDate?: string;
  dateFrom?: string;
  dateTo?: string;
}): ProviderReportDateFilter {
  const startDate = normalizeProviderIsoDate(params.startDate ?? params.dateFrom);
  const endDate = normalizeProviderIsoDate(params.endDate ?? params.dateTo);
  const rawPreset = params.preset
    ? normalizeProviderDatePreset(params.preset)
    : startDate || endDate
      ? "custom"
      : "all_time";

  if (rawPreset !== "custom") {
    return {
      datePreset: rawPreset,
      startDate: null,
      endDate: null,
    };
  }

  if (startDate && endDate && startDate > endDate) {
    return DEFAULT_PROVIDER_REPORT_DATE_FILTER;
  }

  if (!startDate && !endDate) {
    return DEFAULT_PROVIDER_REPORT_DATE_FILTER;
  }

  return {
    datePreset: "custom",
    startDate,
    endDate,
  };
}

export function validateProviderDateFilter(
  filter: ProviderReportDateFilter,
): string | null {
  if (filter.datePreset !== "custom") return null;

  const startDate = normalizeProviderIsoDate(filter.startDate);
  const endDate = normalizeProviderIsoDate(filter.endDate);

  if (!startDate && !endDate) {
    return "Choose a start date, an end date, or both for a custom date range.";
  }

  if (filter.startDate && !startDate) {
    return "Enter a valid start date.";
  }

  if (filter.endDate && !endDate) {
    return "Enter a valid end date.";
  }

  if (startDate && endDate) {
    if (startDate > endDate) {
      return "Start date cannot be later than end date.";
    }

    const startParsed = parseIsoParts(startDate)!;
    const endParsed = parseIsoParts(endDate)!;
    const startMs = manilaMidnight(
      startParsed.year,
      startParsed.month,
      startParsed.day,
    ).getTime();
    const endExclusiveMs =
      manilaMidnight(endParsed.year, endParsed.month, endParsed.day).getTime() +
      DAY_MS;
    const days = Math.round((endExclusiveMs - startMs) / DAY_MS);
    if (days > MAX_CUSTOM_DAYS) {
      return "Custom date ranges are limited to 366 days.";
    }
  }

  return null;
}

export function resolveProviderReportDateWindow(
  input: Partial<ProviderReportDateFilter> = {},
  now = new Date(),
): ResolvedProviderDateWindow {
  const datePreset = normalizeProviderDatePreset(input.datePreset);
  if (datePreset === "all_time") {
    return {
      start: null,
      endExclusive: null,
      startIsoDay: null,
      endIsoDay: null,
      label: "All time",
    };
  }

  const manila = manilaParts(now);
  const startOfToday = manilaMidnight(manila.year, manila.month, manila.day);
  const endOfTodayExclusive = new Date(startOfToday.getTime() + DAY_MS);
  const todayIso = isoDayFromParts(manila.year, manila.month, manila.day);

  if (datePreset === "today") {
    return {
      start: startOfToday,
      endExclusive: endOfTodayExclusive,
      startIsoDay: todayIso,
      endIsoDay: todayIso,
      label: manilaDateFormatter.format(startOfToday),
    };
  }

  if (datePreset === "last_7_days") {
    const start = new Date(endOfTodayExclusive.getTime() - 7 * DAY_MS);
    const startParts = manilaParts(start);
    return {
      start,
      endExclusive: endOfTodayExclusive,
      startIsoDay: isoDayFromParts(
        startParts.year,
        startParts.month,
        startParts.day,
      ),
      endIsoDay: todayIso,
      label: `${manilaDateFormatter.format(start)} – ${manilaDateFormatter.format(startOfToday)}`,
    };
  }

  if (datePreset === "last_30_days") {
    const start = new Date(endOfTodayExclusive.getTime() - 30 * DAY_MS);
    const startParts = manilaParts(start);
    return {
      start,
      endExclusive: endOfTodayExclusive,
      startIsoDay: isoDayFromParts(
        startParts.year,
        startParts.month,
        startParts.day,
      ),
      endIsoDay: todayIso,
      label: `${manilaDateFormatter.format(start)} – ${manilaDateFormatter.format(startOfToday)}`,
    };
  }

  if (datePreset === "last_3_months") {
    const start = manilaMidnight(manila.year, manila.month - 2, 1);
    const startParts = manilaParts(start);
    return {
      start,
      endExclusive: endOfTodayExclusive,
      startIsoDay: isoDayFromParts(
        startParts.year,
        startParts.month,
        startParts.day,
      ),
      endIsoDay: todayIso,
      label: `${manilaDateFormatter.format(start)} – ${manilaDateFormatter.format(startOfToday)}`,
    };
  }

  if (datePreset === "this_year") {
    const start = manilaMidnight(manila.year, 0, 1);
    return {
      start,
      endExclusive: endOfTodayExclusive,
      startIsoDay: isoDayFromParts(manila.year, 0, 1),
      endIsoDay: todayIso,
      label: `${manilaDateFormatter.format(start)} – ${manilaDateFormatter.format(startOfToday)}`,
    };
  }

  const normalizedFilter: ProviderReportDateFilter = {
    datePreset: "custom",
    startDate: normalizeProviderIsoDate(input.startDate),
    endDate: normalizeProviderIsoDate(input.endDate),
  };
  const validationError = validateProviderDateFilter(normalizedFilter);
  if (validationError) {
    throw new Error(validationError);
  }

  const startParsed = normalizedFilter.startDate
    ? parseIsoParts(normalizedFilter.startDate)
    : null;
  const endParsed = normalizedFilter.endDate
    ? parseIsoParts(normalizedFilter.endDate)
    : null;

  const start = startParsed
    ? manilaMidnight(startParsed.year, startParsed.month, startParsed.day)
    : null;
  const endInclusive = endParsed
    ? manilaMidnight(endParsed.year, endParsed.month, endParsed.day)
    : null;
  const endExclusive = endInclusive
    ? new Date(endInclusive.getTime() + DAY_MS)
    : null;

  const label =
    start && endInclusive
      ? `${manilaDateFormatter.format(start)} – ${manilaDateFormatter.format(endInclusive)}`
      : start
        ? `From ${manilaDateFormatter.format(start)}`
        : endInclusive
          ? `Through ${manilaDateFormatter.format(endInclusive)}`
          : "All time";

  return {
    start,
    endExclusive,
    startIsoDay: normalizedFilter.startDate,
    endIsoDay: normalizedFilter.endDate,
    label,
  };
}

export function isTimestampInProviderDateWindow(
  date: Date | null,
  window: ResolvedProviderDateWindow,
): boolean {
  if (!window.start && !window.endExclusive) return true;
  if (!date) return false;
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return false;
  if (window.start && ms < window.start.getTime()) return false;
  if (window.endExclusive && ms >= window.endExclusive.getTime()) return false;
  return true;
}

export function toManilaIsoDay(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string" && ISO_DATE.test(value.trim())) {
    return value.trim();
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const parts = manilaParts(date);
  return isoDayFromParts(parts.year, parts.month, parts.day);
}

export function isManilaDayInProviderDateWindow(
  value: Date | string | null | undefined,
  window: ResolvedProviderDateWindow,
): boolean {
  if (!window.startIsoDay && !window.endIsoDay) return true;
  const day = toManilaIsoDay(value);
  if (!day) return false;
  if (window.startIsoDay && day < window.startIsoDay) return false;
  if (window.endIsoDay && day > window.endIsoDay) return false;
  return true;
}

function manilaParts(date: Date) {
  const shifted = new Date(date.getTime() + MANILA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
  };
}

function manilaMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - MANILA_OFFSET_MS);
}

function parseIsoParts(value: string) {
  const match = ISO_DATE.exec(value.trim());
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
}

function isoDayFromParts(year: number, monthZeroBased: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthZeroBased + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
