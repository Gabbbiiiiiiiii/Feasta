"use client";

import {
  AlertCircle,
  CircleCheckBig,
  History,
  Info,
  X,
} from "lucide-react";

import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";

export type BookingRecoveryBannerProps = {
  showCheckAction: boolean;
  unresolved: boolean;
  notice: string | null;
  busy: boolean;
  disabled?: boolean;
  onCheckPreviousRequest: () => void;
  onStartNewAttempt: () => void;
  onDismissNotice?: () => void;
  className?: string;
};

const DEFAULT_PENDING_COPY =
  "We couldn’t confirm whether your previous booking request went through. Check its status first so you aren’t booked twice.";

export function BookingRecoveryBanner({
  showCheckAction,
  unresolved,
  notice,
  busy,
  disabled = false,
  onCheckPreviousRequest,
  onStartNewAttempt,
  onDismissNotice,
  className,
}: BookingRecoveryBannerProps) {
  const trimmedNotice = notice?.trim() || null;
  const showRecovery = showCheckAction || unresolved;

  if (!showRecovery && !trimmedNotice) {
    return null;
  }

  if (showRecovery) {
    const heading = unresolved
      ? "Previous request needs a quick check"
      : "Previous booking request didn’t finish";
    const message = trimmedNotice ?? DEFAULT_PENDING_COPY;
    const actionDisabled = busy || disabled;

    return (
      <section
        aria-label="Previous booking request status"
        className={cn(
          "rounded-2xl border border-warning/30 bg-warning-subtle/85 p-4 text-left shadow-xs",
          className,
        )}
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-warning/10 text-warning"
          >
            {unresolved ? (
              <AlertCircle className="size-4" />
            ) : (
              <History className="size-4" />
            )}
          </span>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">
                {heading}
              </p>
              <p
                role={trimmedNotice ? "status" : undefined}
                className="text-sm leading-relaxed text-feasta-text-secondary"
              >
                {message}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="secondary"
                size="compact"
                className="h-11 min-h-11 rounded-full border-warning/35 bg-card px-4 text-sm font-bold text-foreground hover:bg-warning-subtle"
                disabled={actionDisabled}
                onClick={onCheckPreviousRequest}
              >
                <History aria-hidden="true" className="size-4 text-warning" />
                Check Previous Request
              </Button>

              {unresolved ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="compact"
                  className="h-11 min-h-11 rounded-full px-4 text-sm font-semibold text-foreground hover:bg-warning/10"
                  disabled={actionDisabled}
                  onClick={onStartNewAttempt}
                >
                  Start a new attempt
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    );
  }

  const isResolvedRecovery = Boolean(
    trimmedNotice && trimmedNotice.startsWith("Previous "),
  );

  return (
    <div
      className={cn(
        "rounded-2xl border border-primary/20 bg-primary-tint/55 px-4 py-3.5 text-left",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-strong"
        >
          {isResolvedRecovery ? (
            <CircleCheckBig className="size-4" />
          ) : (
            <Info className="size-4" />
          )}
        </span>

        <div className="min-w-0 flex-1 space-y-0.5">
          {isResolvedRecovery ? (
            <p className="text-sm font-bold text-foreground">
              Ready for a new request
            </p>
          ) : null}
          <p
            role="status"
            className="text-sm leading-relaxed text-feasta-text-secondary"
          >
            {trimmedNotice}
          </p>
        </div>

        {onDismissNotice ? (
          <button
            type="button"
            aria-label="Dismiss status notice"
            onClick={onDismissNotice}
            className="-mr-1.5 -mt-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
