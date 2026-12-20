"use client";

import {
  CalendarDays,
  Clock3,
  CreditCard,
  PackageOpen,
  UserRound,
} from "lucide-react";

import {DetailDrawer} from "@/components/data";
import {DetailReviewLoadingSkeleton} from "@/components/feedback/detail-review-loading-skeleton";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {formatPaymentPurpose} from "@/lib/payments/payment-purpose";
import {formatEventTimeRange} from "@/lib/presentation/event-time";
import {printProviderPaymentSheet} from "@/lib/provider/print-payment-sheet";
import type {ProviderPaymentDetail} from "@/lib/provider/payments/provider-payment-types";

type ProviderPaymentDetailDrawerProps = {
  detail: ProviderPaymentDetail | null;
  open: boolean;
  loading: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
};

export function ProviderPaymentDetailDrawer({
  detail,
  open,
  loading,
  error,
  onOpenChange,
  onRetry,
}: ProviderPaymentDetailDrawerProps) {
  const payment = detail?.payment ?? null;

  const handlePrintPayment = () => {
    if (!payment || !detail) return;

    const lastUpdatedLabel = formatDateTime(payment.updatedAt ?? payment.createdAt);
    const paymentStatusTone =
      payment.status === "paid"
        ? "success"
        : payment.status === "failed" || payment.status === "expired"
          ? "danger"
          : payment.status === "pending" ||
              payment.status === "processing" ||
              payment.status === "partially_refunded"
            ? "warning"
            : "neutral";

    printProviderPaymentSheet({
      documentTitle: "Provider Payment Sheet",
      fileTitle: `FEASTA - Payment Record - ${payment.customerDisplayName}`,
      customerDisplayName: payment.customerDisplayName,
      paymentStatusLabel: formatLabel(payment.status),
      paymentStatusTone,
      refundStatusLabel: payment.refundStatus
        ? refundStatusLabel(payment.refundStatus)
        : null,
      providerRequestStatusLabel: formatLabel(detail.providerRequestStatus),
      mainEventStatusLabel: formatLabel(detail.mainEventStatus),
      customerPaidFormatted: formatCentavos(payment.amountInCentavos),
      providerNetFormatted: payment.formattedProviderNetAmount,
      currency: payment.currency,
      paymentPurpose: formatPaymentPurpose(payment),
      eventType: formatLabel(payment.eventType),
      eventDate: formatDate(payment.eventDate),
      eventTime:
        formatEventTimeRange(payment.eventTime, payment.eventEndTime) ||
        "Not provided",
      serviceSummary: payment.serviceSummary,
      activityRows: [
        {label: "Created", value: formatDateTime(payment.createdAt)},
        {label: "Updated", value: formatDateTime(payment.updatedAt)},
        {label: "Paid", value: formatDateTime(payment.paidAt)},
        {label: "Failed", value: formatDateTime(payment.failedAt)},
        {label: "Expired", value: formatDateTime(payment.expiredAt)},
        {label: "Refunded", value: formatDateTime(payment.refundedAt)},
      ],
      recordedDate: formatShortDate(payment.paidAt ?? payment.createdAt),
      footerText: `FEASTA Provider Copy · Last updated ${lastUpdatedLabel}`,
    });
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      allowFullView
      fullViewMaxWidth="narrow"
      backLabel="Back to Reports"
      printable={Boolean(payment)}
      printEyebrow="FEASTA · Provider Payment Sheet"
      onPrint={payment && detail ? handlePrintPayment : undefined}
      title="Payment details"
      description="Review the customer payment activity recorded for this booking request."
      headerMeta={
        payment ? (
          <>
            <StatusBadge status={payment.status} />
            <span className="inline-flex items-center gap-1.5 text-xs text-feasta-text-secondary">
              <span aria-hidden="true">·</span>
              Recorded {formatShortDate(payment.paidAt ?? payment.createdAt)}
            </span>
          </>
        ) : undefined
      }
      footerMeta={
        payment ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
              Last updated {formatDateTime(payment.updatedAt ?? payment.createdAt)}
            </span>
          </div>
        ) : undefined
      }
    >
      {loading ? (
        <DetailReviewLoadingSkeleton
          variant="payment"
          label="Loading payment details"
        />
      ) : error ? (
        <div
          className="grid gap-4 rounded-[18px] border border-destructive/30 bg-destructive-subtle/40 p-5"
          role="alert"
        >
          <div>
            <p className="font-semibold text-foreground">
              Payment details are unavailable
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          </div>
          <div>
            <Button variant="secondary" size="compact" onClick={onRetry}>
              Try again
            </Button>
          </div>
        </div>
      ) : payment && detail ? (
        <div className="grid min-w-0 items-start gap-4 @2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @2xl:gap-5 print:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-4 @2xl:gap-5">
            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Payment
              </h3>

              <div className="grid min-w-0 gap-3 @sm:grid-cols-2">
                <div className="grid min-w-0 gap-1 rounded-xl border border-feasta-divider bg-feasta-canvas/80 p-4">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <CreditCard
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-primary-strong"
                    />
                    Customer paid
                  </p>
                  <p className="text-xl font-black tabular-nums text-foreground">
                    {formatCentavos(payment.amountInCentavos)}
                  </p>
                </div>

                {payment.formattedProviderNetAmount ? (
                  <div className="grid min-w-0 gap-1 rounded-xl border border-primary/20 bg-primary-tint/35 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-primary-strong">
                      Provider net
                    </p>
                    <p className="text-xl font-black tabular-nums text-primary-strong">
                      {payment.formattedProviderNetAmount}
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="grid min-w-0 gap-3 border-t border-feasta-divider pt-4 @sm:grid-cols-2">
                <DetailRow
                  label="Payment type"
                  value={formatPaymentPurpose(payment)}
                />
                <DetailRow label="Currency" value={payment.currency} />
                <DetailRow
                  label="Payment reference"
                  value={payment.paymentId}
                />
              </div>
            </section>

            <section
              data-print-card=""
              className="grid min-w-0 gap-3 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Payment status
              </h3>
              <StatusRow label="Payment" status={payment.status} />
              {payment.refundStatus ? (
                <StatusRow
                  label="Refund"
                  status={payment.refundStatus}
                  statusLabel={refundStatusLabel(payment.refundStatus)}
                />
              ) : null}
              <StatusRow
                label="Provider request"
                status={detail.providerRequestStatus}
              />
              <StatusRow label="Main event" status={detail.mainEventStatus} />
            </section>
          </div>

          <div className="grid min-w-0 gap-4 @2xl:gap-5">
            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Customer &amp; event
              </h3>

              <div className="flex min-w-0 items-center gap-3 border-b border-feasta-divider pb-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-tint text-primary-strong">
                  <UserRound aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Customer
                  </p>
                  <p className="truncate text-base font-extrabold text-foreground">
                    {payment.customerDisplayName}
                  </p>
                </div>
              </div>

              <div className="grid min-w-0 gap-3.5 @sm:grid-cols-2">
                <DetailRow
                  icon={<CalendarDays className="size-3.5" />}
                  label="Event"
                  value={formatLabel(payment.eventType)}
                />
                <DetailRow
                  icon={<CalendarDays className="size-3.5" />}
                  label="Event date"
                  value={formatDate(payment.eventDate)}
                />
                <DetailRow
                  icon={<Clock3 className="size-3.5" />}
                  label="Event time"
                  value={
                    formatEventTimeRange(payment.eventTime, payment.eventEndTime) ||
                    "Not provided"
                  }
                />
                <DetailRow
                  icon={<PackageOpen className="size-3.5" />}
                  label="Service / package"
                  value={payment.serviceSummary}
                />
              </div>
            </section>

            <section
              data-print-card=""
              className="grid min-w-0 gap-3.5 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Activity
              </h3>
              <div className="grid min-w-0 gap-3 @sm:grid-cols-2">
                <DetailRow
                  label="Created"
                  value={formatDateTime(payment.createdAt)}
                />
                <DetailRow
                  label="Updated"
                  value={formatDateTime(payment.updatedAt)}
                />
                <DetailRow label="Paid" value={formatDateTime(payment.paidAt)} />
                <DetailRow
                  label="Failed"
                  value={formatDateTime(payment.failedAt)}
                />
                <DetailRow
                  label="Expired"
                  value={formatDateTime(payment.expiredAt)}
                />
                <DetailRow
                  label="Refunded"
                  value={formatDateTime(payment.refundedAt)}
                />
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </DetailDrawer>
  );
}

function DetailRow({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {icon ? (
          <span className="shrink-0 text-primary-strong">{icon}</span>
        ) : null}
        {label}
      </p>
      <p className="break-words text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

function StatusRow({
  label,
  status,
  statusLabel,
}: {
  label: string;
  status: string;
  statusLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-feasta-divider bg-feasta-canvas/55 px-3.5 py-2.5">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      <StatusBadge status={status} label={statusLabel} />
    </div>
  );
}

function refundStatusLabel(
  status: NonNullable<ProviderPaymentDetail["payment"]["refundStatus"]>,
) {
  if (status === "requested") return "Refund pending";
  if (status === "processing") return "Refund processing";
  return "Refund completed";
}

function formatLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

function formatCentavos(value: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function formatShortDate(value: string): string {
  return formatDateValue(value, {dateStyle: "medium"});
}

function formatDate(value: string): string {
  return formatDateValue(value, {dateStyle: "long"});
}

function formatDateTime(value: string | null): string {
  if (!value) return "Not available";
  return formatDateValue(value, {dateStyle: "medium", timeStyle: "short"});
}

function formatDateValue(
  value: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";

  return new Intl.DateTimeFormat("en-PH", {
    ...options,
    timeZone: "Asia/Manila",
  }).format(date);
}
