/** Formats a stored local clock time without changing its date or timezone. */
export function formatEventTime(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/u.exec(value.trim());
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return "";
  return `${hour % 12 || 12}:${match[2]} ${hour >= 12 ? "PM" : "AM"}`;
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
