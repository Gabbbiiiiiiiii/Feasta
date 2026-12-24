"use client";
import {BookingLifecycleStatus, BookingLifecycleText} from "@/components/shared/booking-lifecycle-status";


import {CalendarDays, Eye, PackageOpen, Users} from "lucide-react";

import {
  bookingNextStep,
  bookingStatusLabel,
  boundedText,
  formatBookingDate,
  formatBookingTimeRange,
  formatCount,
  formatCurrency,
  providerResponseSummary,
} from "@/components/customer/bookings/booking-formatters";
import {Button} from "@/components/ui/button";
import type {CustomerBooking} from "@/lib/customer/bookings/customer-booking-types";

type CustomerBookingMobileCardProps = {
  booking: CustomerBooking;
  onView: (booking: CustomerBooking) => void;
  loading?: boolean;
};

function CustomerBookingMobileCard({
  booking,
  onView,
  loading = false,
}: CustomerBookingMobileCardProps) {
  return (
    <article className="grid min-w-0 gap-3 overflow-hidden rounded-card border border-border bg-card p-3.5 shadow-none sm:p-4">
      <div className="flex min-w-0 items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="break-words text-sm font-bold text-primary-strong">
            {boundedText(booking.bookingCode, "Booking", 80)}
          </p>
          <h2 className="mt-0.5 break-words text-base font-black tracking-tight sm:text-lg">
            {boundedText(booking.eventType, "Unspecified event", 100)}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatCount(booking.providerRequestCount)} provider {booking.providerRequestCount === 1 ? "request" : "requests"}
          </p>
        </div>
        <div className="shrink-0">
          <BookingLifecycleStatus status={booking.status} evidence={booking.lifecycle} label={bookingStatusLabel(booking.status)}
          />
        </div>
      </div>

      <dl className="grid gap-2.5 rounded-xl bg-muted/35 p-3 text-sm">
        <div className="flex min-w-0 items-start gap-3">
          <CalendarDays aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <dt className="sr-only">Event schedule</dt>
          <dd className="min-w-0 break-words">
            {formatBookingDate(booking.eventDate)} · {formatBookingTimeRange(booking.eventTime, booking.eventEndTime)}
          </dd>
        </div>
        <div className="flex min-w-0 items-start gap-3">
          <PackageOpen aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <dt className="sr-only">Provider responses</dt>
          <dd className="min-w-0 break-words">
            {providerResponseSummary(booking)}
          </dd>
        </div>
        <div className="flex min-w-0 items-start gap-3">
          <Users aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <dt className="sr-only">Guest count</dt>
          <dd>{formatCount(booking.guestCount)} guests</dd>
        </div>
      </dl>

      <div className="border-t border-border pt-3">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p className="text-xs font-semibold text-muted-foreground">Estimated event total</p>
          <p className="min-w-0 break-words [overflow-wrap:anywhere] font-black tabular-nums">{formatCurrency(booking.estimatedEventTotal)}</p>
        </div>
      </div>

      <div className="rounded-xl border border-primary/15 bg-primary-tint p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-primary-strong">
          Next step
        </p>
        <p className="mt-1 text-sm leading-5 text-foreground">
          <BookingLifecycleText status={booking.status} evidence={booking.lifecycle} description>{bookingNextStep(booking)}</BookingLifecycleText>
        </p>
      </div>

      <Button
        variant="secondary"
        size="compact"
        fullWidth
        disabled={loading}
        onClick={() => onView(booking)}
        aria-label={`View booking ${boundedText(booking.bookingCode, "details", 80)}`}
      >
        <Eye aria-hidden="true" className="size-4" />
        View details
      </Button>
    </article>
  );
}

export {CustomerBookingMobileCard, type CustomerBookingMobileCardProps};
