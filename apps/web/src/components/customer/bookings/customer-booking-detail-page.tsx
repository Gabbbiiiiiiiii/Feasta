import {BookingLifecycleStatus, BookingLifecycleText} from "@/components/shared/booking-lifecycle-status";
import {ArrowLeft, CalendarCheck2} from "lucide-react";
import Link from "next/link";

import {
  bookingStatusLabel,
  boundedText,
  formatBookingDate,
  formatBookingDateTime,
  formatBookingTimeRange,
} from "@/components/customer/bookings/booking-formatters";
import {
  bookingConfirmationPresentation,
} from "@/components/customer/bookings/customer-booking-confirmation";
import {CustomerBookingDetailContent} from "@/components/customer/bookings/customer-booking-detail-content";
import {CustomerBookingTimeline} from "@/components/customer/bookings/customer-booking-timeline";
import {PageHeading} from "@/components/layout/page-heading";
import {Button} from "@/components/ui/button";
import type {CustomerBookingDetailPageResult} from "@/lib/customer/bookings/customer-booking-types";
import {cn} from "@/lib/utils";
import {initialPaymentReminderDeadline} from "@/lib/customer/bookings/customer-booking-initial-payment-deadline";
import {formatInitialPaymentDeadline} from "./booking-formatters";

type CustomerBookingDetailPageProps = {
  result: CustomerBookingDetailPageResult;
};

function CustomerBookingDetailPage({result}: CustomerBookingDetailPageProps) {
  const {booking, providerRequests} = result.details;
  const confirmation = bookingConfirmationPresentation(
    booking,
    providerRequests,
  );
  const unpaidRequests = providerRequests.filter((request) =>
    request.status === "waiting_for_down_payment" && ["unpaid", "pending", "failed", "expired"].includes(request.paymentStatus),
  );
  const deadline = unpaidRequests.length === 1 ? initialPaymentReminderDeadline(unpaidRequests[0]) : null;

  return (
    <div className="mx-auto grid w-full max-w-[90rem] min-w-0 gap-4 sm:gap-5">
      <Button asChild variant="ghost" size="compact" className="w-fit max-w-full">
        <Link href="/customer/bookings">
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
          Back to bookings
        </Link>
      </Button>

      <PageHeading
        eyebrow="Your celebrations"
        title="Booking details"
        description={`Booking ${boundedText(booking.bookingCode, booking.id, 80)}`}
        className="pb-3 sm:pb-4 [&>div>h1]:text-2xl sm:[&>div>h1]:text-3xl lg:[&>div>h1]:text-4xl"
      />

      <section
        aria-labelledby="customer-booking-current-state-heading"
        className={cn(
          "min-w-0 overflow-hidden rounded-card border p-3.5 shadow-none sm:p-5",
          confirmation.tone === "success" &&
            "border-success/20 bg-success-subtle",
          confirmation.tone === "info" &&
            "border-info/20 bg-info-subtle",
          confirmation.tone === "warning" &&
            "border-warning/25 bg-warning-subtle",
          confirmation.tone === "neutral" &&
            "border-primary/15 bg-primary-tint",
        )}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground sm:size-10">
              <CalendarCheck2 aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-[0.6875rem] font-bold uppercase tracking-widest text-primary-strong">
                <BookingLifecycleText status={booking.status} evidence={booking.lifecycle}>{confirmation.eyebrow}</BookingLifecycleText>
              </p>
              <h2 id="customer-booking-current-state-heading" className="mt-0.5 break-words text-base font-black tracking-tight sm:text-lg">
                <BookingLifecycleText status={booking.status} evidence={booking.lifecycle}>{confirmation.title}</BookingLifecycleText>
              </h2>
              <p className="mt-1.5 max-w-2xl break-words text-sm leading-6 text-foreground">
                <BookingLifecycleText status={booking.status} evidence={booking.lifecycle} description>{confirmation.description}</BookingLifecycleText>
              </p>
              {confirmation.eyebrow === "Payment needed" && deadline ? (
                <div className="mt-3 min-w-0 text-sm">
                  <p className="font-bold">Initial payment deadline</p>
                  <p className="mt-1 break-words font-semibold"><time dateTime={deadline}>{formatInitialPaymentDeadline(deadline)}</time></p>
                  <p className="mt-1">Complete your initial payment before this deadline to keep your reservation.</p>
                </div>
              ) : confirmation.eyebrow === "Payment needed" && unpaidRequests.length > 1 ? (
                <p className="mt-3 text-sm">Each booked service has its own payment deadline. Review the deadlines below.</p>
              ) : null}
              <p className="mt-2 break-words text-sm font-semibold text-muted-foreground">
                Event schedule: {formatBookingDate(booking.eventDate)}, {formatBookingTimeRange(
                  booking.eventTime,
                  booking.eventEndTime,
                )}
              </p>
              {booking.status === "completed" && booking.completedAt ? (
                <p className="mt-1 break-words text-sm font-semibold text-muted-foreground">
                  Booking completed: {formatBookingDateTime(booking.completedAt)}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <BookingLifecycleStatus status={booking.status} evidence={booking.lifecycle} label={bookingStatusLabel(booking.status)} />
          </div>
        </div>
      </section>

      <div className="grid min-w-0 gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.75fr)] lg:items-start xl:grid-cols-[minmax(0,1.55fr)_minmax(21rem,0.7fr)]">
        <CustomerBookingDetailContent details={result.details} />
        <div className="min-w-0 lg:sticky lg:top-6">
          <CustomerBookingTimeline timeline={result.timeline} />
        </div>
      </div>
    </div>
  );
}

export {CustomerBookingDetailPage, type CustomerBookingDetailPageProps};
