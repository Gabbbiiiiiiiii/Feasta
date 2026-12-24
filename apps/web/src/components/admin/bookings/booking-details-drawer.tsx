"use client";

import {
  ArrowUpRight,
  CalendarDays,
  Clock3,
  CreditCard,
  Mail,
  MapPin,
  PackageOpen,
  Phone,
  ShieldAlert,
  Users,
} from "lucide-react";
import Link from "next/link";
import {useState} from "react";

import {
  BookingStatusBadge,
} from "@/components/admin/bookings/booking-status-badge";
import {
  DetailDrawer,
} from "@/components/data/detail-drawer";
import {
  DetailFieldItem,
  DetailFieldList,
} from "@/components/data/detail-field-list";
import {
  LoadingSkeleton,
} from "@/components/feedback/loading";
import {BookingPolicySummary} from "@/components/shared/booking-policy-summary";
import {Button} from "@/components/ui/button";
import {
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {Textarea} from "@/components/ui/textarea";
import {
  HISTORICAL_COMPLETION_REASON_MAX_LENGTH,
  HISTORICAL_COMPLETION_REASON_MIN_LENGTH,
  reconcileHistoricalBookingCompletion,
} from "@/lib/admin/bookings/admin-booking-client";
import {
  adminBookingNumber,
  adminBookingPaymentLabel,
  adminBookingStatusLabel,
  adminProviderRequestLabel,
} from "@/lib/admin/bookings/admin-booking-labels";
import type {
  AdminBooking,
  AdminBookingCompletionHold,
  AdminBookingPayment,
  AdminBookingProviderRequest,
} from "@/lib/admin/bookings/admin-booking-types";
import {
  printAdminSheet,
  type PrintableAdminSection,
} from "@/lib/admin/print-admin-sheet";
import {formatEventTime} from "@/lib/presentation/event-time";

type BookingDetailsDrawerProps = {
  booking: AdminBooking | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: () => void;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  fallbackTitle?: string;
  openBookingHref?: string;
  amountsVisible?: boolean;
  onToggleAmountsVisible?: () => void;
};

const dateFormatter =
  new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  });

const dateOnlyFormatter =
  new Intl.DateTimeFormat("en-PH", {
    dateStyle: "long",
    timeZone: "Asia/Manila",
  });

const currencyFormatter =
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  });

function formatEventTypeLabel(value: string | null | undefined): string {
  const cleaned = value?.trim();
  if (!cleaned) {
    return "Event";
  }

  return cleaned
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function getCustomerInitials(name: string | null | undefined): string {
  const parts = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parts.length === 0) {
    return "CU";
  }

  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function BookingDetailsDrawer({
  booking,
  open,
  onOpenChange,
  onUpdated,
  loading = false,
  error,
  onRetry,
  fallbackTitle,
  openBookingHref,
  amountsVisible = false,
  onToggleAmountsVisible,
}: BookingDetailsDrawerProps) {
  if (!booking && !loading && !error) {
    return null;
  }

  const bookingNumber = booking ? adminBookingNumber(booking) : null;
  const resolvedTitle = bookingNumber
    ? `Booking ${bookingNumber}`
    : fallbackTitle || "Booking details";

  const eventSchedule = booking
    ? [
        formatDateOnly(booking.eventDate),
        formatEventTime(booking.eventTime),
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  const venuePrimary = booking
    ? booking.venueName || booking.venueAddress || booking.city || "Venue not specified"
    : "Venue not specified";

  const venueSecondary = booking
    ? booking.venueName
      ? booking.venueAddress || booking.city || null
      : booking.venueAddress && booking.city && !booking.venueAddress.includes(booking.city)
        ? booking.city
        : null
    : null;

  const mapsQuery = booking
    ? [booking.venueName, booking.venueAddress, booking.city].filter(Boolean).join(", ")
    : "";

  const showNoAmountDue = Boolean(
    booking &&
      (booking.status === "cancelled" ||
        (booking.providerRequests.length > 0 &&
          booking.providerRequests.every((request) => request.status === "cancelled"))) &&
      booking.outstandingAmount === 0,
  );

  const handlePrintBooking = () => {
    if (!booking) return;

    const statusLabel = adminBookingStatusLabel(booking.status);
    const paymentStatusLabel = adminBookingPaymentLabel(booking.paymentStatus);
    const venueDisplay = [venuePrimary, venueSecondary]
      .filter(Boolean)
      .join(" — ");

    const sections: PrintableAdminSection[] = [
      {
        type: "two-col",
        left: {
          title: "Event Details",
          rows: [
            {label: "Occasion", value: formatEventTypeLabel(booking.eventType)},
            {label: "Date & Time", value: eventSchedule},
            {
              label: "Guests",
              value: `${booking.guestCount.toLocaleString("en-PH")} guests`,
              numeric: true,
            },
            {label: "Venue", value: venueDisplay},
          ],
        },
        right: {
          title: "Customer Information",
          rows: [
            {label: "Name", value: booking.customer.fullName},
            {
              label: "Email",
              value: booking.customer.email || "No email provided",
            },
            {
              label: "Phone",
              value: booking.customer.phoneNumber || "Not provided",
              numeric: true,
            },
          ],
        },
      },
      {
        type: "summary-lines",
        title: "Financial Summary",
        lines: [
          {
            label: "Estimated total",
            amount: currencyFormatter.format(booking.totalAmount),
          },
          {
            label: "Net amount paid",
            amount:
              booking.totalPaidAmount === null
                ? "Unavailable"
                : currencyFormatter.format(booking.totalPaidAmount),
          },
          {
            label: "Refunded",
            amount:
              booking.totalRefundedAmount === null
                ? "Unavailable"
                : currencyFormatter.format(booking.totalRefundedAmount),
          },
          {
            label: "Outstanding balance",
            amount:
              booking.outstandingAmount === null
                ? "Unavailable"
                : currencyFormatter.format(booking.outstandingAmount),
            highlight: true,
            dividerAbove: true,
          },
        ],
        notes: [
          ...(booking.totalPaidAmount === null ||
          booking.totalRefundedAmount === null
            ? [
                "Completed refund accounting is unavailable for a legacy payment. Financial totals cannot be determined.",
              ]
            : []),
          ...(showNoAmountDue ? ["No amount due."] : []),
        ],
      },
      {
        type: "table",
        title: `Provider Requests (${booking.providerRequests.length.toLocaleString("en-PH")})`,
        columns: [
          {key: "provider", header: "Provider"},
          {key: "type", header: "Type"},
          {key: "service", header: "Service"},
          {key: "amount", header: "Amount", align: "right"},
          {key: "downPayment", header: "Down payment", align: "right"},
          {key: "status", header: "Status"},
          {key: "payment", header: "Payment"},
        ],
        rows: booking.providerRequests.map((request) => ({
          provider: request.providerName,
          type:
            request.requestType === "addon" ? "Add-on" : "Catering",
          service:
            request.packageName ||
            (request.requestType === "addon"
              ? "Add-on services"
              : "Catering service"),
          amount: currencyFormatter.format(request.subtotal),
          downPayment: currencyFormatter.format(request.downPaymentAmount),
          status: adminProviderRequestLabel(request.status),
          payment: request.paymentStatus
            ? adminBookingPaymentLabel(request.paymentStatus)
            : "Unavailable",
        })),
        emptyMessage: "No provider requests were found.",
      },
      {
        type: "table",
        title: `Payments (${booking.payments.length.toLocaleString("en-PH")})`,
        columns: [
          {key: "amount", header: "Amount", align: "right"},
          {key: "gateway", header: "Gateway"},
          {key: "status", header: "Status"},
          {key: "created", header: "Created", nowrap: true},
          {key: "paid", header: "Paid", nowrap: true},
          {key: "refund", header: "Refund"},
        ],
        rows: booking.payments.map((payment) => ({
          amount: currencyFormatter.format(payment.amount),
          gateway: `${payment.gateway} · ${payment.currency}`,
          status: adminBookingPaymentLabel(payment.status),
          created: formatDateTime(payment.createdAt),
          paid: formatDateTime(payment.paidAt),
          refund: payment.refundStatus || "None",
        })),
        emptyMessage: "No payment records were found.",
      },
    ];

    if (booking.notes?.trim()) {
      sections.push({
        type: "note",
        title: "Special Request",
        body: booking.notes.trim(),
      });
    }

    sections.push({
      type: "key-value",
      title: "Record Information",
      columns: 2,
      rows: [
        {label: "Created", value: formatDateTime(booking.createdAt), numeric: true},
        {
          label: "Last updated",
          value: formatDateTime(booking.updatedAt),
          numeric: true,
        },
      ],
    });

    printAdminSheet({
      documentTitle: "Admin Booking Record",
      recordTitle: resolvedTitle,
      fileTitle: `FEASTA - ${resolvedTitle}`,
      reference: bookingNumber ?? undefined,
      statuses: [
        {
          label: statusLabel,
          tone:
            booking.status === "completed" || booking.status === "confirmed"
              ? "success"
              : booking.status === "cancelled" || booking.status === "expired"
                ? "neutral"
                : "warning",
        },
        {
          label: paymentStatusLabel,
          tone:
            booking.paymentStatus === "paid"
              ? "success"
              : booking.paymentStatus === "failed"
                ? "danger"
                : "neutral",
        },
      ],
      metrics: [
        {
          label: "Estimated Total",
          value: currencyFormatter.format(booking.totalAmount),
        },
        {
          label: "Net Amount Paid",
          value:
            booking.totalPaidAmount === null
              ? "Unavailable"
              : currencyFormatter.format(booking.totalPaidAmount),
          tone: "success",
        },
        {
          label: "Refunded",
          value:
            booking.totalRefundedAmount === null
              ? "Unavailable"
              : currencyFormatter.format(booking.totalRefundedAmount),
          tone: "warning",
        },
        {
          label: "Outstanding",
          value:
            booking.outstandingAmount === null
              ? "Unavailable"
              : currencyFormatter.format(booking.outstandingAmount),
          tone: "primary",
        },
      ],
      sections,
      footerText: `FEASTA Administration Copy · ${resolvedTitle}`,
    });
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      allowFullView
      printable={Boolean(booking)}
      printEyebrow="FEASTA · Admin Booking Record"
      onPrint={booking ? handlePrintBooking : undefined}
      backLabel={openBookingHref ? "Back to Reports" : "Back to Bookings"}
      title={resolvedTitle}
      headerMeta={
        booking ? (
          <>
            <BookingStatusBadge status={booking.status} />
            <BookingStatusBadge kind="payment" status={booking.paymentStatus} />
          </>
        ) : undefined
      }
      description="Review the event, providers, and payment activity."
      footerMeta={
        onToggleAmountsVisible ? (
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={onToggleAmountsVisible}
          />
        ) : undefined
      }
      footer={
        openBookingHref ? (
          <>
            <Button asChild variant="secondary" size="compact">
              <Link href={openBookingHref}>
                <span>Open in Bookings</span>
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="compact"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            size="compact"
            className="w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        )
      }
    >
      {loading ? (
        <BookingDetailsLoading />
      ) : error ? (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive-subtle p-4"
          role="alert"
        >
          <p className="font-bold text-destructive">
            Booking details could not be loaded
          </p>
          <p className="mt-2 text-sm text-destructive">{error}</p>
          {onRetry ? (
            <Button
              type="button"
              variant="secondary"
              size="compact"
              className="mt-4"
              onClick={onRetry}
            >
              Try again
            </Button>
          ) : null}
        </div>
      ) : booking ? (
        <div className="grid min-w-0 gap-5 @4xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @4xl:items-start print:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] print:items-start">
          <div className="grid min-w-0 gap-5">
            <section
              data-print-card=""
              className="grid min-w-0 gap-5 rounded-2xl border border-border bg-card p-5 shadow-card"
              aria-labelledby="booking-overview-heading"
            >
              <h2
                id="booking-overview-heading"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Event overview
              </h2>

              <div className="grid gap-4 border-b border-border/70 pb-5 @lg:grid-cols-3 print:grid-cols-3">
                <div className="grid content-start gap-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
                    Occasion
                  </p>
                  <p className="text-base font-bold text-foreground">
                    {formatEventTypeLabel(booking.eventType)}
                  </p>
                </div>

                <div className="grid content-start gap-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
                    Date &amp; time
                  </p>
                  <p className="text-sm font-bold leading-5 text-foreground">
                    {eventSchedule}
                  </p>
                </div>

                <div className="grid content-start gap-1">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <Users aria-hidden="true" className="size-3.5 shrink-0" />
                    Guests
                  </p>
                  <p className="text-base font-bold tabular-nums text-foreground">
                    {booking.guestCount.toLocaleString("en-PH")} guests
                  </p>
                </div>
              </div>

              <div className="grid gap-1.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
                  Venue
                </p>
                <p className="break-words text-sm font-semibold text-foreground">
                  {venuePrimary}
                </p>
                {venueSecondary ? (
                  <p className="break-words text-xs leading-5 text-muted-foreground">
                    {venueSecondary}
                  </p>
                ) : null}
                {mapsQuery ? (
                  <a
                    data-print-hidden=""
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-semibold text-primary-strong transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden"
                  >
                    Open in Maps
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </a>
                ) : null}
              </div>

              {booking.hasDivergedProviderSchedules ? (
                <p
                  role="status"
                  className="rounded-lg border border-warning/30 bg-warning-subtle/50 px-3 py-2 text-xs font-medium text-foreground"
                >
                  Provider schedules differ — one or more providers were rescheduled independently. Review each provider request below.
                </p>
              ) : null}

              {showNoAmountDue ? (
                <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                  No amount due
                </p>
              ) : null}
            </section>

            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
              aria-labelledby="provider-requests-heading"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="provider-requests-heading"
                  className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Provider requests
                </h2>
                <p className="text-xs font-medium text-muted-foreground">
                  {booking.providerRequests.length.toLocaleString("en-PH")}{" "}
                  linked provider requests
                </p>
              </div>

              {booking.providerRequests.length > 0 ? (
                <div className="grid gap-3">
                  {booking.providerRequests.map((request) => (
                    <ProviderRequestCard
                      key={request.id}
                      request={request}
                      amountsVisible={amountsVisible}
                      onUpdated={onUpdated}
                    />
                  ))}
                </div>
              ) : (
                <EmptyDetailMessage>
                  No provider requests were found.
                </EmptyDetailMessage>
              )}
            </section>

            {booking.changeRequests && booking.changeRequests.length > 0 ? (
              <section
                data-print-card=""
                className="grid min-w-0 gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
                aria-labelledby="booking-reschedule-history-heading"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    id="booking-reschedule-history-heading"
                    className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Rescheduling &amp; change history
                  </h2>
                  <p className="text-xs font-medium text-muted-foreground">
                    {booking.changeRequests.length}{" "}
                    {booking.changeRequests.length === 1 ? "record" : "records"}
                  </p>
                </div>

                <ol className="grid gap-3">
                  {booking.changeRequests.map((entry) => (
                    <li
                      key={entry.id}
                      className="grid gap-1.5 rounded-xl border border-border/80 bg-muted/20 p-3.5 text-xs leading-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-foreground">
                          {entry.providerName} ·{" "}
                          <span className="capitalize">{entry.status}</span>
                        </span>
                        {entry.submittedAt ? (
                          <span className="text-muted-foreground">
                            Requested {formatDateTime(entry.submittedAt)}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-foreground">
                        <span className="font-semibold text-muted-foreground">Original schedule: </span>
                        {entry.previousEventDate ? formatDateOnly(entry.previousEventDate) : "Not recorded"}
                        {entry.previousEventTime ? ` · ${formatEventTime(entry.previousEventTime)}` : ""}
                      </p>
                      <p className="text-foreground">
                        <span className="font-semibold text-muted-foreground">Requested schedule: </span>
                        {entry.requestedEventDate ? formatDateOnly(entry.requestedEventDate) : "Not recorded"}
                        {entry.requestedEventTime ? ` · ${formatEventTime(entry.requestedEventTime)}` : ""}
                      </p>
                      <p className="text-muted-foreground">
                        <span className="font-semibold text-foreground">Requested by: </span>
                        {entry.customerName || booking.customer.fullName}
                      </p>
                      <p className="text-muted-foreground">
                        <span className="font-semibold text-foreground">Reason: </span>
                        {entry.reason || "Not provided"}
                      </p>
                      {entry.reviewedAt ? (
                        <p className="text-muted-foreground">
                          <span className="font-semibold text-foreground">Decision: </span>
                          <span className="capitalize">{entry.status}</span> by{" "}
                          {entry.reviewedByName || entry.providerName} on{" "}
                          {formatDateTime(entry.reviewedAt)}
                        </p>
                      ) : null}
                      {entry.declineReason ? (
                        <p className="text-destructive">
                          <span className="font-semibold">Decline reason: </span>
                          {entry.declineReason}
                        </p>
                      ) : null}
                      {entry.updatedBookingStatus ? (
                        <p className="text-muted-foreground">
                          <span className="font-semibold text-foreground">Updated booking status: </span>
                          <span className="capitalize">
                            {entry.updatedBookingStatus.replaceAll("_", " ")}
                          </span>
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
              aria-labelledby="booking-payments-heading"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  id="booking-payments-heading"
                  className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Payments
                </h2>
                <p className="text-xs font-medium text-muted-foreground">
                  Verified payment records
                </p>
              </div>

              {booking.payments.length > 0 ? (
                <div className="grid gap-3">
                  {booking.payments.map((payment) => (
                    <PaymentCard
                      key={payment.id}
                      payment={payment}
                      amountsVisible={amountsVisible}
                    />
                  ))}
                </div>
              ) : (
                <EmptyDetailMessage>
                  No payment records were found.
                </EmptyDetailMessage>
              )}
            </section>

            {booking.notes ? (
              <section
                data-print-card=""
                className="grid min-w-0 gap-3 rounded-2xl border border-border bg-card p-5 shadow-card"
                aria-labelledby="booking-notes-heading"
              >
                <h2
                  id="booking-notes-heading"
                  className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Special request
                </h2>

                <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/35 p-3.5 text-sm leading-6 text-foreground">
                  {booking.notes}
                </p>
              </section>
            ) : null}
          </div>

          <div className="grid min-w-0 gap-5">
            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
              aria-labelledby="booking-financial-heading"
            >
              <h2
                id="booking-financial-heading"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Financial summary
              </h2>

              {booking.totalPaidAmount === null || booking.totalRefundedAmount === null ? (
                <p className="rounded-lg border border-warning/25 bg-warning-subtle/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
                  Completed refund accounting is unavailable for a legacy payment. Financial totals cannot be determined.
                </p>
              ) : null}

              <dl className="grid grid-cols-2 gap-3">
                <FinancialItem
                  label="Estimated total"
                  value={booking.totalAmount}
                  amountsVisible={amountsVisible}
                />

                <FinancialItem
                  label="Net amount paid"
                  value={booking.totalPaidAmount}
                  tone="success"
                  amountsVisible={amountsVisible}
                />

                <FinancialItem
                  label="Refunded"
                  value={booking.totalRefundedAmount}
                  tone="warning"
                  amountsVisible={amountsVisible}
                />

                <FinancialItem
                  label="Outstanding"
                  value={booking.outstandingAmount}
                  tone="primary"
                  amountsVisible={amountsVisible}
                />
              </dl>
            </section>

            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-2xl border border-border bg-card p-5 shadow-card"
              aria-labelledby="booking-customer-heading"
            >
              <h2
                id="booking-customer-heading"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Customer
              </h2>

              <div className="flex min-w-0 items-start gap-3.5">
                <div
                  aria-hidden="true"
                  className="flex size-11 shrink-0 items-center justify-center rounded-full border border-primary/15 bg-primary-tint text-sm font-bold text-primary-strong"
                >
                  {getCustomerInitials(booking.customer.fullName)}
                </div>

                <div className="grid min-w-0 flex-1 gap-1.5">
                  <p className="break-words text-base font-bold text-foreground">
                    {booking.customer.fullName}
                  </p>
                  <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                    <Mail aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {booking.customer.email || "No email provided"}
                    </span>
                  </p>
                  {booking.customer.phoneNumber ? (
                    <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                      <Phone aria-hidden="true" className="size-3.5 shrink-0" />
                      <span className="tabular-nums">
                        {booking.customer.phoneNumber}
                      </span>
                    </p>
                  ) : null}
                </div>
              </div>
            </section>

            <section
              data-print-card=""
              className="grid min-w-0 gap-3 rounded-2xl border border-border bg-card p-5 shadow-card"
              aria-labelledby="booking-record-heading"
            >
              <h2
                id="booking-record-heading"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Record information
              </h2>

              <DetailFieldList layout="rows">
                <RecordItem
                  label="Created"
                  value={formatDateTime(booking.createdAt)}
                />

                <RecordItem
                  label="Last updated"
                  value={formatDateTime(booking.updatedAt)}
                />
              </DetailFieldList>
            </section>
          </div>
        </div>
      ) : null}
    </DetailDrawer>
  );
}

function BookingDetailsLoading() {
  return (
    <div
      className="grid gap-4"
      aria-busy="true"
      aria-label="Loading booking details"
    >
      <LoadingSkeleton className="h-24 w-full" />
      <LoadingSkeleton className="h-32 w-full" />
      <LoadingSkeleton className="h-28 w-full" />
    </div>
  );
}

function showAdminBookingPolicy(request: AdminBookingProviderRequest): boolean {
  const policy = request.bookingPolicy;

  if (!policy) return false;

  // Historical refund allocations remain visible.
  if (policy.allocation) return true;

  // An inactive provider must not appear confirmed or upcoming.
  if (["rejected", "cancelled", "expired"].includes(request.status)) {
    return false;
  }

  // Do not label an unconfirmed request as confirmed.
  if (policy.state === "upcoming") {
    return ["confirmed", "in_progress", "completed"].includes(request.status);
  }

  return true;
}

function ProviderRequestCard({
  request,
  amountsVisible,
  onUpdated,
}: {
  request: AdminBookingProviderRequest;
  amountsVisible: boolean;
  onUpdated?: () => void;
}) {
  return (
    <article
      data-print-card=""
      className="grid min-w-0 gap-3 rounded-xl border border-border/80 bg-muted/20 p-4"
    >
      {showAdminBookingPolicy(request) ? (
        <BookingPolicySummary policy={request.bookingPolicy} audience="admin" />
      ) : null}
      {request.completionHold ? (
        <CompletionHoldPanel
          request={request}
          hold={request.completionHold}
          onUpdated={onUpdated}
        />
      ) : null}
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-tint text-primary-strong">
            <PackageOpen aria-hidden="true" className="size-4" />
          </span>

          <div className="min-w-0">
            <h3 className="truncate font-bold text-foreground">
              {request.providerName}
            </h3>

            <p className="mt-0.5 text-xs capitalize text-muted-foreground">
              {request.requestType} request
            </p>
          </div>
        </div>

        <BookingStatusBadge
          kind="provider"
          status={request.status}
          className="shrink-0"
        />
      </div>

      <DetailFieldList layout="rows" className="border-t border-border/70">
        <DetailFieldItem
          variant="row"
          label="Service"
          value={
            request.packageName ||
            (request.requestType === "addon"
              ? "Add-on services"
              : "Catering service")
          }
        />

        <DetailFieldItem
          variant="row"
          label="Amount"
          value={
            amountsVisible
              ? currencyFormatter.format(request.subtotal)
              : maskSensitiveAmount(currencyFormatter.format(request.subtotal))
          }
          numeric
        />

        <DetailFieldItem
          variant="row"
          label="Down payment"
          value={
            amountsVisible
              ? currencyFormatter.format(request.downPaymentAmount)
              : maskSensitiveAmount(
                  currencyFormatter.format(request.downPaymentAmount),
                )
          }
          numeric
        />

        <DetailFieldItem variant="row" label="Payment">
          {request.paymentStatus ? (
            <BookingStatusBadge
              kind="payment"
              status={request.paymentStatus}
            />
          ) : (
            <span className="font-normal text-muted-foreground/75">
              Unavailable
            </span>
          )}
        </DetailFieldItem>

        {(request.rescheduleCount ?? 0) > 0 ? (
          <DetailFieldItem
            variant="row"
            label="Rescheduled"
            value={
              [
                `${request.rescheduleCount}×`,
                request.eventDate ? `Current: ${formatDateOnly(request.eventDate)}` : null,
                request.originalScheduleEventDate
                  ? `Original: ${formatDateOnly(request.originalScheduleEventDate)}`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")
            }
          />
        ) : null}

        {request.cancellationReason ? (
          <DetailFieldItem
            variant="row"
            label="Cancellation reason"
            value={request.cancellationReason}
          />
        ) : null}
      </DetailFieldList>
    </article>
  );
}

function formatCompletionHoldReason(hold: AdminBookingCompletionHold): string {
  if (
    hold.lifecycleReconciliationRequired &&
    hold.lifecycleReconciliationReason === "provider_disbursement_enrollment_missing"
  ) {
    return "Missing provider disbursement enrollment (historical pre-v1 booking)";
  }
  if (hold.lifecycleReconciliationRequired) {
    return hold.lifecycleReconciliationReason &&
      hold.lifecycleReconciliationReason !== "unclassified"
      ? `Lifecycle hold (${hold.lifecycleReconciliationReason})`
      : "Unclassified lifecycle hold";
  }
  if (hold.balanceEnforcementStatus === "reconciliation_required") {
    return "Remaining-balance enforcement requires reconciliation";
  }
  if (hold.hasRefundExecutionLock) {
    return "Refund execution lock is active";
  }
  return "Payment or booking reconciliation required";
}

function CompletionHoldPanel({
  request,
  hold,
  onUpdated,
}: {
  request: AdminBookingProviderRequest;
  hold: AdminBookingCompletionHold;
  onUpdated?: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const normalizedReasonLength = reason.trim().replace(/\s+/gu, " ").length;
  const reasonValid =
    normalizedReasonLength >= HISTORICAL_COMPLETION_REASON_MIN_LENGTH &&
    normalizedReasonLength <= HISTORICAL_COMPLETION_REASON_MAX_LENGTH;
  const canSubmit =
    hold.canReconcileHistoricalCompletion &&
    acknowledged &&
    reasonValid &&
    !submitting &&
    !successMessage;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const result = await reconcileHistoricalBookingCompletion({
        providerRequestId: request.id,
        mainEventId: request.mainEventId,
        reason,
      });
      setSuccessMessage(
        result.changed
          ? "Historical booking marked completed under its original settlement contract."
          : "This booking was already marked completed.",
      );
      onUpdated?.();
    } catch (error) {
      setErrorMessage(
        error instanceof Error && error.message.trim()
          ? error.message
          : "Historical completion reconciliation could not be completed.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const acknowledgementId = `historical-completion-ack-${request.id}`;
  const reasonId = `historical-completion-reason-${request.id}`;
  const reasonHelpId = `historical-completion-reason-help-${request.id}`;

  return (
    <section
      aria-label="Completion hold details"
      className="grid min-w-0 gap-3 rounded-xl border border-amber-300/80 bg-amber-50/40 p-3.5 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-amber-800"
        />
        <div className="min-w-0 flex-1">
          <p className="font-bold text-foreground">Completion hold details</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            {formatCompletionHoldReason(hold)}
          </p>
        </div>
      </div>

      <dl className="grid gap-1.5 rounded-lg border border-border/70 bg-card/90 p-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt className="text-muted-foreground">Provider disbursement enrollment</dt>
          <dd className="font-semibold text-foreground">
            {hold.hasProviderDisbursementEnrollment
              ? "Enrolled (policy v1)"
              : "Not enrolled (historical)"}
          </dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt className="text-muted-foreground">Remaining-balance lifecycle check</dt>
          <dd className="font-semibold text-foreground">
            {hold.remainingBalanceCheckPending ? "Pending" : "Clear"}
          </dd>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <dt className="text-muted-foreground">Payment / refund / cancellation lock</dt>
          <dd className="font-semibold text-foreground">
            {hold.reconciliationRequired ||
            hold.hasRefundExecutionLock ||
            hold.hasActiveCancellation ||
            hold.balanceEnforcementStatus === "reconciliation_required"
              ? "Active"
              : "Clear"}
          </dd>
        </div>
      </dl>

      {hold.blockers ? (
        <div className="grid gap-1.5 rounded-lg border border-border/70 bg-card/90 p-2.5 text-xs">
          <p className="font-bold text-foreground">
            {hold.blockers.length > 0
              ? `Detected completion ${hold.blockers.length === 1 ? "blocker" : "blockers"}`
              : "Detected completion blockers"}
          </p>
          {hold.blockers.length > 0 ? (
            <ul className="grid list-disc gap-1 pl-4 leading-5 text-muted-foreground">
              {hold.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          ) : (
            <p className="leading-5 text-muted-foreground">
              No active blockers detected — only the stale lifecycle hold flag remains on this booking.
            </p>
          )}
          {hold.blockers.some((blocker) => /complaint/iu.test(blocker)) ? (
            <div className="pt-1">
              <Link
                href="/admin/complaints"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                <span>Open complaints queue</span>
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      {hold.canReconcileHistoricalCompletion ? (
        <div
          data-print-hidden=""
          className="grid gap-3 border-t border-amber-300/60 pt-3 print:hidden"
        >
          <p className="text-xs leading-5 text-muted-foreground">
            This booking predates provider disbursement policy v1. Recording a
            historical completion decision re-runs all server completion checks,
            releases provider earnings under the original settlement contract,
            and does not create a provider disbursement record.
          </p>

          <label
            htmlFor={acknowledgementId}
            className="flex cursor-pointer items-start gap-2.5 text-xs leading-5 text-foreground"
          >
            <input
              id={acknowledgementId}
              type="checkbox"
              checked={acknowledged}
              disabled={submitting || Boolean(successMessage)}
              onChange={(event) => setAcknowledged(event.currentTarget.checked)}
              className="mt-0.5 size-4 shrink-0 rounded border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span>
              I confirm this historical booking should be marked Completed
              without enrolling a provider disbursement.
            </span>
          </label>

          <div className="grid gap-1.5">
            <label
              htmlFor={reasonId}
              className="text-xs font-bold text-foreground"
            >
              Reconciliation decision reason
            </label>
            <Textarea
              id={reasonId}
              aria-describedby={reasonHelpId}
              value={reason}
              disabled={submitting || Boolean(successMessage)}
              onChange={(event) => setReason(event.currentTarget.value)}
              placeholder="Explain why this historical booking is verified for completion (at least 20 characters)."
              className="min-h-20 px-3 py-2 text-xs leading-5"
            />
            <p id={reasonHelpId} className="text-[11px] text-muted-foreground">
              {normalizedReasonLength} / {HISTORICAL_COMPLETION_REASON_MAX_LENGTH} characters
              {normalizedReasonLength < HISTORICAL_COMPLETION_REASON_MIN_LENGTH
                ? ` (minimum ${HISTORICAL_COMPLETION_REASON_MIN_LENGTH} required)`
                : ""}
            </p>
          </div>

          {errorMessage ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive"
            >
              {errorMessage}
            </p>
          ) : null}

          {successMessage ? (
            <p
              role="status"
              className="rounded-lg border border-success/30 bg-success-subtle px-3 py-2 text-xs font-medium text-success"
            >
              {successMessage}
            </p>
          ) : (
            <div>
              <Button
                type="button"
                size="compact"
                loading={submitting}
                loadingLabel="Completing booking"
                disabled={!canSubmit}
                onClick={() => {
                  void handleSubmit();
                }}
              >
                Complete historical booking
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs leading-5 text-muted-foreground">
          Historical completion reconciliation is unavailable for this hold.
          Inspect linked complaints, payment records, or cancellation requests
          before completing.
        </p>
      )}
    </section>
  );
}

function PaymentCard({
  payment,
  amountsVisible,
}: {
  payment: AdminBookingPayment;
  amountsVisible: boolean;
}) {
  const formattedAmount = currencyFormatter.format(payment.amount);
  return (
    <article
      data-print-card=""
      className="grid min-w-0 gap-3 rounded-xl border border-border/80 bg-muted/20 p-4"
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-success-subtle text-success">
            <CreditCard aria-hidden="true" className="size-4" />
          </span>

          <div className="min-w-0">
            <h3 className="truncate font-bold tabular-nums text-foreground">
              {amountsVisible
                ? formattedAmount
                : maskSensitiveAmount(formattedAmount)}
            </h3>

            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {payment.gateway} · {payment.currency}
            </p>
          </div>
        </div>

        <BookingStatusBadge
          kind="payment"
          status={payment.status}
          className="shrink-0"
        />
      </div>

      <DetailFieldList layout="rows" className="border-t border-border/70">
        <RecordItem label="Created" value={formatDateTime(payment.createdAt)} />

        <RecordItem label="Paid" value={formatDateTime(payment.paidAt)} />

        {payment.refundStatus ? (
          <RecordItem label="Refund" value={payment.refundStatus} />
        ) : null}
      </DetailFieldList>
    </article>
  );
}

function FinancialItem({
  label,
  value,
  tone = "default",
  amountsVisible,
}: {
  label: string;
  value: number | null;
  tone?: "default" | "success" | "warning" | "primary";
  amountsVisible: boolean;
}) {
  const toneClass = {
    default: "border-border/80 bg-muted/25 text-foreground",
    success: "border-success/20 bg-success-subtle/35 text-success",
    warning: "border-warning/20 bg-warning-subtle/35 text-warning",
    primary: "border-primary/20 bg-primary-tint/35 text-primary-strong",
  }[tone];
  const formatted = value === null ? null : currencyFormatter.format(value);

  return (
    <div className={`min-w-0 rounded-xl border p-3.5 ${toneClass}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>

      <dd className="mt-1.5 truncate text-lg font-black tabular-nums">
        {formatted === null
          ? "Unavailable"
          : amountsVisible
            ? formatted
            : maskSensitiveAmount(formatted)}
      </dd>
    </div>
  );
}

function RecordItem({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return <DetailFieldItem variant="row" label={label} value={value} />;
}

function EmptyDetailMessage({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <p className="rounded-xl border border-dashed border-border/80 bg-muted/15 p-4 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function formatDateOnly(value: string | null): string {
  if (!value) {
    return "Date not provided";
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Date not provided"
    : dateOnlyFormatter.format(date);
}

function formatDateTime(value: string | null): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
}

export {
  BookingDetailsDrawer,
  type BookingDetailsDrawerProps,
};
