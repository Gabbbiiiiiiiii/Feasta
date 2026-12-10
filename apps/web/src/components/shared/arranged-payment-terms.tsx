import type {ArrangedPaymentView} from "@/lib/payments/arranged-payment-view";

const currency = new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"});
const dateTime = new Intl.DateTimeFormat("en-PH", {dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila"});

export function ArrangedPaymentTerms({offer}: {offer: ArrangedPaymentView}) {
  const remaining = offer.remainingBalanceInCentavos ?? offer.grossInCentavos - offer.upfrontInCentavos;
  const hasCustomerFeeBreakdown =
    offer.schemaVersion === 2 &&
    typeof offer.serviceDepositInCentavos === "number" &&
    typeof offer.platformFeeInCentavos === "number" &&
    offer.platformFeeInCentavos > 0;

  return (
    <dl className="grid gap-2.5 text-sm">
      <div className="grid gap-0.5">
        <dt className="font-semibold text-foreground">First payment</dt>
        <dd className="tabular-nums text-foreground">
          <span className="font-semibold">{currency.format(offer.upfrontInCentavos / 100)}</span>
          {offer.schemaVersion === 1 && offer.initialDueAt
            ? ` due ${dateTime.format(new Date(offer.initialDueAt))} (Manila time)`
            : null}
        </dd>
        {hasCustomerFeeBreakdown ? (
          <dd className="text-xs text-muted-foreground">
            Includes {currency.format(offer.serviceDepositInCentavos! / 100)} custom deposit +{" "}
            {currency.format(offer.platformFeeInCentavos! / 100)} FEASTA service fee
          </dd>
        ) : null}
      </div>

      <div className="grid gap-0.5">
        <dt className="font-semibold text-foreground">Remaining balance</dt>
        <dd className="tabular-nums text-foreground">
          <span className="font-semibold">{currency.format(remaining / 100)}</span>
          {offer.schemaVersion === 1 && offer.balanceDueAt
            ? ` due ${dateTime.format(new Date(offer.balanceDueAt))} (Manila time)`
            : null}
        </dd>
        {offer.schemaVersion === 2 ? (
          <dd className="text-xs text-muted-foreground">
            {offer.balanceSchedule === "flexible"
              ? "Flexible — pay online anytime or directly with your caterer"
              : "Due 24 hours before the event"}
            {hasCustomerFeeBreakdown ? " · ₱0.00 FEASTA service fee" : ""}
          </dd>
        ) : null}
      </div>
    </dl>
  );
}
