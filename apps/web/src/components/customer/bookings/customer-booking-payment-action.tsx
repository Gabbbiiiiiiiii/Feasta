"use client";
import type {CustomerPaymentChoice} from "@feasta/shared-types";
import {customerBookingPaymentPresentation, formatCustomerBalanceDeadline} from "@/lib/customer/bookings/customer-booking-payment-presentation";
import {CreditCard} from "lucide-react";
import {useId, useState} from "react";
import {formatCurrency} from "./booking-formatters";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import type {CustomerBookingDetails} from "@/lib/customer/bookings/customer-booking-types";
import {canStartCustomerBookingPayment, isCustomerBookingPaymentProcessing} from "@/lib/customer/bookings/customer-booking-payment";
import {isFlexibleArrangedPayment} from "@/lib/payments/arranged-payment-view";

type CustomAmountValidation =
  | {state: "empty"}
  | {state: "invalid"; message: string}
  | {
      state: "valid";
      centavos: number;
      remainingCentavos: number;
      choice: CustomerPaymentChoice;
    };

function validateCustomAmountInput(
  rawValue: string,
  bounds: {minInCentavos: number; maxInCentavos: number} | null | undefined,
): CustomAmountValidation {
  if (!bounds) return {state: "empty"};
  const cleaned = rawValue.replace(/,/gu, "").trim();
  if (!cleaned) return {state: "empty"};
  if (!/^\d+(?:\.\d{1,2})?$/u.test(cleaned)) {
    return {
      state: "invalid",
      message: "Enter a valid amount in pesos (up to 2 decimal places).",
    };
  }
  const amount = Number(cleaned);
  const centavos = Math.round(amount * 100);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(centavos) || centavos <= 0) {
    return {
      state: "invalid",
      message: "Enter a valid positive amount.",
    };
  }
  if (centavos < bounds.minInCentavos) {
    return {
      state: "invalid",
      message: `Amount cannot be below the required deposit of ${formatCurrency(bounds.minInCentavos / 100)}.`,
    };
  }
  if (centavos > bounds.maxInCentavos) {
    return {
      state: "invalid",
      message: `Amount cannot exceed the full payment amount of ${formatCurrency(bounds.maxInCentavos / 100)}.`,
    };
  }
  return {
    state: "valid",
    centavos,
    remainingCentavos: bounds.maxInCentavos - centavos,
    choice: centavos === bounds.maxInCentavos ? "full" : "minimum",
  };
}

export function CustomerBookingPaymentAction({
  request,
  bookingId,
  paymentRequestId,
  paymentRequestChoice,
  onPay,
}: {
  request: CustomerBookingDetails["providerRequests"][number];
  bookingId: string;
  paymentRequestId: string | null;
  paymentRequestChoice: CustomerPaymentChoice | null;
  onPay: (
    providerRequestId: string,
    paymentChoice: CustomerPaymentChoice,
    customAmountInCentavos?: number,
  ) => void;
}) {
  const customInputId = useId();
  const customErrorId = useId();
  const customHelpId = useId();
  const [customAmountInput, setCustomAmountInput] = useState("");
  const [activeSubmissionMode, setActiveSubmissionMode] = useState<
    "standard" | "custom" | null
  >(null);

  if (isCustomerBookingPaymentProcessing(request)) {
    return (
      <div
        className="rounded-xl border border-info/20 bg-info-subtle p-3.5"
        role="status"
      >
        <p className="text-sm font-bold text-info">Payment processing</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Your payment is being confirmed. You cannot start another payment yet.
        </p>
      </div>
    );
  }

  if (!canStartCustomerBookingPayment(request, bookingId)) return undefined;

  const presentation = customerBookingPaymentPresentation(request);
  const requestLoading =
    paymentRequestId === request.providerRequestId;
  const customBounds = request.customPaymentBounds ?? null;
  const hasCustomAmountOption =
    customBounds !== null &&
    customBounds.minInCentavos > 0 &&
    customBounds.minInCentavos < customBounds.maxInCentavos;
  const customValidation = validateCustomAmountInput(
    customAmountInput,
    hasCustomAmountOption ? customBounds : null,
  );
  const hasMultipleOptions =
    request.checkoutOptions.length > 1 || hasCustomAmountOption;

  const arrangedAccepted = request.arrangedPayment?.status === "accepted";
  const flexibleArranged = isFlexibleArrangedPayment(request.arrangedPayment);
  const isCustomerPaidFee = request.platformCommissionModel === "customer_paid_flat_v1";
  const onlyFullPayment = request.checkoutOptions.length === 1 &&
    request.checkoutOptions[0]?.choice === "full" &&
    !hasCustomAmountOption;

  return (
    <div className="grid gap-2 border-t border-border pt-4">
      {onlyFullPayment ? (
        <p className="text-sm font-bold">Full payment required</p>
      ) : null}
      {onlyFullPayment && request.initialPaymentExplanation ? (
        <p className="text-xs leading-5 text-muted-foreground">{customerPaymentExplanation(request.initialPaymentExplanation)}</p>
      ) : null}
      {presentation.hasBothInitialOptions || hasCustomAmountOption ? (
        <p className="text-sm font-bold">Payment options</p>
      ) : null}
      {hasMultipleOptions ? (
        <p className="text-xs leading-5 text-muted-foreground">
          {arrangedAccepted
            ? "Pay your arranged deposit now or settle the entire booking upfront."
            : hasCustomAmountOption
              ? presentation.hasBothInitialOptions
                ? "Choose the required deposit, enter a custom amount between the deposit and full payment, or pay in full now."
                : "Pay the required deposit or enter a custom amount between the deposit and full payment."
              : "Choose a deposit or pay the entire service price now."}
        </p>
      ) : null}
      {request.checkoutOptions.map((option) => <section key={option.choice} aria-label={option.choice === "minimum" ? (arrangedAccepted ? "Pay arranged deposit" : "Pay deposit") : option.choice === "full" ? "Pay in full" : "Pay remaining balance"} className="grid min-w-0 gap-3 overflow-hidden rounded-xl border border-border bg-muted/25 p-3.5 sm:p-4">
        <h4 className="break-words text-sm font-bold">{option.choice === "minimum" ? (arrangedAccepted ? "Pay arranged deposit" : "Pay deposit") : option.choice === "full" ? "Pay in full" : "Pay remaining balance"}</h4>
        <p className="min-w-0 break-words [overflow-wrap:anywhere] text-lg font-bold tabular-nums">{formatCurrency(option.amount)}{option.choice === "minimum" ? " now" : ""}</p>
        {option.choice === "minimum" ? <div className="grid gap-1 text-xs text-muted-foreground">
          <p>{arrangedAccepted
            ? (isCustomerPaidFee
              ? "Includes your arranged deposit and the full FEASTA service fee."
              : "Agreed first payment under your arranged payment terms.")
            : Math.round(request.amount * request.downPaymentPercentage) === Math.round(option.amount * 100)
              ? String(request.downPaymentPercentage) + "% of the service price"
              : "Includes the deposit and any services payable upfront."}</p>
          <p>Remaining after payment: {formatCurrency(presentation.prospectiveBalance ?? 0)}{isCustomerPaidFee ? " (₱0.00 FEASTA fee)" : ""}</p>
          {flexibleArranged ? (
            <p>Remaining balance schedule: Flexible — pay online anytime or directly with your caterer</p>
          ) : request.remainingBalanceDueAt ? (
            <p>Balance due: {formatCustomerBalanceDeadline(request.remainingBalanceDueAt)}</p>
          ) : null}
        </div> : option.choice === "full" ? <p className="text-xs text-muted-foreground">Pay the entire service price now, including the FEASTA service fee. No remaining balance after this payment.</p>
          : option.choice === "remaining_balance" ? <p className="text-xs text-muted-foreground">Pay the remaining service balance. The FEASTA service fee was already collected with your first payment.</p>
          : null}
        <Button
        key={option.choice}
        fullWidth
        loading={
          requestLoading &&
          activeSubmissionMode !== "custom" &&
          paymentRequestChoice === option.choice
        }
        loadingLabel="Preparing secure checkout…"
        disabled={paymentRequestId !== null}
        onClick={() => {
          setActiveSubmissionMode("standard");
          void onPay(request.providerRequestId, option.choice);
        }}
      >
        <CreditCard aria-hidden="true" className="size-5" />
        Pay {option.choice === "remaining_balance" ? "balance " : option.choice === "minimum" ? (arrangedAccepted ? "arranged deposit " : "deposit ") : option.choice === "full" && !onlyFullPayment ? "full " : ""}{formatCurrency(option.amount)}
      </Button></section>)}
      {hasCustomAmountOption && customBounds ? (
        <section
          aria-label="Pay custom amount"
          className="grid min-w-0 gap-3 overflow-hidden rounded-xl border border-border bg-muted/25 p-3.5 sm:p-4"
        >
          <h4 className="break-words text-sm font-bold">Pay custom amount</h4>
          <p id={customHelpId} className="text-xs text-muted-foreground">
            Enter an amount between {formatCurrency(customBounds.minInCentavos / 100)} (deposit) and {formatCurrency(customBounds.maxInCentavos / 100)} (full payment).
          </p>
          <div className="grid gap-1.5">
            <label
              htmlFor={customInputId}
              className="text-xs font-semibold text-foreground"
            >
              Custom amount (PHP)
            </label>
            <Input
              id={customInputId}
              type="number"
              inputMode="decimal"
              min={customBounds.minInCentavos / 100}
              max={customBounds.maxInCentavos / 100}
              step="0.01"
              value={customAmountInput}
              disabled={paymentRequestId !== null}
              placeholder={`${(customBounds.minInCentavos / 100).toFixed(2)} – ${(customBounds.maxInCentavos / 100).toFixed(2)}`}
              aria-invalid={customValidation.state === "invalid" || undefined}
              aria-describedby={
                customValidation.state === "invalid"
                  ? `${customHelpId} ${customErrorId}`
                  : customHelpId
              }
              onChange={(event) => setCustomAmountInput(event.target.value)}
            />
            {customValidation.state === "invalid" ? (
              <p
                id={customErrorId}
                role="alert"
                className="text-xs font-medium text-destructive"
              >
                {customValidation.message}
              </p>
            ) : customValidation.state === "valid" ? (
              <div className="grid gap-1 text-xs text-muted-foreground">
                {customValidation.remainingCentavos === 0 ? (
                  <p>
                    Settles the full booking amount now. No remaining balance after this payment.
                  </p>
                ) : (
                  <>
                    <p>
                      Remaining after payment:{" "}
                      {formatCurrency(customValidation.remainingCentavos / 100)}
                      {isCustomerPaidFee ? " (₱0.00 FEASTA fee)" : ""}
                    </p>
                    {request.remainingBalanceDueAt ? (
                      <p>
                        Balance due:{" "}
                        {formatCustomerBalanceDeadline(request.remainingBalanceDueAt)}
                      </p>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </div>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            loading={requestLoading && activeSubmissionMode === "custom"}
            loadingLabel="Preparing secure checkout…"
            disabled={
              paymentRequestId !== null || customValidation.state !== "valid"
            }
            onClick={() => {
              if (customValidation.state !== "valid") return;
              setActiveSubmissionMode("custom");
              void onPay(
                request.providerRequestId,
                customValidation.choice,
                customValidation.centavos,
              );
            }}
          >
            <CreditCard aria-hidden="true" className="size-5" />
            {customValidation.state === "valid"
              ? `Pay custom amount ${formatCurrency(customValidation.centavos / 100)}`
              : "Pay custom amount"}
          </Button>
        </section>
      ) : null}
      <p className="text-xs leading-5 text-muted-foreground">
        You&apos;ll continue to secure payment checkout. FEASTA will update your booking after the payment is confirmed.
      </p>
    </div>
  );
}


/** Reword the saved explanation without reading a clock or changing its acceptance-time meaning. */
function customerPaymentExplanation(explanation: string): string {
  const shortNotice = /^Full payment is required because fewer than (\d+) (days?|hours?) remained before the event when this booking was accepted\.$/u.exec(explanation);
  if (shortNotice) {
    return `Because your event was less than ${shortNotice[1]} ${shortNotice[2]} away when this booking was accepted, the full amount must be paid to continue.`;
  }
  return explanation === "Full payment is required for this booking under its saved payment policy."
    ? "The full amount must be paid to continue with this booking."
    : explanation;
}
