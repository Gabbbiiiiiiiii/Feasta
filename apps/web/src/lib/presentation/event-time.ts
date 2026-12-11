export type TwelveHourClock = {
  hour12: number;
  minute: number;
  period: "AM" | "PM";
};

/** Parses a stored 24-hour clock string ("HH:MM") into 12-hour standard time parts. */
export function parseTwentyFourHourToTwelveHour(
  value: string | null | undefined,
): TwelveHourClock | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/u.exec(value.trim());
  if (!match) return null;
  const hour24 = Number(match[1]);
  const minute = Number(match[2]);
  if (hour24 > 23 || minute > 59) return null;
  return {
    hour12: hour24 % 12 || 12,
    minute,
    period: hour24 >= 12 ? "PM" : "AM",
  };
}

/** Converts 12-hour standard time parts into canonical 24-hour "HH:MM" storage format. */
export function formatTwelveHourToTwentyFourHour(clock: TwelveHourClock): string {
  const normalizedHour = Math.min(12, Math.max(1, Math.trunc(clock.hour12)));
  const normalizedMinute = Math.min(59, Math.max(0, Math.trunc(clock.minute)));
  let hour24 = normalizedHour % 12;
  if (clock.period === "PM") {
    hour24 += 12;
  }
  return `${String(hour24).padStart(2, "0")}:${String(normalizedMinute).padStart(2, "0")}`;
}

/** Formats a stored local clock time without changing its date or timezone. */
export function formatEventTime(value: string | null | undefined): string {
  const parts = parseTwentyFourHourToTwelveHour(value);
  if (!parts) return "";
  return `${parts.hour12}:${String(parts.minute).padStart(2, "0")} ${parts.period}`;
}

/** Formats a stored Manila clock time with explicit 12-hour Philippine Standard Time suffix. */
export function formatManilaTime(value: string | null | undefined): string {
  const formatted = formatEventTime(value);
  return formatted ? `${formatted} PHT` : "";
}

/**
 * Formats a stored local start/end clock window as a complete range (e.g. "3:48 PM–4:48 PM").
 * Falls back to the start time when end is missing, invalid, or identical to start.
 */
export function formatEventTimeRange(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): string {
  const start = formatEventTime(startTime);
  if (!start) return "";
  const end = formatEventTime(endTime);
  if (!end || end === start) return start;
  return `${start}–${end}`;
}

/** Formats a stored Manila start/end window in 12-hour standard time with PHT suffix. */
export function formatManilaTimeRange(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): string {
  const range = formatEventTimeRange(startTime, endTime);
  return range ? `${range} PHT` : "";
}
