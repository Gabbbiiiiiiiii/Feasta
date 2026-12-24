import {
  formatOfferingDiscountBadge,
  type BookingDiscountSnapshot,
} from "@feasta/shared-types";
import {Tag} from "lucide-react";

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

export function BookingDiscountSummary({
  discountSnapshot,
  compact = false,
}: {
  discountSnapshot: BookingDiscountSnapshot | null | undefined;
  compact?: boolean;
}) {
  if (!discountSnapshot || discountSnapshot.totalDiscountInCentavos <= 0) {
    return null;
  }

  const primaryItem = discountSnapshot.items[0];
  const label =
    discountSnapshot.items.length === 1 && primaryItem
      ? `${primaryItem.title} (${formatOfferingDiscountBadge({
          discountType: primaryItem.discountType,
          discountPercentage: primaryItem.discountPercentage,
          discountAmountInCentavos: primaryItem.discountAmountInCentavos,
        })})`
      : `${discountSnapshot.items.length} promo discounts applied`;

  return (
    <div
      className={[
        "grid gap-1.5 rounded-xl border border-primary/20 bg-primary-tint/40 text-xs",
        compact ? "p-2.5" : "p-3",
      ].join(" ")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-primary-strong">
          <Tag aria-hidden="true" className="size-3.5 shrink-0" />
          Promo applied: {label}
        </span>
        <span className="font-extrabold tabular-nums text-primary-strong">
          -{formatPhp(discountSnapshot.totalDiscountInCentavos)}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
        <span>
          Original service subtotal:{" "}
          <span className="line-through tabular-nums">
            {formatPhp(discountSnapshot.originalServiceSubtotalInCentavos)}
          </span>
        </span>
        <span className="font-semibold text-foreground tabular-nums">
          Discounted subtotal:{" "}
          {formatPhp(discountSnapshot.discountedServiceSubtotalInCentavos)}
        </span>
      </div>
    </div>
  );
}
