"use client";

import {useEffect, useMemo, useRef, useState} from "react";
import {Check, Plus} from "lucide-react";

import {EventListDateCheckDialog} from "@/components/customer/event-list/event-list-date-check-dialog";
import {CUSTOMER_EVENT_LIST_CLOUD_ENABLED} from "@/lib/customer/event-list/customer-event-list-cloud-transport";
import {fromWebItem, toWebItem} from "@/lib/customer/event-list/customer-event-list-cloud-contract";
import {
  captureEventListSourceRect,
  dispatchEventListItemAdded,
  type EventListItemAddedPayload,
} from "@/lib/customer/event-list/event-list-add-feedback";
import {useCustomerEventListCloudAsync} from "@/lib/customer/event-list/use-customer-event-list-cloud-async";
import {activeEventListPlan} from "@/lib/customer/event-list/event-list-interactive-helpers";
import {
  customerEventListItemKey,
  useCustomerEventList,
  type CustomerEventListSchedule,
  type CustomerPackageEventListItem,
} from "@/lib/customer/event-list/customer-event-list";

export function AddToEventListButton({
  item,
  providerServiceAreas,
  className = "",
  label = "Add to List",
}: {
  item: CustomerPackageEventListItem;
  providerServiceAreas?: readonly string[];
  className?: string;
  label?: string;
}) {
  const {items, addItem, readSchedule, rescheduleDate} = useCustomerEventList();
  const cloud = useCustomerEventListCloudAsync();
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dateDialogOpen, setDateDialogOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pendingFeedbackRef = useRef<EventListItemAddedPayload | null>(null);

  const cloudSupportedItems = useMemo(
    () =>
      cloud.state.document?.entries.flatMap((entry) => {
        const projection = toWebItem(entry);
        return projection.status === "supported" ? [projection.item] : [];
      }) ?? [],
    [cloud.state.document],
  );
  const activeSchedule = CUSTOMER_EVENT_LIST_CLOUD_ENABLED
    ? ((cloud.state.document?.schedule as CustomerEventListSchedule | null) ?? null)
    : (readSchedule?.() ?? null);
  const activePlan = useMemo(
    () =>
      activeEventListPlan(
        CUSTOMER_EVENT_LIST_CLOUD_ENABLED ? cloudSupportedItems : items,
        activeSchedule,
      ),
    [cloudSupportedItems, items, activeSchedule],
  );

  const canonicalIdentity = CUSTOMER_EVENT_LIST_CLOUD_ENABLED
    ? fromWebItem(item).identity
    : null;
  const cloudEntry = canonicalIdentity && cloud.state.document?.entries.find(
    (entry) => entry.identity === canonicalIdentity,
  );
  // Only server-confirmed, Web-compatible entries count as an added selection.
  const confirmedCloud = cloud.state.status === "ready" &&
    cloudEntry && toWebItem(cloudEntry).status === "supported";
  const added = CUSTOMER_EVENT_LIST_CLOUD_ENABLED
    ? Boolean(confirmedCloud)
    : items.some((candidate) =>
        customerEventListItemKey(candidate) === customerEventListItemKey(item));
  const pending = CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
    (saving || cloud.state.status === "pending" ||
      cloud.recovery?.status === "sending" ||
      cloud.recovery?.status === "awaiting_snapshot");
  const uncertain = CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
    cloud.recovery?.status === "uncertain";

  useEffect(() => {
    if (!CUSTOMER_EVENT_LIST_CLOUD_ENABLED) return;
    if (confirmedCloud && pendingFeedbackRef.current) {
      const payload = pendingFeedbackRef.current;
      pendingFeedbackRef.current = null;
      dispatchEventListItemAdded(payload);
    }
  }, [confirmedCloud]);

  async function executeSave() {
    if (saving || added || pending) return;
    setSaveError(null);
    const feedbackPayload: EventListItemAddedPayload = {
      packageId: item.packageId,
      packageName: item.packageName,
      providerName: item.providerName,
      price: item.configuration?.estimatedTotal ?? item.price,
      imageUrl: item.imageUrl,
      sourceRect: captureEventListSourceRect(buttonRef.current),
    };
    if (!CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
      if (!addItem(item)) {
        setSaveError("Could not save this selection. Check browser storage and try again.");
        return;
      }
      dispatchEventListItemAdded(feedbackPayload);
      return;
    }
    pendingFeedbackRef.current = feedbackPayload;
    setSaving(true);
    try {
      const outcome = uncertain
        ? await cloud.retryUncertainAsync()
        : cloud.state.status === "missing"
        ? await cloud.initializeCloudListAsync(
            [
              ...items.filter(
                (candidate) =>
                  customerEventListItemKey(candidate) !==
                  customerEventListItemKey(item),
              ),
              item,
            ],
            readSchedule(),
          )
        : await cloud.saveItemAsync(item);
      // The Firestore listener, not callable acceptance, sets the saved badge.
      if (outcome && typeof outcome === "object" && "status" in outcome && outcome.status === "confirmed") {
        pendingFeedbackRef.current = null;
        dispatchEventListItemAdded(feedbackPayload);
      }
    } catch (error) {
      pendingFeedbackRef.current = null;
      setSaveError(error instanceof Error ? error.message :
        "Could not verify the cloud Event List. No new save was confirmed.");
    } finally {
      setSaving(false);
    }
  }

  function handleTriggerClick() {
    if (saving || added || pending) return;
    if (!uncertain && activePlan) {
      setDateDialogOpen(true);
      return;
    }
    void executeSave();
  }

  async function handleReschedule(nextDate: string) {
    if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
      await cloud.rescheduleEventListAsync(nextDate);
    } else if (!rescheduleDate(nextDate)) {
      throw new Error("Could not update the Event List date.");
    }
  }

  const displayLabel = added ? "Added to List" : pending ? "Saving to List…" :
    uncertain ? "Retry Save" : label;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={added || pending || (CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
          !uncertain && !["missing", "ready"].includes(cloud.state.status))}
        aria-pressed={added}
        aria-busy={Boolean(pending)}
        onClick={handleTriggerClick}
        className={[
          "inline-flex min-h-12 w-full items-center justify-center gap-2",
          "rounded-full border px-5 text-sm font-bold outline-none",
          "transition-[transform,border-color,background-color,color,box-shadow]",
          "focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          added
            ? "cursor-default border-success/20 bg-success/5 text-success"
            : "border-primary/25 bg-white text-primary-strong hover:-translate-y-0.5 hover:border-primary/40 hover:bg-secondary hover:shadow-sm",
          "motion-reduce:transform-none",
          className,
        ].join(" ")}
      >
        {added ? <Check aria-hidden="true" className="size-4" /> :
          <Plus aria-hidden="true" className="size-4" />}
        {displayLabel}
      </button>
      {saveError && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {saveError}
        </p>
      )}
      {activePlan ? (
        <EventListDateCheckDialog
          open={dateDialogOpen}
          onOpenChange={setDateDialogOpen}
          targetProviderId={item.providerId}
          targetProviderName={item.providerName}
          targetPackageId={item.packageId}
          targetPackageName={item.packageName}
          targetProviderServiceAreas={providerServiceAreas}
          activePlan={activePlan}
          onRescheduleEventList={handleReschedule}
          onConfirmAdd={async () => {
            await executeSave();
          }}
        />
      ) : null}
    </>
  );
}
