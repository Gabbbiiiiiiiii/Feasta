"use client";
import {BookingLifecycleStatus} from "@/components/shared/booking-lifecycle-status";


import type {CustomerPaymentChoice} from "@feasta/shared-types";

import {
  CalendarDays,
  Info,
  MapPin,
  Users,
} from "lucide-react";
import Link from "next/link";
import {useCallback, useEffect, useRef, useState} from "react";

import {loadCustomerBookingDetailsAction} from "@/app/customer/bookings/actions";
import {useBookingChanges} from "@/lib/customer/bookings/use-booking-changes";
import {
  bookingStatusLabel,
  boundedText,
  formatBookingLabel,
  formatBookingDate,
  formatBookingTimeRange,
  formatCount,
  formatCurrency,
} from "@/components/customer/bookings/booking-formatters";
import {CustomerBookingPaymentAction} from "./customer-booking-payment-action";
import {CustomerBookingProviderRequestCard} from "@/components/customer/bookings/customer-booking-provider-request-card";
import {DetailDrawer} from "@/components/data/detail-drawer";
import {
  ApplicationErrorState,
  SectionLoading,
} from "@/components/feedback/application-states";
import {Button} from "@/components/ui/button";
import type {
  CustomerBooking,
  CustomerBookingDetails,
} from "@/lib/customer/bookings/customer-booking-types";
import {
  createCustomerPaymentCheckout,
  redirectToCustomerPaymentCheckout,
} from "@/lib/customer/payments/customer-payment-client";

type CustomerBookingDetailsDrawerProps = {
  booking: CustomerBooking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const MAX_PROVIDER_REQUESTS = 30;

function CustomerBookingDetailsDrawer({
  booking,
  open,
  onOpenChange,
}: CustomerBookingDetailsDrawerProps) {
  const [details, setDetails] = useState<CustomerBookingDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [silentRefreshing, setSilentRefreshing] = useState(false);
  const [detailsError, setDetailsError] = useState<string>();
  const [paymentRequestId, setPaymentRequestId] = useState<string | null>(null);
  const [paymentRequestChoice, setPaymentRequestChoice] =
    useState<CustomerPaymentChoice | null>(null);
  const [paymentError, setPaymentError] = useState<string>();
  const detailsRequestRef = useRef(0);
  const checkoutInFlightRef = useRef(false);

  const loadDetails = useCallback(async (silent = false) => {
    if (!booking) return;

    const requestId = detailsRequestRef.current + 1;
    detailsRequestRef.current = requestId;
    if (!silent) setDetails(null);
    setDetailsError(undefined);
    if (!silent) setDetailsLoading(true);
    if (silent) setSilentRefreshing(true);

    try {
      const result = await loadCustomerBookingDetailsAction(booking.id);

      if (requestId !== detailsRequestRef.current) return;
      if (result.details.booking.id !== booking.id) {
        throw new Error("Unexpected booking details were returned.");
      }

      setDetails(result.details);
    } catch {
      if (requestId !== detailsRequestRef.current) return;
      setDetailsError(
        "Booking details could not be loaded. The booking may no longer be available.",
      );
    } finally {
      if (requestId === detailsRequestRef.current) {
        setDetailsLoading(false);
        setSilentRefreshing(false);
      }
    }
  }, [booking]);

  const realtime = useBookingChanges(open && booking ? [details?.booking ?? booking] : [],
    async () => { await loadDetails(true); }, paymentRequestId !== null || detailsLoading || silentRefreshing);

  useEffect(() => {
    if (!open || !booking) return undefined;

    const timeoutId = window.setTimeout(() => {
      void loadDetails();
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
      detailsRequestRef.current += 1;
    };
  }, [booking, loadDetails, open]);

  const changeOpenState = (nextOpen: boolean) => {
    if (!nextOpen) {
      detailsRequestRef.current += 1;
      setDetails(null);
      setDetailsError(undefined);
      setPaymentError(undefined);
    }

    onOpenChange(nextOpen);
  };

  const startCheckout = async (providerRequestId: string, paymentChoice: CustomerPaymentChoice, customAmountInCentavos?: number) => {
    if (checkoutInFlightRef.current) return;

    checkoutInFlightRef.current = true;
    setPaymentRequestId(providerRequestId);
    setPaymentRequestChoice(paymentChoice);
    setPaymentError(undefined);

    try {
      const checkout = await createCustomerPaymentCheckout(providerRequestId, paymentChoice, customAmountInCentavos);
      redirectToCustomerPaymentCheckout(checkout);
    } catch (error: unknown) {
      setPaymentError(paymentErrorMessage(error));
    } finally {
      checkoutInFlightRef.current = false;
      setPaymentRequestId(null);
      setPaymentRequestChoice(null);
    }
  };

  if (!booking) return null;

  return (
    <DetailDrawer
      open={open}
      onOpenChange={changeOpenState}
      title={`Booking ${boundedText(booking.bookingCode, "details", 80)}`}
      description={formatBookingLabel(boundedText(booking.eventType, "Event details", 120))}
      footer={
        <div className="grid w-full gap-2 sm:grid-cols-2">
          <Button
            variant="secondary"
            size="compact"
            fullWidth
            onClick={() => changeOpenState(false)}
          >
            Close
          </Button>
          <Button asChild size="compact" fullWidth>
            <Link href={`/customer/bookings/${encodeURIComponent(booking.id)}`}>
              Open full booking details
            </Link>
          </Button>
        </div>
      }
    >
      <div className="mb-3 flex items-center gap-2 text-sm">
        {realtime.unavailable ? <span role="status">Live updates unavailable.</span> : null}
        <Button variant="ghost" size="compact" disabled={paymentRequestId !== null || detailsLoading || silentRefreshing || realtime.refreshing}
          onClick={() => { if (realtime.unavailable) realtime.retry(); void loadDetails(true); }}>Refresh booking</Button>
      </div>
      {detailsLoading ? (
        <SectionLoading label="Loading booking details" className="border-0 shadow-none" />
      ) : detailsError && !details ? (
        <ApplicationErrorState
          kind="load"
          description={detailsError}
          onRetry={() => void loadDetails()}
        />
      ) : details ? (
        <>
          {detailsError ? <p role="status">{detailsError}</p> : null}
          <BookingDetailsContent
            details={details}
            paymentRequestId={paymentRequestId}
            paymentRequestChoice={paymentRequestChoice}
            paymentError={paymentError}
            onPay={(providerRequestId, paymentChoice, customAmountInCentavos) => void startCheckout(providerRequestId, paymentChoice, customAmountInCentavos)}
            onArrangementUpdated={() => loadDetails(true)}
          />
        </>
      ) : null}
    </DetailDrawer>
  );
}

function BookingDetailsContent({
  details,
  paymentRequestId,
  paymentRequestChoice,
  paymentError,
  onPay,
  onArrangementUpdated,
}: {
  details: CustomerBookingDetails;
  paymentRequestId: string | null;
  paymentRequestChoice: CustomerPaymentChoice | null;
  paymentError?: string;
  onPay: (providerRequestId: string, paymentChoice: CustomerPaymentChoice, customAmountInCentavos?: number) => void;
  onArrangementUpdated?: () => void | Promise<void>;
}) {
  const {booking} = details;
  const providerRequests = details.providerRequests.slice(0, MAX_PROVIDER_REQUESTS);

  return (
    <div className="grid min-w-0 gap-5">
      <section className="grid gap-3" aria-labelledby="customer-booking-event-heading">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h2 id="customer-booking-event-heading" className="text-lg font-black tracking-tight">
            Event information
          </h2>
          <BookingLifecycleStatus status={booking.status} evidence={booking.lifecycle} label={bookingStatusLabel(booking.status)} />
        </div>
        <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border">
          <DetailItem
            icon={<CalendarDays />}
            label="Event"
            value={formatBookingLabel(boundedText(booking.eventType, "Unspecified event", 120))}
            secondary={`${formatBookingDate(booking.eventDate)} · ${formatBookingTimeRange(booking.eventTime, booking.eventEndTime)}`}
          />
          <DetailItem
            icon={<Users />}
            label="Guests"
            value={`${formatCount(booking.guestCount)} guests`}
          />
          <DetailItem
            icon={<MapPin />}
            label="Location"
            value={boundedText(booking.eventLocation, "Location not provided", 160)}
            secondary={boundedText(booking.eventAddress, "", 240) || undefined}
          />
        </dl>
      </section>

      <section
        className="grid min-w-0 gap-3 rounded-xl border border-border bg-muted/25 p-3.5 sm:p-4"
        aria-labelledby="customer-booking-totals-heading"
      >
        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <h2 id="customer-booking-totals-heading" className="text-sm font-bold">
            Estimated event total
          </h2>
          <p className="min-w-0 break-words [overflow-wrap:anywhere] text-xl font-black tabular-nums sm:text-right">
            {formatCurrency(booking.estimatedEventTotal)}
          </p>
        </div>
        <p className="flex min-w-0 items-start gap-2 text-xs leading-5 text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>View the available payment options for each service below.</span>
        </p>
      </section>

      <section className="grid min-w-0 gap-3" aria-labelledby="customer-provider-requests-heading">
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-2 sm:gap-3">
          <div className="min-w-0">
          <h2 id="customer-provider-requests-heading" className="break-words text-base font-black sm:text-lg">
            {providerRequests.length === 1 ? "Booked service" : "Booked services"}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Review your services and their next steps.
          </p>
          </div>
          <span className="shrink-0 rounded-full bg-primary-tint px-2.5 py-1 text-xs font-bold text-primary">
            {formatCount(providerRequests.length)} {providerRequests.length === 1 ? "service" : "services"}
          </span>
        </div>

        {paymentError ? (
          <p
            className="rounded-card border border-destructive bg-destructive-subtle p-4 text-sm font-semibold text-destructive"
            role="alert"
            aria-live="assertive"
          >
            {paymentError}
          </p>
        ) : null}

        {providerRequests.length > 0 ? (
          <div className="grid gap-3">
            {providerRequests.map((request) => (
              <CustomerBookingProviderRequestCard
                key={request.id}
                request={request}
                onArrangementUpdated={onArrangementUpdated}
                compact
                hideInitialPaymentReminder={["cancelled", "expired"].includes(booking.status)}
                paymentAction={<CustomerBookingPaymentAction request={request} bookingId={booking.id} paymentRequestId={paymentRequestId} paymentRequestChoice={paymentRequestChoice} onPay={onPay} />}
              />
            ))}
          </div>
        ) : (
          <p className="rounded-card border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            No services are attached to this booking.
          </p>
        )}
      </section>
    </div>
  );
}

function DetailItem({
  icon,
  label,
  value,
  secondary,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  secondary?: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 bg-card p-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-tint text-primary [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 break-words [overflow-wrap:anywhere] text-sm font-semibold">{value}</dd>
        {secondary ? <dd className="mt-0.5 break-words [overflow-wrap:anywhere] text-xs leading-5 text-muted-foreground">{secondary}</dd> : null}
      </div>
    </div>
  );
}

function paymentErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return boundedText(error.message, "The secure checkout could not be created.", 240);
  }

  return "The secure checkout could not be created. Please try again.";
}

export {
  CustomerBookingDetailsDrawer,
  type CustomerBookingDetailsDrawerProps,
};
