"use client";

import {Info} from "lucide-react";
import {useEffect, useId, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";

type PackagePaymentTermsSource = {
  paymentPolicy?: "full_payment" | "deposit_then_balance" | null;
  fullPaymentAllowed?: boolean | null;
  customAmountAllowed?: boolean | null;
  depositPercentage?: number | null;
  balanceDueDaysBeforeEvent?: number | null;
};

type PaymentTermsModel = {
  deposit: boolean;
  bothAllowed: boolean;
  customAmountAllowed: boolean;
  timing: string;
  depositDetail: string;
};

function paymentTermsModel(source: PackagePaymentTermsSource): PaymentTermsModel | null {
  const deposit = source.paymentPolicy === "deposit_then_balance";
  if (!deposit && source.paymentPolicy !== "full_payment") return null;
  const days = source.balanceDueDaysBeforeEvent;
  return {
    deposit,
    bothAllowed: deposit && source.fullPaymentAllowed === true,
    customAmountAllowed: deposit && source.customAmountAllowed === true,
    timing: days != null && days !== 1 ? String(days) + " days" : "24 hours",
    depositDetail: source.depositPercentage != null
      ? "Pay " + String(source.depositPercentage) + "% first, then the remaining balance"
      : "Pay a down payment first, then the remaining balance",
  };
}

function policyBadgeLabel(model: PaymentTermsModel, depositPrefix = ""): string {
  if (!model.deposit) return depositPrefix ? "Full Payment" : "Full payment";
  if (model.bothAllowed && model.customAmountAllowed) {
    return `${depositPrefix}Down Payment, Custom Amount & Full Payment`;
  }
  if (model.customAmountAllowed) {
    return `${depositPrefix}Down Payment & Custom Amount`;
  }
  if (model.bothAllowed) {
    return `${depositPrefix}Down Payment & Full Payment`;
  }
  return `${depositPrefix}Down Payment`;
}

function PaymentTermsDetails({
  model,
  compact = false,
}: {
  model: PaymentTermsModel;
  compact?: boolean;
}) {
  if (!model.deposit) {
    return (
      <p className={compact ? "text-[11px] leading-4 text-muted-foreground" : "text-muted-foreground"}>
        100% due after booking acceptance
      </p>
    );
  }
  if (compact) {
    return (
      <dl className="grid gap-1 text-[11px] leading-4 text-muted-foreground">
        <div>
          <dt className="inline font-semibold text-foreground">Down payment</dt>
          <span aria-hidden="true"> &middot; </span>
          <dd className="inline">{model.depositDetail}</dd>
        </div>
        {model.customAmountAllowed ? (
          <div>
            <dt className="inline font-semibold text-foreground">Custom amount</dt>
            <span aria-hidden="true"> &middot; </span>
            <dd className="inline">Customers may pay any amount between the down payment and full payment</dd>
          </div>
        ) : null}
        {model.bothAllowed ? (
          <div>
            <dt className="inline font-semibold text-foreground">Full payment</dt>
            <span aria-hidden="true"> &middot; </span>
            <dd className="inline">Customers may also pay 100% upfront</dd>
          </div>
        ) : null}
        <div>
          <dt className="inline font-semibold text-foreground">Balance due</dt>
          <span aria-hidden="true"> &middot; </span>
          <dd className="inline">Remaining balance is due {model.timing} before the event</dd>
        </div>
      </dl>
    );
  }
  return (
    <dl className="grid gap-1.5 text-muted-foreground">
      <div className="grid gap-0.5">
        <dt className="font-semibold text-foreground">Down payment</dt>
        <dd className="leading-5">{model.depositDetail}</dd>
      </div>
      {model.customAmountAllowed ? (
        <div className="grid gap-0.5">
          <dt className="font-semibold text-foreground">Custom amount</dt>
          <dd className="leading-5">Customers may pay any amount between the down payment and full payment</dd>
        </div>
      ) : null}
      {model.bothAllowed ? (
        <div className="grid gap-0.5">
          <dt className="font-semibold text-foreground">Full payment</dt>
          <dd className="leading-5">Customers may also pay 100% upfront</dd>
        </div>
      ) : null}
      <div className="grid gap-0.5">
        <dt className="font-semibold text-foreground">Balance due</dt>
        <dd className="leading-5">Remaining balance is due {model.timing} before the event</dd>
      </div>
    </dl>
  );
}

/** Normal package terms, independent of a booking's checkout eligibility. Version 2 uses the canonical 24-hour deadline. */
export function PackagePaymentTerms({
  source,
  compact = false,
}: {
  source: PackagePaymentTermsSource;
  compact?: boolean;
}) {
  const model = paymentTermsModel(source);
  if (!model) return null;

  return (
    <div
      className={
        compact
          ? "grid gap-1.5 rounded-xl border border-primary/15 bg-feasta-canvas p-2.5 text-xs"
          : "grid gap-2 rounded-xl border border-primary/15 bg-secondary p-3 text-xs"
      }
      aria-label="Payment terms"
    >
      <span className="w-fit rounded-full border border-border bg-white px-2.5 py-0.5 text-[11px] font-semibold text-primary-strong">
        {policyBadgeLabel(model)}
      </span>
      <PaymentTermsDetails model={model} compact={compact} />
    </div>
  );
}

/** Compact single-pill payment summary for provider package list cards; full rules remain in detail/edit views. */
export function PackagePaymentTermsBadge({source}: {source: PackagePaymentTermsSource}) {
  const model = paymentTermsModel(source);
  if (!model) return null;

  const depositPrefix =
    model.deposit && source.depositPercentage != null
      ? `${String(source.depositPercentage)}% `
      : "";
  const label = model.deposit
    ? policyBadgeLabel(model, depositPrefix)
    : "Full Payment";

  return (
    <div className="pt-1" aria-label="Payment terms">
      <span className="inline-flex w-fit items-center rounded-full border border-border bg-secondary px-2.5 py-1 text-xs font-semibold leading-none text-primary-strong">
        {label}
      </span>
    </div>
  );
}

/** Compact marketplace-card hint: policy chip + payment-info control with portal popover above the card. */
export function PackagePaymentTermsCardHint({
  source,
  compact = false,
}: {
  source: PackagePaymentTermsSource;
  compact?: boolean;
}) {
  const model = paymentTermsModel(source);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const hoverOpenRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const cancelClose = () => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      hoverOpenRef.current = false;
      setOpen(false);
    }, 140);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        hoverOpenRef.current = false;
        setOpen(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      hoverOpenRef.current = false;
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !panelRef.current) return;
    const panel = panelRef.current;
    const reposition = () => {
      const rect = buttonRef.current!.getBoundingClientRect();
      const width = Math.min(288, window.innerWidth - 24);
      const height = panel.offsetHeight || 0;
      let left = rect.right - width;
      left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
      let top = rect.top - height - 10;
      if (top < 12) top = Math.min(rect.bottom + 10, window.innerHeight - height - 12);
      panel.style.width = `${width}px`;
      panel.style.left = `${left}px`;
      panel.style.top = `${Math.max(12, top)}px`;
    };
    reposition();
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  if (!model) return null;

  const policyLabel = policyBadgeLabel(model);

  return (
    <div
      ref={rootRef}
      className={[
        "relative z-10 flex max-w-full flex-wrap items-center",
        compact ? "mt-1" : "mt-1.5",
      ].join(" ")}
      onMouseEnter={() => {
        cancelClose();
        hoverOpenRef.current = true;
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label="Payment info"
        title="Payment info"
        aria-expanded={open}
        aria-controls={panelId}
        className={[
          "inline-flex max-w-full items-center gap-0.5 rounded-full border border-border bg-muted font-medium leading-none text-primary-strong",
          "transition-[background-color,border-color,color] hover:border-primary/25 hover:bg-secondary",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          // Match compact card meta labels (e.g. STARTING FROM at 10px); keep payment copy a step smaller.
          "h-4 px-1.5 text-[9px]",
        ].join(" ")}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          cancelClose();
          if (hoverOpenRef.current) return;
          setOpen((current) => !current);
        }}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
      >
        <span className="min-w-0 truncate text-[9px] leading-none">{policyLabel}</span>
        <Info
          aria-hidden="true"
          className="size-3 shrink-0 opacity-75"
          strokeWidth={1.75}
        />
      </button>
      {mounted && open
        ? createPortal(
          <div
            ref={panelRef}
            id={panelId}
            role="dialog"
            aria-label="Payment terms"
            className="fixed z-[120] rounded-xl border border-primary/15 bg-white p-3 text-xs shadow-[0_16px_36px_rgba(9,59,38,0.18)]"
            style={{top: 0, left: 0}}
            onMouseEnter={() => {
              cancelClose();
              hoverOpenRef.current = true;
            }}
            onMouseLeave={scheduleClose}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
          >
            <PaymentTermsDetails model={model} />
          </div>,
          document.body,
        )
        : null}
    </div>
  );
}
