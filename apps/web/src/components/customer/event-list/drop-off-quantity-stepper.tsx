"use client";

import {Minus, Plus} from "lucide-react";

import {cn} from "@/lib/utils";

export function DropOffQuantityStepper({
  quantity,
  maxQuantity,
  packageName,
  disabled = false,
  saving = false,
  compact = false,
  onChange,
}: {
  quantity: number;
  maxQuantity: number;
  packageName: string;
  disabled?: boolean;
  saving?: boolean;
  compact?: boolean;
  onChange: (nextQuantity: number) => void;
}) {
  const safeMax = Math.max(1, Math.min(100, Math.floor(maxQuantity)));
  const safeQty = Math.max(1, Math.min(safeMax, Math.floor(quantity)));
  const atMin = safeQty <= 1;
  const atMax = safeQty >= safeMax;

  if (safeMax <= 1) {
    return (
      <p className="text-[11px] font-medium text-feasta-text-secondary">
        Drop-Off &middot; 1 package max per order
      </p>
    );
  }

  return (
    <div className={cn("space-y-1", compact ? "" : "pt-0.5")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-feasta-text-secondary">
            Qty
          </span>

          <div
            role="group"
            aria-label={`Drop-Off order quantity for ${packageName}`}
            className="inline-flex items-center rounded-full border border-feasta-border-soft bg-feasta-canvas p-0.5"
          >
            <button
              type="button"
              disabled={disabled || atMin}
              aria-label={`Decrease quantity for ${packageName}`}
              onClick={() => onChange(Math.max(1, safeQty - 1))}
              className="grid size-7 place-items-center rounded-full text-foreground outline-none transition-colors hover:bg-white hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Minus aria-hidden="true" className="size-3.5" strokeWidth={2.2} />
            </button>

            <span
              data-testid="drop-off-qty-value"
              aria-live="polite"
              className="min-w-[2rem] px-1.5 text-center text-xs font-bold tabular-nums text-foreground"
            >
              {safeQty}
            </span>

            <button
              type="button"
              disabled={disabled || atMax}
              aria-label={`Increase quantity for ${packageName}`}
              onClick={() => onChange(Math.min(safeMax, safeQty + 1))}
              className="grid size-7 place-items-center rounded-full text-foreground outline-none transition-colors hover:bg-white hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Plus aria-hidden="true" className="size-3.5" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <span className="text-[11px] font-medium text-feasta-text-secondary">
          {saving ? "Saving…" : `Drop-Off · Max ${safeMax} per order`}
        </span>
      </div>

      {atMax ? (
        <p
          role="status"
          aria-live="polite"
          className="text-[11px] font-medium text-amber-800"
        >
          Max {safeMax} packages per order reached.
        </p>
      ) : null}
    </div>
  );
}
