import {scheduledEventStart} from "../payments/canonical-balance-timing.js";
import {frozenBookingPolicyTimingV3} from "./booking-policy-v3.js";
import {parseCateringServiceTier} from "./catering-schedule.js";

/** Historical Drop-Off bookings created before end-time collection used drop-off start as point time. */
export function isHistoricalDropOffWithoutEndTime(
  request: Readonly<Record<string, unknown>>,
): boolean {
  return (
    parseCateringServiceTier(request.serviceTier) === "drop_off" &&
    (request.eventEndTime == null || request.eventEndTime === "")
  );
}

/** Existing booking calendar/clock snapshots remain unchanged. Overnight services retain their existing next-day convention. */
export function trustedScheduledEventEnd(request: Readonly<Record<string, unknown>>, parent?: Readonly<Record<string, unknown>>): Date {
  const date = (request.eventDate as {toDate?: () => Date} | null)?.toDate?.();
  if (!(date instanceof Date)) throw new Error("Scheduled event date is unavailable.");
  const start = scheduledEventStart(date, request.eventTime);
  const dropOffPointTime = isHistoricalDropOffWithoutEndTime(request);
  let end = dropOffPointTime
    ? start
    : scheduledEventStart(date, request.eventEndTime);
  if (!dropOffPointTime && end <= start) end = new Date(end.getTime() + 86_400_000);
  if (request.remainingBalanceTimingSchemaVersion === 3 && frozenBookingPolicyTimingV3(request).eventStartAt.getTime() !== start.getTime()) {
    throw new Error("Scheduled event start evidence disagrees.");
  }
  if (parent) {
    const isMultiProviderRescheduled =
      Array.isArray(parent.providerRequestIds) &&
      parent.providerRequestIds.length > 1 &&
      typeof request.lastRescheduleRequestId === "string" &&
      request.lastRescheduleRequestId.trim().length > 0;
    if (!isMultiProviderRescheduled) {
      const parentDate = (parent.eventDate as {toDate?: () => Date} | null)?.toDate?.();
      const endMatches = dropOffPointTime
        ? parent.eventEndTime == null || parent.eventEndTime === ""
        : parent.eventEndTime === request.eventEndTime;
      if (!(parentDate instanceof Date) || parentDate.getTime() !== date.getTime() ||
        parent.eventTime !== request.eventTime || !endMatches) {
        throw new Error("Scheduled event evidence disagrees with the main event.");
      }
    }
  }
  return end;
}

export function automaticCompletionAt(request: Readonly<Record<string, unknown>>): Date {
  return new Date(trustedScheduledEventEnd(request).getTime() + 24 * 3_600_000);
}
