"use client";

import {
  formatTwelveHourToTwentyFourHour,
  parseTwentyFourHourToTwelveHour,
} from "@/lib/presentation/event-time";

type ManilaTimeSelectProps = {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (next24HourValue: string) => void;
};

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const MINUTES_60 = Array.from({length: 60}, (_, index) => index);

/**
 * Guaranteed 12-hour standard Manila time (AM/PM) selector.
 * Emits canonical 24-hour "HH:MM" strings for backend storage while never
 * displaying military time regardless of browser or OS locale settings.
 */
export function ManilaTimeSelect({
  id,
  label,
  value,
  disabled = false,
  onChange,
}: ManilaTimeSelectProps) {
  const parsed = parseTwentyFourHourToTwelveHour(value);

  const updatePart = (patch: {
    hour12?: number;
    minute?: number;
    period?: "AM" | "PM";
  }) => {
    const nextHour = patch.hour12 ?? parsed?.hour12 ?? 12;
    const nextMinute = patch.minute ?? parsed?.minute ?? 0;
    const nextPeriod = patch.period ?? parsed?.period ?? "PM";
    onChange(
      formatTwelveHourToTwentyFourHour({
        hour12: nextHour,
        minute: nextMinute,
        period: nextPeriod,
      }),
    );
  };

  const selectClassName =
    "min-h-11 rounded-lg border border-input bg-card px-2 py-2 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div
      role="group"
      aria-label={`${label} (Manila time)`}
      className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5"
    >
      <select
        id={id}
        aria-label={`${label} hour`}
        value={parsed ? String(parsed.hour12) : ""}
        disabled={disabled}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          if (!raw) {
            onChange("");
            return;
          }
          updatePart({hour12: Number(raw)});
        }}
        className={selectClassName}
      >
        {!parsed ? <option value="">Hr</option> : null}
        {HOURS_12.map((hour) => (
          <option key={hour} value={String(hour)}>
            {hour}
          </option>
        ))}
      </select>

      <span aria-hidden="true" className="text-sm font-bold text-muted-foreground">
        :
      </span>

      <select
        aria-label={`${label} minute`}
        value={parsed ? String(parsed.minute) : ""}
        disabled={disabled}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          if (!raw) {
            onChange("");
            return;
          }
          updatePart({minute: Number(raw)});
        }}
        className={selectClassName}
      >
        {!parsed ? <option value="">Min</option> : null}
        {MINUTES_60.map((minute) => {
          const padded = String(minute).padStart(2, "0");
          return (
            <option key={minute} value={String(minute)}>
              {padded}
            </option>
          );
        })}
      </select>

      <select
        aria-label={`${label} AM or PM`}
        value={parsed ? parsed.period : ""}
        disabled={disabled}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          if (raw !== "AM" && raw !== "PM") {
            onChange("");
            return;
          }
          updatePart({period: raw});
        }}
        className={selectClassName}
      >
        {!parsed ? <option value="">AM/PM</option> : null}
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
}
