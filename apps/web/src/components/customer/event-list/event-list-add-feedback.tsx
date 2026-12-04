"use client";

import {ArrowRight, Check, ListChecks, PackageOpen} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {createPortal} from "react-dom";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CUSTOMER_EVENT_LIST_ITEM_ADDED_EVENT,
  type EventListItemAddedPayload,
  type EventListSourceRect,
} from "@/lib/customer/event-list/event-list-add-feedback";
import {PUBLIC_PROVIDER_MARKETPLACE_PATH} from "@/lib/customer/providers/provider-route-policy";

const FLY_DURATION_MS = 580;
const FLY_SAMPLE_STEPS = 32;
const ARRIVE_PULSE_START_MS = 490;
const ARRIVE_PULSE_DURATION_MS = 420;
const VIEWPORT_PADDING_X = 115;
const VIEWPORT_PADDING_Y = 36;

const currencyFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 0,
});

type FlyingChipState = {
  id: number;
  payload: EventListItemAddedPayload;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function measureTargetRect(
  targetRef: RefObject<HTMLElement | null>,
): EventListSourceRect | null {
  const target = targetRef.current;
  if (!target || typeof target.getBoundingClientRect !== "function") {
    return null;
  }
  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) {
    return null;
  }
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

function formatPackagePrice(price: number | null): string | null {
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0) {
    return null;
  }
  return currencyFormatter.format(price);
}

/**
 * Samples a single continuous ease-in-out quadratic Bezier arc into concrete
 * pixel transforms so the browser runs the entire flight on the GPU compositor
 * thread with peak velocity in the middle and zero keyframe pauses.
 */
function buildFlyKeyframes(endX: number, endY: number): Keyframe[] {
  const controlX = endX * 0.35;
  const controlY = endY * 0.65 - 40;
  const frames: Keyframe[] = [];

  for (let index = 0; index <= FLY_SAMPLE_STEPS; index += 1) {
    const t = index / FLY_SAMPLE_STEPS;
    const eased =
      t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const inverse = 1 - eased;

    const x = 2 * inverse * eased * controlX + eased * eased * endX;
    const y = 2 * inverse * eased * controlY + eased * eased * endY;
    const scale = 1 - 0.72 * Math.pow(t, 1.6);
    const opacity = t < 0.78 ? 1 : 1 - ((t - 0.78) / 0.22) * 0.85;

    frames.push({
      offset: t,
      opacity: Number(opacity.toFixed(3)),
      transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`,
    });
  }

  return frames;
}

export function EventListAddFeedback({
  mounted,
  triggerRef,
  selectionCount,
  onOpenEventList,
  onArrivalPulseChange,
}: {
  mounted: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  selectionCount: number;
  onOpenEventList: () => void;
  onArrivalPulseChange: (pulsing: boolean) => void;
}) {
  const [flyingChip, setFlyingChip] = useState<FlyingChipState | null>(null);
  const [modalItem, setModalItem] = useState<EventListItemAddedPayload | null>(
    null,
  );
  const [announcement, setAnnouncement] = useState("");
  const chipRef = useRef<HTMLDivElement>(null);
  const sequenceRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const openingEventListRef = useRef(false);
  const pulseCallbackRef = useRef(onArrivalPulseChange);

  useEffect(() => {
    pulseCallbackRef.current = onArrivalPulseChange;
  }, [onArrivalPulseChange]);

  useEffect(() => {
    function clearScheduledTimers() {
      for (const timer of timersRef.current) {
        window.clearTimeout(timer);
      }
      timersRef.current = [];
    }

    function handleItemAdded(event: Event) {
      if (!(event instanceof CustomEvent) || !event.detail) return;
      const payload = event.detail as EventListItemAddedPayload;
      if (!payload.packageName) return;

      clearScheduledTimers();
      sequenceRef.current += 1;
      const sequenceId = sequenceRef.current;

      setAnnouncement(`${payload.packageName} was added to your Event List.`);

      const targetRect = measureTargetRect(triggerRef);
      const sourceRect = payload.sourceRect;
      const shouldAnimate =
        !prefersReducedMotion() && sourceRect !== null && targetRect !== null;

      if (!shouldAnimate || !sourceRect || !targetRect) {
        setFlyingChip(null);
        pulseCallbackRef.current(true);
        setModalItem(payload);
        timersRef.current.push(
          window.setTimeout(() => {
            if (sequenceRef.current === sequenceId) {
              pulseCallbackRef.current(false);
            }
          }, ARRIVE_PULSE_DURATION_MS),
        );
        return;
      }

      const viewportWidth = window.innerWidth || 1280;
      const viewportHeight = window.innerHeight || 720;
      const rawStartX = sourceRect.left + sourceRect.width / 2;
      const rawStartY = sourceRect.top + sourceRect.height / 2;
      const startX = Math.max(
        VIEWPORT_PADDING_X,
        Math.min(viewportWidth - VIEWPORT_PADDING_X, rawStartX),
      );
      const startY = Math.max(
        VIEWPORT_PADDING_Y,
        Math.min(viewportHeight - VIEWPORT_PADDING_Y, rawStartY),
      );

      const targetCenterX = targetRect.left + targetRect.width / 2;
      const targetCenterY = targetRect.top + targetRect.height / 2;
      const endX = targetCenterX - startX;
      const endY = targetCenterY - startY;

      setModalItem(null);
      pulseCallbackRef.current(false);
      setFlyingChip({
        id: sequenceId,
        payload,
        startX,
        startY,
        endX,
        endY,
      });

      timersRef.current.push(
        window.setTimeout(() => {
          if (sequenceRef.current !== sequenceId) return;
          pulseCallbackRef.current(true);
        }, ARRIVE_PULSE_START_MS),
        window.setTimeout(() => {
          if (sequenceRef.current !== sequenceId) return;
          pulseCallbackRef.current(false);
        }, ARRIVE_PULSE_START_MS + ARRIVE_PULSE_DURATION_MS),
      );
    }

    window.addEventListener(
      CUSTOMER_EVENT_LIST_ITEM_ADDED_EVENT,
      handleItemAdded,
    );

    return () => {
      window.removeEventListener(
        CUSTOMER_EVENT_LIST_ITEM_ADDED_EVENT,
        handleItemAdded,
      );
      clearScheduledTimers();
      pulseCallbackRef.current(false);
    };
  }, [triggerRef]);

  useLayoutEffect(() => {
    if (!flyingChip) return undefined;

    const currentChip = flyingChip;
    const element = chipRef.current;
    let finished = false;

    const completeFlight = () => {
      if (finished || sequenceRef.current !== currentChip.id) return;
      finished = true;
      setFlyingChip(null);
      setModalItem(currentChip.payload);
    };

    if (element && typeof element.animate === "function") {
      const animation = element.animate(
        buildFlyKeyframes(currentChip.endX, currentChip.endY),
        {
          duration: FLY_DURATION_MS,
          easing: "linear",
          fill: "forwards",
        },
      );
      animation.onfinish = completeFlight;
      return () => {
        finished = true;
        animation.onfinish = null;
        animation.cancel();
      };
    }

    const fallbackTimer = window.setTimeout(completeFlight, FLY_DURATION_MS);
    return () => {
      finished = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [flyingChip]);

  const displayedCount = Math.max(selectionCount, 1);
  const formattedPrice = modalItem ? formatPackagePrice(modalItem.price) : null;
  const flyingPrice = flyingChip
    ? formatPackagePrice(flyingChip.payload.price)
    : null;

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>

      {mounted && flyingChip
        ? createPortal(
            <div
              key={flyingChip.id}
              ref={chipRef}
              aria-hidden="true"
              data-testid="event-list-fly-chip"
              style={{
                left: `${flyingChip.startX}px`,
                top: `${flyingChip.startY}px`,
                transform: "translate3d(0px, 0px, 0) translate(-50%, -50%)",
                willChange: "transform, opacity",
              }}
              className="pointer-events-none fixed z-[70] inline-flex max-w-[230px] items-center gap-2.5 rounded-2xl border-2 border-primary bg-card p-2 pr-3.5 text-card-foreground shadow-[0_14px_32px_rgb(9_59_38/0.22)]"
            >
              <div className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-tint text-primary-strong">
                {flyingChip.payload.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={flyingChip.payload.imageUrl}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <PackageOpen aria-hidden="true" className="size-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold leading-4 text-foreground">
                  {flyingChip.payload.packageName}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {flyingChip.payload.providerName}
                </p>
                {flyingPrice ? (
                  <p className="mt-0.5 text-[11px] font-extrabold text-primary-strong">
                    {flyingPrice}
                  </p>
                ) : null}
              </div>
              <span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full border-2 border-white bg-primary text-[10px] font-bold text-primary-foreground shadow-sm">
                +1
              </span>
            </div>,
            document.body,
          )
        : null}

      <Dialog
        open={modalItem !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setModalItem(null);
        }}
      >
        <DialogContent
          className="max-w-md"
          onCloseAutoFocus={(event) => {
            if (openingEventListRef.current) {
              event.preventDefault();
              openingEventListRef.current = false;
            }
          }}
        >
          <DialogHeader>
            <div className="mb-1 inline-flex size-11 items-center justify-center rounded-2xl bg-primary-tint text-primary-strong">
              <Check aria-hidden="true" className="size-5" strokeWidth={2.4} />
            </div>
            <DialogTitle>Added to your Event List</DialogTitle>
            <DialogDescription>
              Saved for planning. Nothing is booked or reserved yet.
            </DialogDescription>
          </DialogHeader>

          {modalItem ? (
            <div className="space-y-3">
              <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-feasta-border-soft bg-feasta-canvas p-3">
                <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-tint text-primary-strong">
                  {modalItem.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={modalItem.imageUrl}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    <PackageOpen aria-hidden="true" className="size-6" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-bold leading-5 text-foreground">
                    {modalItem.packageName}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {modalItem.providerName}
                  </p>
                  {formattedPrice ? (
                    <p className="mt-1 text-sm font-extrabold text-primary-strong">
                      {formattedPrice}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <ListChecks
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary-strong"
                />
                <span>
                  You now have {displayedCount}{" "}
                  {displayedCount === 1 ? "item" : "items"} in your Event List.
                </span>
              </div>
            </div>
          ) : null}

          <DialogFooter className="mt-1">
            <Button
              asChild
              variant="secondary"
              className="w-full sm:w-auto"
            >
              <Link
                href={PUBLIC_PROVIDER_MARKETPLACE_PATH}
                onClick={() => setModalItem(null)}
              >
                Browse more
              </Link>
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={() => {
                openingEventListRef.current = true;
                setModalItem(null);
                onOpenEventList();
              }}
            >
              View Event List
              <ArrowRight aria-hidden="true" className="size-4" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
