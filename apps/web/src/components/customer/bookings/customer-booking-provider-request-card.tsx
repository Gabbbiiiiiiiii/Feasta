import {BookingLifecycleStatus, BookingLifecycleText} from "@/components/shared/booking-lifecycle-status";
import {BookingDiscountSummary} from "@/components/shared/booking-discount-summary";
import {CustomerArrangedPayment} from "./customer-arranged-payment";
import {Clock3, TriangleAlert} from "lucide-react";
import {initialPaymentReminderDeadline} from "@/lib/customer/bookings/customer-booking-initial-payment-deadline";
import Link from "next/link";
import {BookingPolicySummary} from "@/components/shared/booking-policy-summary";
import type {ReactNode} from "react";

import {
  bookingStatusLabel,
  boundedText,
  formatBookingDate,
  formatBookingLabel,
  formatBookingDateTime,
  formatBookingTimeRange,
  formatInitialPaymentDeadline,
  formatCurrency,
  providerRequestOutcomeLabel,
  providerRequestResponseTimestamp,
  providerRequestServiceLabel,
} from "@/components/customer/bookings/booking-formatters";
import {
  providerPaymentPresentation,
} from "@/components/customer/bookings/customer-booking-confirmation";
import {StatusBadge} from "@/components/shared/status-badge";
import type {
  CustomerBookingProviderRequest,
  CustomerBookingService,
} from "@/lib/customer/bookings/customer-booking-types";
import {customerBookingPaymentPresentation, formatCustomerBalanceDeadline} from "@/lib/customer/bookings/customer-booking-payment-presentation";
import {isFlexibleArrangedPayment} from "@/lib/payments/arranged-payment-view";
import {
  describeCancellationCutoff,
  describeCancellationPolicyVersion,
} from "@/lib/provider/cancellation-cutoff-view";
import {cn} from "@/lib/utils";

type CustomerBookingProviderRequestCardProps = {
  request: CustomerBookingProviderRequest;
  compact?: boolean;
  hideInitialPaymentReminder?: boolean;
  durableConfirmation?: boolean;
  paymentAction?: ReactNode;
  messageAction?: ReactNode;
  providerAction?: ReactNode;
  reviewAction?: ReactNode;
  changeRequestPanel?: ReactNode;
  cancellationStatus?: ReactNode;
  cancellationAction?: ReactNode;
  complaintAction?: ReactNode;
  onArrangementUpdated?: () => void | Promise<void>;
};

const MAX_SERVICES_PER_REQUEST = 30;

function CustomerBookingProviderRequestCard({
  request,
  compact = false,
  hideInitialPaymentReminder = false,
  durableConfirmation = false,
  paymentAction,
  messageAction,
  providerAction,
  reviewAction,
  changeRequestPanel,
  cancellationStatus,
  cancellationAction,
  complaintAction,
  onArrangementUpdated,
}: CustomerBookingProviderRequestCardProps) {
  const services = request.services.slice(0, MAX_SERVICES_PER_REQUEST);
  const initialDeadline = hideInitialPaymentReminder ? null : initialPaymentReminderDeadline(request);
  const initialPaymentReview = request.lifecycle?.initialPaymentReview &&
    ["accepted", "waiting_for_down_payment", "payment_processing"].includes(request.status);
  const showBookingPolicy = ["confirmed", "in_progress", "completed", "cancelled"].includes(request.status);
  const explanation = request.status === "rejected" ?
    boundedText(request.rejectionReason, "The provider did not include an explanation.", 500) :
    request.status === "cancelled" ?
      boundedText(request.cancellationReason, "No cancellation explanation was provided.", 500) :
      null;
  const responseTimestamp = providerRequestResponseTimestamp(request);
  const paymentPresentation = providerPaymentPresentation(request);
  const checkoutPresentation = customerBookingPaymentPresentation(request);
  const flexibleArranged = isFlexibleArrangedPayment(request.arrangedPayment);

  return (
    <article className={cn(
      "grid min-w-0 gap-4 rounded-card border border-border bg-card p-4 shadow-none",
      !compact && "sm:p-5",
    )}>
      <BookingPolicySummary policy={showBookingPolicy ? request.bookingPolicy : null} />
      {!["rejected", "expired"].includes(request.status) && !request.bookingPolicy && request.balanceEnforcement ? <div role="status" className="grid gap-1 text-sm">
        <p className="font-bold">{request.balanceEnforcement.label}</p>
        {request.balanceEnforcement.explanation ? <p>{request.balanceEnforcement.explanation}</p> : null}
      </div> : null}
      <header className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <div className="min-w-0">
          <h3 className="break-words text-base font-black tracking-tight sm:text-lg">
            {boundedText(request.providerName, "Provider unavailable", 120)}
          </h3>
          <p className="mt-1 break-words text-sm font-bold text-primary">
            {providerRequestServiceLabel(request)}
          </p>
          {request.packageName ? (
            <p className="mt-1 break-words text-xs leading-5 text-muted-foreground">
              Package: {boundedText(request.packageName, "Package", 120)}
            </p>
          ) : null}
          {request.eventDate && (request.rescheduleCount ?? 0) > 0 ? (
            <p className="mt-1 break-words text-xs font-semibold text-primary-strong">
              Provider schedule: {formatBookingDate(request.eventDate)}
              {request.eventTime
                ? ` · ${formatBookingTimeRange(request.eventTime, request.eventEndTime ?? "")}`
                : ""}
              {" "}
              (Rescheduled)
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1.5 sm:max-w-[13rem] sm:justify-end">
          <BookingLifecycleStatus status={request.status} evidence={request.lifecycle} label={bookingStatusLabel(request.status)} />
          {!durableConfirmation ? (
            <StatusBadge status={request.paymentStatus} />
          ) : null}
        </div>
      </header>

      {request.arrangedPayment && <CustomerArrangedPayment key={request.arrangedPayment.id}
        offer={request.arrangedPayment} requestId={request.id} pendingRequest={request.status === "pending"}
        onChange={onArrangementUpdated} />}

      <BookingDiscountSummary discountSnapshot={request.discountSnapshot} compact />

      <div className={cn(
        "rounded-xl border p-3",
        outcomeClassName(request.status),
      )}>
        <p className="text-sm font-bold">
          <BookingLifecycleText status={request.status} evidence={request.lifecycle}>{request.status === "waiting_for_down_payment" ? "Accepted - payment required" : providerRequestOutcomeLabel(request)}</BookingLifecycleText>
        </p>
        {request.status === "completed" && request.completedAt ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Completed {formatBookingDateTime(request.completedAt)}
          </p>
        ) : responseTimestamp ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Response received {formatBookingDateTime(responseTimestamp)}
          </p>
        ) : null}
      </div>

      {initialDeadline ? (
        <div className="flex min-w-0 items-start gap-2 rounded-xl border border-warning/25 bg-warning-subtle p-3 text-warning">
          <Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 text-sm">
            <p className="font-bold">Initial payment deadline</p>
            <p className="mt-1 break-words font-semibold"><time dateTime={initialDeadline}>{formatInitialPaymentDeadline(initialDeadline)}</time></p>
            <p className="mt-1 text-xs leading-5">Complete your initial payment before this deadline to keep your reservation.</p>
          </div>
        </div>
      ) : null}

      {request.specialOffer && <h4 className="text-sm font-bold">Price breakdown</h4>}
      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
        {request.specialOffer ? <>
          {request.specialOffer.quantity !== undefined && (
            <FinancialMetric label="Packages ordered" value={String(request.specialOffer.quantity)} />
          )}
          {request.specialOffer.unitAmountInCentavos !== undefined && (
            <FinancialMetric label="Price per package" value={formatCurrency(request.specialOffer.unitAmountInCentavos / 100)} />
          )}
          <FinancialMetric label="Package subtotal" value={formatCurrency(request.specialOffer.subtotalInCentavos / 100)} />
          {request.specialOffer.deliveryIncluded && <FinancialMetric label="Delivery" value="Included" />}
          {request.specialOffer.isCustomerPaid && request.specialOffer.providerFeeInCentavos !== null && (
            <FinancialMetric
              label={
                request.specialOffer.platformCommissionRateBps
                  ? `FEASTA service fee (${Number.isInteger(request.specialOffer.platformCommissionRateBps / 100) ? String(request.specialOffer.platformCommissionRateBps / 100) : (request.specialOffer.platformCommissionRateBps / 100).toFixed(2).replace(/0+$/u, "").replace(/\.$/u, "")}%)`
                  : "FEASTA service fee"
              }
              value={`+${formatCurrency(request.specialOffer.providerFeeInCentavos / 100)}`}
            />
          )}
        </> : request.platformCommissionModel === "customer_paid_flat_v1" &&
          request.serviceSubtotalInCentavos != null &&
          request.platformFeeInCentavos != null ? (() => {
          const serviceDepositCentavos =
            request.remainingBalance > 0 && request.downPaymentAmount > 0
              ? Math.max(
                  0,
                  Math.min(
                    request.serviceSubtotalInCentavos,
                    Math.round(request.downPaymentAmount * 100) - request.platformFeeInCentavos,
                  ),
                )
              : null;
          const showServiceDeposit =
            serviceDepositCentavos !== null &&
            serviceDepositCentavos > 0 &&
            serviceDepositCentavos < request.serviceSubtotalInCentavos;
          const downPaymentPctLabel =
            request.downPaymentPercentage > 0 && request.downPaymentPercentage < 100
              ? ` (${Number.isInteger(request.downPaymentPercentage) ? String(request.downPaymentPercentage) : request.downPaymentPercentage.toFixed(1).replace(/\.0$/u, "")}%)`
              : "";
          return (
            <>
              <FinancialMetric label="Service subtotal" value={formatCurrency(request.serviceSubtotalInCentavos / 100)} />
              {showServiceDeposit ? (
                <FinancialMetric
                  label={`Service down payment${downPaymentPctLabel}`}
                  value={formatCurrency(serviceDepositCentavos / 100)}
                />
              ) : null}
              <FinancialMetric
                label={
                  request.platformCommissionRateBps
                    ? `FEASTA service fee (${Number.isInteger(request.platformCommissionRateBps / 100) ? String(request.platformCommissionRateBps / 100) : (request.platformCommissionRateBps / 100).toFixed(2).replace(/0+$/u, "").replace(/\.$/u, "")}%)`
                    : "FEASTA service fee"
                }
                value={`+${formatCurrency(request.platformFeeInCentavos / 100)}`}
              />
            </>
          );
        })() : null}
        <FinancialMetric
          label={
            request.specialOffer || request.platformCommissionModel === "customer_paid_flat_v1"
              ? "Total payable"
              : "Total service price"
          }
          value={formatCurrency(request.amount)}
        />
        {checkoutPresentation.currentAmount !== null ? <FinancialMetric label={checkoutPresentation.dueLabel} value={formatCurrency(checkoutPresentation.currentAmount)} /> : null}
        {!checkoutPresentation.showRemainingBalance &&
          request.settlementStatus !== "fully_settled" &&
          request.platformCommissionModel === "customer_paid_flat_v1" &&
          request.remainingBalance > 0 ? (
          <FinancialMetric
            label="Balance after down payment"
            value={formatCurrency(request.remainingBalance)}
          />
        ) : null}
        {request.settlementStatus === "fully_settled" &&
          request.outstandingAmountInCentavos === 0 ? (
          <FinancialMetric
            label="Remaining balance"
            value={formatCurrency(0)}
          />
        ) : null}
      </dl>
      <section
        aria-label="Service VAT information"
        className="rounded-xl border border-border bg-muted/20 p-3 text-sm"
      >
        {request.serviceVat?.status === "available" ? (
          request.serviceVat.taxType === "vat_registered" ? (
            <div className="grid min-w-0 gap-1">
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                <span className="min-w-0 font-medium">{request.specialOffer ? "Included provider VAT" : "Included provider VAT (12%)"}</span>
                <strong className="min-w-0 break-words tabular-nums">{formatCurrency(request.serviceVat.includedInPriceInCentavos / 100)}</strong>
              </div>
              <details className="rounded-lg border border-border p-2">
                <summary className="cursor-pointer font-semibold">Tax breakdown</summary>
                <div className="mt-2 flex min-w-0 flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                  <span className="min-w-0">VAT-exclusive service amount</span>
                  <strong className="min-w-0 break-words tabular-nums">
                    {formatCurrency(
                      ((request.platformCommissionModel === "customer_paid_flat_v1" &&
                        request.serviceSubtotalInCentavos != null
                        ? request.serviceSubtotalInCentavos
                        : request.specialOffer?.isCustomerPaid
                          ? request.specialOffer.subtotalInCentavos
                          : Math.round(request.amount * 100)) -
                        request.serviceVat.includedInPriceInCentavos) /
                        100,
                    )}
                  </strong>
                </div>
              </details>
              <p className="text-xs text-muted-foreground">
                VAT is already included in the provider&apos;s service price. No additional charge.
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Non-VAT service. No provider VAT is added to the listed service price.
            </p>
          )
        ) : (
          <p className="text-xs text-muted-foreground">
            {request.specialOffer
              ? "This booking has no verified provider VAT breakdown. Your accepted total still applies."
              : request.status === "pending"
                ? "VAT breakdown is confirmed once the provider accepts this booking."
                : "VAT breakdown unavailable for this booking."}
          </p>
        )}
      </section>
      {request.specialOffer && (
        <section className="rounded-xl border border-border bg-muted/20 p-3 text-sm">
          <p className="font-semibold">FEASTA service fee</p>
          {request.specialOffer.providerFeeInCentavos === null ? (
            <p className="text-muted-foreground">This booking has no recorded fee breakdown.</p>
          ) : request.specialOffer.isCustomerPaid ? (
            <p>
              {formatCurrency(request.specialOffer.providerFeeInCentavos / 100)} FEASTA service fee is included in your total payable. The provider receives 100% of the package subtotal.
            </p>
          ) : (
            <p>{formatCurrency(request.specialOffer.providerFeeInCentavos / 100)} provider commission, calculated on the total payable using FEASTA’s tiered caps. Customer charge {formatCurrency(0)}.</p>
          )}
        </section>
      )}
      {request.lifecycle?.initialPaymentExpired && request.status === "expired" ? (
        <div role="status" className="grid gap-2 rounded-xl border border-border p-3.5 text-sm">
          <p className="font-bold">Payment expired — Submit a new booking request</p>
          <p>The previous reservation is no longer valid. A new request is subject to current availability, prices and policies.</p>
          <Link className="font-bold underline underline-offset-2" href="/customer/providers">Submit a new booking request</Link>
        </div>
      ) : initialPaymentReview ? (
        <div role="status" className="grid gap-2 rounded-xl border border-border p-3.5 text-sm">
          <p className="font-bold">Payment verification required — Contact support</p>
          <p>FEASTA must verify the original reservation and payment records. Do not start another payment for this request.</p>
        </div>
      ) : paymentAction}
      {checkoutPresentation.showRemainingBalance ? (
        <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
          <FinancialMetric label="Deposit paid" value={formatCurrency((request.grossSettledAmountInCentavos ?? 0) / 100)} />
          <FinancialMetric label="Remaining balance" value={formatCurrency((request.outstandingAmountInCentavos ?? 0) / 100)} />
          {flexibleArranged ? (
            <FinancialMetric label="Balance schedule" value="Flexible — pay online or directly" />
          ) : request.remainingBalanceDueAt ? (
            <FinancialMetric label="Balance due" value={formatCustomerBalanceDeadline(request.remainingBalanceDueAt)} />
          ) : null}
        </dl>
      ) : null}
      {checkoutPresentation.showRemainingBalance && request.remainingBalanceStatus && request.remainingBalanceStatus !== "not_applicable" ? (
        <RemainingBalanceLifecycle request={request} />
      ) : null}

      {request.cancellationCutoff ? (
        <div className="rounded-xl border border-border bg-muted/20 p-3 text-xs leading-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-foreground">Cancellation cutoff</p>
            <span className="font-medium text-muted-foreground">
              {describeCancellationPolicyVersion(request.cancellationCutoff)}
            </span>
          </div>
          <p className="mt-0.5 text-muted-foreground">
            {describeCancellationCutoff(request.cancellationCutoff)}
          </p>
        </div>
      ) : null}

      {durableConfirmation ? (
        <section
          aria-label={`Payment summary for ${boundedText(request.providerName, "provider", 80)}`}
          className="grid min-w-0 gap-3 rounded-xl border border-border bg-muted/25 p-3.5"
        >
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h4 className="text-sm font-black">Payment</h4>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {paymentPresentation.description}
              </p>
            </div>
            <div className="shrink-0">
              <StatusBadge
                status={paymentPresentation.status}
                label={paymentPresentation.label}
              />
            </div>
          </div>

          {paymentPresentation.showPaidAt && request.paidAt ? (
            <PaymentDate label="Paid" value={request.paidAt} />
          ) : null}
          {paymentPresentation.showRefundedAt && request.refundedAt ? (
            <PaymentDate label="Refunded" value={request.refundedAt} />
          ) : null}

          {checkoutPresentation.showRemainingBalance ? (
            <p className="border-t border-border pt-3 text-xs leading-5 text-muted-foreground">
              Payment options will appear when they are available.
            </p>
          ) : null}
        </section>
      ) : null}

      {messageAction || providerAction ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {messageAction}
          {providerAction}
        </div>
      ) : null}
      {reviewAction}
      {changeRequestPanel}
      {cancellationStatus}
      {!initialPaymentReview &&
        request.status !== "expired" &&
        request.status !== "cancelled"
        ? cancellationAction
        : null}
      {complaintAction}

      <section
        className="grid min-w-0 gap-2.5"
        aria-label={`Services from ${boundedText(request.providerName, "provider", 80)}`}
      >
        <h4 className="text-sm font-bold">Included services</h4>
        {services.length > 0 ? (
          <ul className={cn(
            "grid gap-px overflow-hidden rounded-xl border border-border bg-border",
            !compact && "sm:grid-cols-2",
          )}>
            {services.map((service) => (
              <ServiceItem key={service.id} service={service} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-muted/35 px-3 py-2.5 text-sm text-muted-foreground">
            No itemized services were provided.
          </p>
        )}
      </section>

      {explanation ? (
        <aside className={cn(
          "rounded-xl border p-3.5",
          request.status === "rejected" ?
            "border-destructive/20 bg-destructive-subtle" :
            "border-border bg-muted/30",
        )}>
          <p className="text-sm font-bold">
            {request.status === "rejected" ? "Provider explanation" : "Cancellation explanation"}
          </p>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
            {explanation}
          </p>
        </aside>
      ) : null}

      {request.status === "rejected" && request.replacementStatus === "required" ? (
        <p className="flex min-w-0 items-start gap-2 rounded-xl border border-warning/25 bg-warning-subtle p-3 text-sm font-bold text-warning">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="break-words">
            This provider rejected the request. Review the reason above, or{" "}
            <Link className="underline underline-offset-2" href="/customer/providers">browse other providers</Link>{" "}
            for a new booking request.
          </span>
        </p>
      ) : null}
    </article>
  );
}

function RemainingBalanceLifecycle({
  request,
}: {
  request: CustomerBookingProviderRequest;
}) {
  const status =
    request.remainingBalanceStatus;

  if (!status) {
    return null;
  }

  const showOutstanding =
    request.settlementStatus ===
      "deposit_settled" ||
    request.settlementStatus ===
      "balance_payment_processing" ||
    request.settlementStatus ===
      "fully_settled";

  const flexibleArranged = isFlexibleArrangedPayment(request.arrangedPayment);
  const statusDisplayLabel =
    flexibleArranged && status === "not_due"
      ? "Flexible"
      : remainingBalanceStatusLabel(status);

  return (
    <section
      aria-label={`Remaining balance for ${boundedText(
        request.providerName,
        "provider",
        80,
      )}`}
      className="grid gap-3 rounded-xl border border-border bg-muted/25 p-3.5"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-sm font-black">
            Remaining balance
          </h4>

        </div>

        <span className="inline-flex shrink-0 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-bold">
          {statusDisplayLabel}
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
        <FinancialMetric
          label="Balance status"
          value={statusDisplayLabel}
        />

        {request.grossSettledAmountInCentavos !== null ? (
          <FinancialMetric
            label="Customer paid so far"
            value={formatCurrency(
              request.grossSettledAmountInCentavos /
                100,
            )}
          />
        ) : null}

        {showOutstanding &&
        request.outstandingAmountInCentavos !== null ? (
          <FinancialMetric
            label="Remaining to pay"
            value={formatCurrency(
              request.outstandingAmountInCentavos /
                100,
            )}
          />
        ) : null}

        {flexibleArranged ? (
          <FinancialMetric
            label="Balance schedule"
            value="Flexible (pay later)"
          />
        ) : request.remainingBalanceDueAt ? (
          <FinancialMetric
            label="Due"
            value={formatCustomerBalanceDeadline(
              request.remainingBalanceDueAt,
            )}
          />
        ) : null}

        {!flexibleArranged &&
        request.remainingBalanceGraceEndsAt &&
        (
          status === "grace_period" ||
          status === "overdue"
        ) ? (
          <FinancialMetric
            label="Overdue from"
            value={formatCustomerBalanceDeadline(
              request.remainingBalanceGraceEndsAt,
            )}
          />
        ) : null}
      </dl>

      <p className="text-xs leading-5 text-muted-foreground">
        {flexibleArranged
          ? "Pay online anytime from this booking, or settle directly with your caterer."
          : "Payment options will appear when they are available."}
      </p>
    </section>
  );
}

function remainingBalanceStatusLabel(
  status:
    CustomerBookingProviderRequest[
      "remainingBalanceStatus"
    ],
): string {
  switch (status) {
    case "not_applicable":
      return "No balance due";

    case "not_due":
      return "Not due";

    case "due_soon":
      return "Due soon";

    case "due":
      return "Due today";

    case "grace_period":
      return "Grace period";

    case "overdue":
      return "Overdue";

    case "paid":
      return "Paid";

    case "cancelled":
      return "Cancelled";

    default:
      return "Unavailable";
  }
}

function FinancialMetric({label, value}: {label: string; value: string}) {
  return (
    <div className="min-w-0 bg-card p-3">
      <dt className="text-[0.6875rem] font-semibold leading-4 text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1.5 break-words text-sm font-black tabular-nums sm:text-base">
        {value}
      </dd>
    </div>
  );
}

function PaymentDate({label, value}: {label: string; value: string}) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 text-sm">
      <dt className="font-semibold text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words font-bold">
        {formatBookingDateTime(value)}
      </dd>
    </dl>
  );
}

function ServiceItem({service}: {service: CustomerBookingService}) {
  return (
    <li className="flex min-w-0 items-start justify-between gap-2 bg-card px-3 py-2.5 text-sm sm:gap-3">
      <div className="min-w-0">
        <p className="break-words [overflow-wrap:anywhere] font-semibold">
          {boundedText(service.name, "Service", 120)}
        </p>
        {service.category ? (
          <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
            {formatBookingLabel(boundedText(service.category, "", 80))}
          </p>
        ) : null}
      </div>
      <span className="max-w-[45%] shrink-0 break-words text-right text-xs font-bold tabular-nums sm:max-w-none sm:text-sm">
        {formatCurrency(service.price)}
      </span>
    </li>
  );
}

function outcomeClassName(status: CustomerBookingProviderRequest["status"]): string {
  switch (status) {
    case "rejected":
    case "cancelled":
      return "border-destructive/20 bg-destructive-subtle text-destructive";
    case "expired":
      return "border-border bg-muted/40 text-foreground";
    case "pending":
    case "waiting_for_down_payment":
      return "border-warning/25 bg-warning-subtle text-warning";
    case "accepted":
    case "payment_processing":
      return "border-info/20 bg-info-subtle text-info";
    case "confirmed":
    case "in_progress":
    case "completed":
      return "border-success/20 bg-success-subtle text-success";
  }
}

export {
  CustomerBookingProviderRequestCard,
  type CustomerBookingProviderRequestCardProps,
};
