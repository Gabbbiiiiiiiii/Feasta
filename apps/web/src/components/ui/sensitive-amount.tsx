"use client";

import {Eye, EyeOff} from "lucide-react";
import {useState} from "react";

import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";

type SensitiveAmountProps = {
  label: string;
  value: string;
  defaultVisible?: boolean;
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  showToggle?: boolean;
  className?: string;
};

function maskSensitiveAmount(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith("₱")) {
    return "₱••••••";
  }
  return "••••••";
}

function SensitiveAmount({
  label,
  value,
  defaultVisible = true,
  visible: controlledVisible,
  onVisibleChange,
  showToggle = true,
  className,
}: SensitiveAmountProps) {
  const [uncontrolledVisible, setUncontrolledVisible] =
    useState(defaultVisible);
  const isControlled = controlledVisible !== undefined;
  const visible = isControlled ? controlledVisible : uncontrolledVisible;

  const toggle = () => {
    const next = !visible;
    if (!isControlled) {
      setUncontrolledVisible(next);
    }
    onVisibleChange?.(next);
  };

  return (
    <span className={cn("inline-flex max-w-full items-center gap-2", className)}>
      <span className="min-w-0 truncate tabular-nums">
        {visible ? (
          value
        ) : (
          <>
            <span aria-hidden="true">{maskSensitiveAmount(value)}</span>
            <span className="sr-only">Amount hidden</span>
          </>
        )}
      </span>

      {showToggle ? (
        <button
          type="button"
          data-print-hidden
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          aria-pressed={!visible}
          title={visible ? "Hide amount" : "Show amount"}
          onClick={toggle}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-fast hover:bg-primary-tint hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {visible ? (
            <Eye aria-hidden="true" className="size-4" />
          ) : (
            <EyeOff aria-hidden="true" className="size-4" />
          )}
        </button>
      ) : null}
    </span>
  );
}

type SensitiveAmountsToggleButtonProps = {
  visible: boolean;
  onToggle: () => void;
  className?: string;
};

function SensitiveAmountsToggleButton({
  visible,
  onToggle,
  className,
}: SensitiveAmountsToggleButtonProps) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="compact"
      data-print-hidden
      aria-pressed={visible}
      onClick={onToggle}
      className={className}
    >
      {visible ? (
        <Eye aria-hidden="true" className="size-4" />
      ) : (
        <EyeOff aria-hidden="true" className="size-4" />
      )}
      {visible ? "Hide amounts" : "Show amounts"}
    </Button>
  );
}

export {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
  type SensitiveAmountProps,
  type SensitiveAmountsToggleButtonProps,
};
