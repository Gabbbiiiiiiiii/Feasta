"use client";

import {SlidersHorizontal} from "lucide-react";
import {useId, useRef, useState, type FormEvent} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {respondToArrangedPayment} from "@/lib/payments/arranged-payment-client";
import type {ArrangedPaymentBalanceSchedule} from "@/lib/payments/arranged-payment-view";
import type {ProviderRequestListItem} from "@/lib/provider/requests/provider-request-types";
import {ArrangedPaymentTerms} from "@/components/shared/arranged-payment-terms";
import {cn} from "@/lib/utils";

const currency = new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"});

function formatCentavosInput(centavos: number): string {
  return (centavos / 100).toFixed(centavos % 100 === 0 ? 0 : 2);
}

export function ProviderArrangedPayment({request, onSaved, disabled, embedded = false}: {
  request: ProviderRequestListItem;
  onSaved?: () => void | Promise<void>;
  disabled: boolean;
  embedded?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [depositAmount, setDepositAmount] = useState("");
  const [balanceSchedule, setBalanceSchedule] = useState<ArrangedPaymentBalanceSchedule>("flexible");
  const [busyAction, setBusyAction] = useState<"offer" | "withdraw" | null>(null);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const fieldPrefix = useId();
  const depositId = `${fieldPrefix}-deposit`;
  const depositHintId = `${fieldPrefix}-deposit-hint`;

  const offer = request.arrangedPayment;
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cutoffIso = request.arrangedAcceptanceCutoffAt ?? null;
  const cutoffMs = cutoffIso ? Date.parse(cutoffIso) : Number.NaN;
  const offerInitialMs = offer?.initialDueAt ? Date.parse(offer.initialDueAt) : Number.NaN;
  const offerActive = offer?.status === "offered" && (
    offer.schemaVersion === 1
      ? Number.isFinite(offerInitialMs) && offerInitialMs > nowMs
      : !Number.isFinite(cutoffMs) || cutoffMs > nowMs
  );
  const offered = request.status === "pending" && offerActive;
  const expiredOffer = request.status === "pending" && offer?.status === "offered" && !offerActive;

  const isCustomerPaidFee = Boolean(request.isCustomerPaidFee);
  const serviceSubtotalCentavos =
    request.serviceSubtotalInCentavos ??
    Math.round((isCustomerPaidFee ? request.providerNetAmount : request.amount) * 100);
  const platformFeeCentavos =
    request.platformFeeInCentavos ??
    (isCustomerPaidFee ? Math.round(Math.max(0, request.commissionAmount) * 100) : 0);
  const grossCentavos =
    request.grossAmountInCentavos ?? (serviceSubtotalCentavos + platformFeeCentavos);

  const trimmedDeposit = depositAmount.trim();
  const parsedDepositCentavos = /^\d+(?:\.\d{1,2})?$/u.test(trimmedDeposit)
    ? Math.round(Number(trimmedDeposit) * 100)
    : Number.NaN;
  const depositValid =
    Number.isSafeInteger(parsedDepositCentavos) &&
    parsedDepositCentavos >= 100 &&
    serviceSubtotalCentavos - parsedDepositCentavos >= 100;
  const maxDepositCentavos = Math.max(0, serviceSubtotalCentavos - 100);
  const customerFirstPaymentPreview = depositValid ? parsedDepositCentavos + platformFeeCentavos : null;
  const remainingBalancePreview = depositValid ? serviceSubtotalCentavos - parsedDepositCentavos : null;

  const depositValidationMessage = trimmedDeposit && !depositValid
    ? `Enter a deposit from ₱1.00 up to ${currency.format(maxDepositCentavos / 100)} so at least ₱1.00 remains for the balance.`
    : null;

  const valid = depositValid && (balanceSchedule === "flexible" || balanceSchedule === "standard");
  const busy = busyAction !== null;

  if (!request.canOfferArrangedPayment && offer?.status !== "accepted") return null;

  function openEditor() {
    setNowMs(Date.now());
    setError("");
    if (offered && offer) {
      const existingDeposit =
        offer.schemaVersion === 2 && typeof offer.serviceDepositInCentavos === "number"
          ? offer.serviceDepositInCentavos
          : Math.max(100, offer.upfrontInCentavos - platformFeeCentavos);
      setDepositAmount(formatCentavosInput(existingDeposit));
      setBalanceSchedule(offer.balanceSchedule);
    } else {
      setBalanceSchedule("flexible");
    }
    setEditing(true);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!valid || pending.current || disabled) return;
    await save("offer", {
      action: "offerArrangement",
      serviceDepositInCentavos: parsedDepositCentavos,
      balanceSchedule,
    });
  }

  async function save(kind: "offer" | "withdraw", response: Parameters<typeof respondToArrangedPayment>[1]) {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusyAction(kind);
    setError("");
    try {
      await respondToArrangedPayment(request.id, response);
      setEditing(false);
      await onSaved?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save the arranged payment offer.");
    } finally {
      pending.current = false;
      setBusyAction(null);
    }
  }

  const printableTerms = offer?.status === "accepted" || offered;
  const compactButtonOnly =
    embedded &&
    !editing &&
    !printableTerms &&
    !expiredOffer &&
    offer?.status !== "declined" &&
    offer?.status !== "withdrawn";

  if (compactButtonOnly) {
    return (
      <section
        data-print-hidden=""
        className="grid gap-2 print:hidden"
        aria-label="Arranged payment"
      >
        <Button
          type="button"
          variant="secondary"
          fullWidth
          className="min-h-10 rounded-xl font-semibold"
          disabled={busy || disabled}
          onClick={openEditor}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          Offer arranged payment
        </Button>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </section>
    );
  }

  return (
    <section
      data-print-hidden={printableTerms ? undefined : ""}
      data-print-card={printableTerms ? "" : undefined}
      className={
        embedded
          ? `grid gap-3 rounded-xl border border-border/80 bg-muted/20 p-4${printableTerms ? "" : " print:hidden"}`
          : `grid gap-3 rounded-card border border-border bg-card p-4 sm:p-5${printableTerms ? "" : " print:hidden"}`
      }
      aria-label="Arranged payment"
    >
      {offer?.status === "accepted" ? (
        <>
          <h3 className="text-sm font-semibold">Arranged payment accepted</h3>
          <ArrangedPaymentTerms offer={offer} />
        </>
      ) : (
        <>
          {offered && offer ? (
            <>
              <h3 className="text-sm font-semibold">Awaiting customer response</h3>
              <ArrangedPaymentTerms offer={offer} />
            </>
          ) : (
            <div className="grid gap-1">
              <h3 className="text-sm font-semibold">Arranged payment</h3>
              <p className="text-xs leading-5 text-muted-foreground">
                Offer a custom deposit for this request only — ideal for relatives, close friends, or loyal customers. Your package&apos;s standard terms won&apos;t change.
              </p>
            </div>
          )}

          {expiredOffer ? (
            <p role="status" className="rounded-lg border border-warning/25 bg-warning-subtle px-3 py-2 text-xs text-warning">
              Your previous arranged payment offer expired without a response. Send a new offer or accept with standard terms.
            </p>
          ) : null}
          {offer?.status === "declined" ? (
            <p role="status" className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              The customer declined your arranged payment offer. You can send a revised offer or accept with standard terms.
            </p>
          ) : null}
          {offer?.status === "withdrawn" ? (
            <p role="status" className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              You withdrew the previous arranged payment offer.
            </p>
          ) : null}

          {editing ? (
            <form data-print-hidden="" className="grid gap-3.5 print:hidden" onSubmit={send}>
              <div className="grid gap-1.5 rounded-lg border border-border bg-card px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-muted-foreground">
                    {isCustomerPaidFee ? "Your service total" : "Booking total"}
                  </span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {currency.format(serviceSubtotalCentavos / 100)}
                  </span>
                </div>
                {isCustomerPaidFee && platformFeeCentavos > 0 ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-muted-foreground">FEASTA service fee (paid by customer)</span>
                      <span className="font-medium tabular-nums text-foreground">
                        +{currency.format(platformFeeCentavos / 100)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-1.5">
                      <span className="font-medium text-foreground">Customer total</span>
                      <span className="font-semibold tabular-nums text-foreground">
                        {currency.format(grossCentavos / 100)}
                      </span>
                    </div>
                  </>
                ) : null}
              </div>

              <div className="grid gap-1.5 text-sm">
                <label htmlFor={depositId} className="font-medium">
                  Custom deposit (your share, PHP)
                </label>
                <Input
                  id={depositId}
                  aria-describedby={customerFirstPaymentPreview !== null || depositValidationMessage ? depositHintId : undefined}
                  aria-invalid={Boolean(depositValidationMessage)}
                  inputMode="decimal"
                  placeholder="e.g. 1000"
                  value={depositAmount}
                  onChange={(event) => setDepositAmount(event.target.value)}
                  required
                  disabled={busy}
                />
                {depositValidationMessage ? (
                  <p id={depositHintId} role="alert" className="text-xs text-destructive">
                    {depositValidationMessage}
                  </p>
                ) : customerFirstPaymentPreview !== null && remainingBalancePreview !== null ? (
                  <div
                    id={depositHintId}
                    className="grid gap-1 rounded-lg border border-primary/20 bg-primary-tint/30 px-3 py-2 text-xs"
                  >
                    <p className="text-foreground">
                      Customer first payment:{" "}
                      <strong className="tabular-nums">{currency.format(customerFirstPaymentPreview / 100)}</strong>
                      {isCustomerPaidFee && platformFeeCentavos > 0 ? (
                        <span className="text-muted-foreground">
                          {" "}({currency.format(parsedDepositCentavos / 100)} deposit +{" "}
                          {currency.format(platformFeeCentavos / 100)} FEASTA service fee)
                        </span>
                      ) : null}
                    </p>
                    <p className="text-foreground">
                      Remaining balance:{" "}
                      <strong className="tabular-nums">{currency.format(remainingBalancePreview / 100)}</strong>
                      {isCustomerPaidFee ? (
                        <span className="text-muted-foreground"> (100% yours · ₱0.00 FEASTA fee)</span>
                      ) : null}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Leave at least ₱1.00 for the deposit and ₱1.00 for the remaining balance.
                    {isCustomerPaidFee && platformFeeCentavos > 0
                      ? " FEASTA's service fee is automatically added to the first payment."
                      : ""}
                  </p>
                )}
              </div>

              <fieldset className="grid gap-2 border-0 p-0">
                <legend className="text-sm font-medium text-foreground">
                  Remaining balance schedule
                </legend>
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition-colors",
                    balanceSchedule === "flexible"
                      ? "border-primary bg-primary-tint/30"
                      : "border-border bg-card hover:bg-muted/30",
                  )}
                >
                  <input
                    type="radio"
                    name={`${fieldPrefix}-schedule`}
                    value="flexible"
                    checked={balanceSchedule === "flexible"}
                    disabled={busy}
                    onChange={() => setBalanceSchedule("flexible")}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span className="grid gap-0.5">
                    <span className="font-semibold text-foreground">Flexible (pay later)</span>
                    <span className="leading-5 text-muted-foreground">
                      Customer can pay online anytime or pay you directly (e.g., on event day or after the event). Your event proceeds without payment blocks.
                    </span>
                  </span>
                </label>

                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition-colors",
                    balanceSchedule === "standard"
                      ? "border-primary bg-primary-tint/30"
                      : "border-border bg-card hover:bg-muted/30",
                  )}
                >
                  <input
                    type="radio"
                    name={`${fieldPrefix}-schedule`}
                    value="standard"
                    checked={balanceSchedule === "standard"}
                    disabled={busy}
                    onChange={() => setBalanceSchedule("standard")}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span className="grid gap-0.5">
                    <span className="font-semibold text-foreground">Before the event (standard)</span>
                    <span className="leading-5 text-muted-foreground">
                      Remaining balance is due 24 hours before the event.
                    </span>
                  </span>
                </label>
              </fieldset>

              <p className="text-xs leading-5 text-muted-foreground">
                The customer will review and accept these terms, then pay the first payment through FEASTA within the standard payment window to confirm the booking.
              </p>

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="ghost" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={!valid || disabled || busy}
                  loading={busyAction === "offer"}
                  loadingLabel="Sending offer…"
                >
                  Send arranged payment
                </Button>
              </div>
            </form>
          ) : (
            <div data-print-hidden="" className="flex flex-wrap gap-2 print:hidden">
              <Button type="button" variant="secondary" disabled={busy || disabled} onClick={openEditor}>
                {offered ? "Replace offer" : "Offer arranged payment"}
              </Button>
              {offered && offer ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || disabled}
                  loading={busyAction === "withdraw"}
                  loadingLabel="Withdrawing…"
                  onClick={() => void save("withdraw", {action: "withdrawArrangement", offerId: offer.id})}
                >
                  Withdraw offer
                </Button>
              ) : null}
            </div>
          )}
        </>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </section>
  );
}
