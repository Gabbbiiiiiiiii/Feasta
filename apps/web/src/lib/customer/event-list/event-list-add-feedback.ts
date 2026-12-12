"use client";

export const CUSTOMER_EVENT_LIST_ITEM_ADDED_EVENT =
  "feasta:customer-event-list-item-added";

export type EventListSourceRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type EventListItemAddedPayload = {
  packageId: string;
  packageName: string;
  providerName: string;
  price: number | null;
  imageUrl: string | null;
  sourceRect: EventListSourceRect | null;
};

export function captureEventListSourceRect(
  element: HTMLElement | null | undefined,
): EventListSourceRect | null {
  if (!element || typeof element.getBoundingClientRect !== "function") {
    return null;
  }
  const rect = element.getBoundingClientRect();
  if (!Number.isFinite(rect.left) || !Number.isFinite(rect.top)) {
    return null;
  }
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

export function dispatchEventListItemAdded(
  payload: EventListItemAddedPayload,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<EventListItemAddedPayload>(
      CUSTOMER_EVENT_LIST_ITEM_ADDED_EVENT,
      {detail: payload},
    ),
  );
}
