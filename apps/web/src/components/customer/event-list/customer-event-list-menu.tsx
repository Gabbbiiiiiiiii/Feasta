"use client";

import {
  ArrowRight,
  ListChecks,
  PackageOpen,
  Pencil,
  Plus,
  Store,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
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
import {cateringPackageServiceTierLabel} from "@/lib/catering/catering-service-tier";
import {
  canonicalPackageEditHref,
  eventListPackageEditHref,
} from "@/lib/customer/event-list/configuration-edit";
import {
  canAdjustDropOffOrderQuantity,
  dropOffOrderLimitForConfiguration,
  effectiveDropOffOrderQuantity,
  recalculateDropOffConfiguration,
} from "@/lib/customer/event-list/event-list-interactive-helpers";
import {
  CUSTOMER_EVENT_LIST_OPEN_EVENT,
  customerEventListItemKey,
  useCustomerEventList,
  useCustomerEventListSession,
  type CustomerCustomMenuEventListItem,
  type CustomerEventListItem,
  type CustomerPackageEventListItem,
} from "@/lib/customer/event-list/customer-event-list";
import {presentCloudDrawerEntry} from "@/lib/customer/event-list/customer-event-list-drawer-presentation";
import {
  checkProviderEventDateReadiness,
  type ProviderEventDateReadiness,
} from "@/lib/customer/event-list/event-list-provider-readiness";
import {useCustomerEventListCloudAsync} from "@/lib/customer/event-list/use-customer-event-list-cloud-async";
import {useDebouncedDropOffQuantity} from "@/lib/customer/event-list/use-debounced-drop-off-quantity";
import {
  formatCustomerEventDate,
  formatCustomerEventTime,
} from "@/lib/customer/planning/event-planning-context";
import {menuServingGuestLabel} from "@/lib/provider/provider-menu";
import {cn} from "@/lib/utils";

import {CustomerEventListCloudDrawer} from "./customer-event-list-cloud-drawer";
import {DropOffQuantityStepper} from "./drop-off-quantity-stepper";
import {EventListAddFeedback} from "./event-list-add-feedback";
import {
  EventListDrawerCardSkeleton,
  EventListDrawerItemRowSkeleton,
} from "./event-list-deleting-skeleton";

type DrawerProviderGroup = {
  providerId: string;
  providerName: string;
  items: CustomerEventListItem[];
};

export function CustomerEventListMenu({
  authenticated: authenticatedProp,
}: {
  authenticated: boolean;
}) {
  const session = useCustomerEventListSession();
  const cloud = useCustomerEventListCloudAsync();
  const authenticated = authenticatedProp && !!session.user;
  const [previousSession, setPreviousSession] = useState(session.generation);
  const [requestedOpen, setOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [iconArriving, setIconArriving] = useState(false);
  if (previousSession !== session.generation) {
    setPreviousSession(session.generation);
    setOpen(false);
    setClearConfirmOpen(false);
  }
  const [previousAuthenticated, setPreviousAuthenticated] = useState(authenticated);
  if (previousAuthenticated !== authenticated) {
    setPreviousAuthenticated(authenticated);
    setOpen(false);
    setClearConfirmOpen(false);
  }
  const open = authenticated && requestedOpen;
  const mounted = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );

  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const {
    items: localItems,
    removeItem: removeLocalItem,
    removeService,
    updateDropOffQuantity: updateLocalDropOffQuantity,
    clearItems: clearLocalItems,
  } = useCustomerEventList();

  const [providerReadiness, setProviderReadiness] = useState<
    ReadonlyMap<string, ProviderEventDateReadiness>
  >(new Map());
  const [cloudBusy, setCloudBusy] = useState(false);
  const [deletingAtRevision, setDeletingAtRevision] = useState<
    Readonly<Record<string, number>>
  >({});
  const [clearingAtRevision, setClearingAtRevision] = useState<number | null>(
    null,
  );
  const [cloudFailure, setCloudFailure] = useState<{
    generation: number;
    message: string;
  } | null>(null);
  const cloudWritable = cloud.state.status === "ready" && !cloudBusy;

  const {
    optimistic: optimisticQuantities,
    savingKeys: quantitySavingKeys,
    setQuantity: setDropOffQuantity,
  } = useDebouncedDropOffQuantity({
    onCommit: async (key, nextQuantity) => {
      if (cloud.enabled) {
        await cloud.updateDropOffQuantityAsync(key, nextQuantity);
      } else if (!updateLocalDropOffQuantity(key, nextQuantity)) {
        throw new Error("Could not update order quantity.");
      }
    },
    onError: (message) => {
      setCloudFailure({generation: session.generation, message});
    },
  });

  const rows = useMemo(
    () =>
      cloud.enabled
        ? (cloud.state.document?.entries.map(presentCloudDrawerEntry) ?? [])
        : [],
    [cloud.enabled, cloud.state.document],
  );
  const rawItems = useMemo(
    () => (cloud.enabled ? rows.map((row) => row.item) : localItems),
    [cloud.enabled, rows, localItems],
  );
  const rowByItem = useMemo(() => {
    const map = new Map<CustomerEventListItem, (typeof rows)[number]>();
    for (const row of rows) map.set(row.item, row);
    return map;
  }, [rows]);

  const items = useMemo(
    () =>
      rawItems.map((item) => {
        if (item.type === "custom_menu" || !item.configuration) return item;
        const key = rowByItem.get(item)?.canonical.identity ?? item.packageId;
        const overrideQty = optimisticQuantities[key];
        if (overrideQty === undefined) return item;
        const recalculated = recalculateDropOffConfiguration(
          item.configuration,
          overrideQty,
        );
        return recalculated ? {...item, configuration: recalculated} : item;
      }),
    [rawItems, rowByItem, optimisticQuantities],
  );

  const rowFor = (item: CustomerEventListItem) => {
    const idx = items.indexOf(item);
    const original = idx >= 0 ? rawItems[idx] : item;
    return rowByItem.get(original);
  };
  const servicesFor = (item: CustomerEventListItem) =>
    cloud.enabled
      ? (rowFor(item)?.services ?? [])
      : item.type === "custom_menu"
        ? []
        : (item.configuration?.selectedEventServices ?? []);
  const itemKey = (item: CustomerEventListItem) =>
    rowFor(item)?.canonical.identity ?? customerEventListItemKey(item);
  const quantityKeyFor = (item: CustomerPackageEventListItem) =>
    rowFor(item)?.canonical.identity ?? item.packageId;

  const readinessTargets = useMemo(() => {
    const map = new Map<
      string,
      {providerId: string; providerName: string; eventDate: string; eventLocation: string}
    >();
    for (const item of items) {
      if (!item || item.type === "custom_menu" || !item.configuration) continue;
      if (!item.configuration.event.eventDate) continue;
      if (!map.has(item.providerId)) {
        map.set(item.providerId, {
          providerId: item.providerId,
          providerName: item.providerName,
          eventDate: item.configuration.event.eventDate,
          eventLocation: item.configuration.event.eventLocation,
        });
      }
    }
    return [...map.values()];
  }, [items]);

  useEffect(() => {
    if (!open || readinessTargets.length === 0) return;
    let cancelled = false;
    void Promise.all(
      readinessTargets.map((target) =>
        checkProviderEventDateReadiness({
          providerId: target.providerId,
          providerName: target.providerName,
          eventDate: target.eventDate,
          eventLocation: target.eventLocation,
        }),
      ),
    ).then((results) => {
      if (cancelled) return;
      setProviderReadiness(new Map(results.map((r) => [r.providerId, r])));
    });
    return () => {
      cancelled = true;
    };
  }, [open, readinessTargets]);

  const cloudBookingBlocked =
    cloud.enabled &&
    (!cloudWritable ||
      Object.keys(quantitySavingKeys).length > 0 ||
      (cloud.recovery != null &&
        !["idle", "confirmed"].includes(cloud.recovery.status)));

  const currentCloudRevision = cloud.state.document?.revision ?? -1;
  const isItemDeleting = (key: string) =>
    cloud.enabled &&
    deletingAtRevision[key] !== undefined &&
    deletingAtRevision[key] === currentCloudRevision;
  const clearingList =
    cloud.enabled &&
    clearingAtRevision !== null &&
    clearingAtRevision === currentCloudRevision;

  async function runCloud(action: () => Promise<unknown>): Promise<boolean> {
    if (!cloudWritable) return false;
    const generation = session.generation;
    setCloudBusy(true);
    setCloudFailure(null);
    try {
      await action();
      return true;
    } catch (cause) {
      setCloudFailure({
        generation,
        message:
          cause instanceof Error
            ? cause.message
            : "Cloud change could not be confirmed.",
      });
      return false;
    } finally {
      setCloudBusy(false);
    }
  }

  const removeDisplayItem = (item: CustomerEventListItem) => {
    const row = rowFor(item);
    const key = itemKey(item);
    if (cloud.enabled && row) {
      if (!cloudWritable) return;
      const rev = currentCloudRevision;
      setDeletingAtRevision((current) => ({...current, [key]: rev}));
      void runCloud(() => cloud.removeCanonicalEntryAsync(row.canonical.identity))
        .then((ok) => {
          if (!ok) {
            setDeletingAtRevision((current) => {
              if (current[key] !== rev) return current;
              const next = {...current};
              delete next[key];
              return next;
            });
          }
        });
    } else if (!cloud.enabled) {
      removeLocalItem(customerEventListItemKey(item));
    }
  };

  const clearItems = () => {
    if (!cloud.enabled) {
      clearLocalItems();
      return;
    }
    if (!cloudWritable) return;
    const rev = currentCloudRevision;
    setClearingAtRevision(rev);
    void runCloud(cloud.clearListAsync).then((ok) => {
      if (!ok) {
        setClearingAtRevision((current) => (current === rev ? null : current));
      }
    });
  };
  const clearDialogOpen = open && items.length > 0 && clearConfirmOpen;
  const confirmClearItems = () => {
    if (cloud.enabled && !cloudWritable) return;
    setClearConfirmOpen(false);
    clearItems();
  };

  const providerGroups: DrawerProviderGroup[] = [];
  const groupMap = new Map<string, DrawerProviderGroup>();
  for (const item of items) {
    const existing = groupMap.get(item.providerId);
    if (existing) {
      existing.items.push(item);
      continue;
    }
    const created: DrawerProviderGroup = {
      providerId: item.providerId,
      providerName: item.providerName,
      items: [item],
    };
    groupMap.set(item.providerId, created);
    providerGroups.push(created);
  }

  const hasEventListItems = items.length > 0;

  const computeItemSubtotal = (
    item: CustomerEventListItem,
  ): {amount: number; allKnown: boolean} => {
    if (item.type === "custom_menu") {
      return {amount: item.price, allKnown: true};
    }
    if (
      item.configuration &&
      typeof item.configuration.estimatedTotal === "number"
    ) {
      return {amount: item.configuration.estimatedTotal, allKnown: true};
    }
    let total = 0;
    let allKnown = true;
    if (item.price !== null) {
      total += item.price;
    } else {
      allKnown = false;
    }
    for (const service of servicesFor(item)) {
      if (service.price !== null) {
        total += service.price;
      } else {
        allKnown = false;
      }
    }
    return {amount: total, allKnown};
  };

  const {localSelectionCount, knownTotal, allPricesKnown} = (() => {
    let selections = 0;
    let total = 0;
    let known = true;

    for (const item of items) {
      selections += 1;
      const itemTotal = computeItemSubtotal(item);
      total += itemTotal.amount;
      if (!itemTotal.allKnown) known = false;
      if (item.type !== "custom_menu") {
        selections += servicesFor(item).length;
      }
    }

    return {
      localSelectionCount: selections,
      knownTotal: total,
      allPricesKnown: known,
    };
  })();

  const selectionCount = cloud.enabled
    ? (cloud.state.document?.entries.length ?? 0)
    : localSelectionCount;

  function openDrawer() {
    if (!authenticated) return;
    setOpen(true);
  }

  function closeDrawer({
    restoreFocus = true,
  }: {
    restoreFocus?: boolean;
  } = {}) {
    setOpen(false);
    setClearConfirmOpen(false);

    if (restoreFocus) {
      window.setTimeout(() => {
        triggerRef.current?.focus();
      }, 320);
    }
  }

  useEffect(() => {
    function handleOpenRequest() {
      if (authenticated) setOpen(true);
    }

    window.addEventListener(CUSTOMER_EVENT_LIST_OPEN_EVENT, handleOpenRequest);

    return () => {
      window.removeEventListener(
        CUSTOMER_EVENT_LIST_OPEN_EVENT,
        handleOpenRequest,
      );
    };
  }, [authenticated]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || clearDialogOpen) {
        return;
      }
      closeDrawer();
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, clearDialogOpen]);

  useEffect(() => {
    const shell = triggerRef.current?.closest(
      "[data-customer-marketplace-shell], [data-public-provider-marketplace-shell]",
    );

    if (!(shell instanceof HTMLElement)) {
      return undefined;
    }

    const content = shell.querySelector<HTMLElement>(
      "[data-customer-marketplace-content]",
    );

    if (!content) {
      return undefined;
    }

    const contentElement = content;

    if (typeof window.matchMedia !== "function") {
      return undefined;
    }

    const desktopLayout = window.matchMedia("(min-width: 1024px)");

    function synchronizeLayout() {
      contentElement.style.paddingRight =
        open && desktopLayout.matches ? "410px" : "";
    }

    synchronizeLayout();

    desktopLayout.addEventListener("change", synchronizeLayout);

    return () => {
      desktopLayout.removeEventListener("change", synchronizeLayout);
      contentElement.style.paddingRight = "";
    };
  }, [open]);

  const readOnlyNotice = (item: CustomerEventListItem) =>
    rowFor(item)?.readOnly ? (
      <p className="mt-2 rounded-lg border border-primary/10 bg-secondary/50 px-2.5 py-2 text-xs leading-5 text-feasta-text-secondary">
        This selection is read-only here. Its full cloud data is preserved.
        {Array.isArray(
          rowFor(item)?.canonical.configuration?.selectedEventServices,
        ) ? (
          <span className="mt-0.5 block">
            Event services:{" "}
            {(
              rowFor(item)!.canonical.configuration!
                .selectedEventServices as Array<{name: string}>
            )
              .map((service) => service.name)
              .join(", ") || "None selected"}
          </span>
        ) : null}
      </p>
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-customer-event-list-trigger=""
        data-arriving={iconArriving ? "true" : undefined}
        aria-label={
          !authenticated
            ? "Event List unavailable. Sign in to use Event List."
            : selectionCount > 0
              ? `Open Event List, ${selectionCount} ${
                  selectionCount === 1
                    ? "selected service"
                    : "selected services"
                }`
              : "Open Event List"
        }
        disabled={!authenticated}
        aria-disabled={!authenticated}
        aria-haspopup="dialog"
        aria-expanded={authenticated && open}
        aria-controls="customer-event-list-panel"
        title={authenticated ? "Event List" : "Sign in to use Event List"}
        onClick={() => {
          if (!authenticated) return;

          if (open) {
            closeDrawer({restoreFocus: false});
            return;
          }

          openDrawer();
        }}
        className={cn(
          [
            "relative inline-flex size-12",
            "shrink-0 items-center justify-center",
            "rounded-xl border border-transparent",
            "outline-none",
            "transition-colors",
            "enabled:hover:border-border enabled:hover:bg-card",
            "disabled:cursor-not-allowed",
            authenticated ? "text-primary-strong" : "text-feasta-text-tertiary",
            "focus-visible:ring-2",
            "focus-visible:ring-ring",
          ].join(" "),
          iconArriving &&
            "feasta-event-list-icon-arrive border-primary/30 bg-primary-tint",
        )}
      >
        <ListChecks aria-hidden="true" strokeWidth={2} className="size-5" />

        {authenticated && selectionCount > 0 ? (
          <span
            aria-hidden="true"
            className={[
              "absolute -right-0.5 -top-0.5",
              "grid min-h-[18px]",
              "min-w-[18px]",
              "place-items-center",
              "rounded-full",
              "border-2 border-white",
              "bg-primary",
              "px-1",
              "text-[9px]",
              "font-semibold",
              "leading-none",
              "text-white",
            ].join(" ")}
          >
            {selectionCount > 99 ? "99+" : selectionCount}
          </span>
        ) : null}
      </button>

      {mounted && authenticated
        ? createPortal(
            <>
              <button
                type="button"
                tabIndex={open ? 0 : -1}
                aria-label="Close Event List"
                onClick={() => closeDrawer()}
                className={cn(
                  "fixed inset-0 z-40 bg-black/25 transition-opacity duration-300 motion-reduce:transition-none",
                  open
                    ? "pointer-events-auto opacity-100"
                    : "pointer-events-none opacity-0",
                )}
                aria-hidden={!open}
              />
              <div
                className={[
                  "pointer-events-none",
                  "fixed inset-x-0 bottom-0",
                  "z-50 w-full",
                  "top-[var(--feasta-marketplace-header-height,var(--feasta-header-height,4.5rem))]",
                  "sm:left-auto sm:right-0 sm:max-w-[410px]",
                ].join(" ")}
                aria-hidden={!open}
                inert={!open}
              >
              <aside
                id="customer-event-list-panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="customer-event-list-title"
                className={cn(
                  [
                    "absolute inset-y-0 right-0",
                    "flex h-full w-full",
                    "flex-col",
                    "overflow-hidden",
                    "border-l",
                    "border-feasta-border-soft",
                    "bg-white",
                    "shadow-[-8px_0_26px_rgb(0_75_59/0.07)]",
                    "transition-transform",
                    "duration-300",
                    "ease-[cubic-bezier(0.22,1,0.36,1)]",
                    "will-change-transform",
                    "motion-reduce:transition-none",
                  ].join(" "),
                  open
                    ? "pointer-events-auto translate-x-0"
                    : "pointer-events-none translate-x-full",
                )}
              >
                {/* HEADER */}
                <div className="shrink-0 border-b border-feasta-divider bg-white px-4 py-3.5 sm:px-5 sm:py-4">
                  <div className="flex items-center justify-between gap-3 sm:gap-4">
                    <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                      <div className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-primary-tint text-primary-strong sm:size-11">
                        <ListChecks
                          aria-hidden="true"
                          strokeWidth={2}
                          className="size-5"
                        />
                      </div>

                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-primary-strong">
                          Your selections
                        </p>

                        <h2
                          id="customer-event-list-title"
                          className="mt-1 truncate text-xl font-bold leading-none tracking-[-0.025em] text-foreground sm:text-[22px]"
                        >
                          Event List
                        </h2>
                      </div>
                    </div>

                    <button
                      ref={closeRef}
                      type="button"
                      onClick={() => closeDrawer()}
                      aria-label="Close Event List"
                      title="Close Event List"
                      className="grid size-9 shrink-0 place-items-center rounded-full text-feasta-text-secondary outline-none transition-[background-color,color,transform] duration-200 hover:bg-feasta-canvas hover:text-foreground active:scale-95 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transform-none"
                    >
                      <X
                        aria-hidden="true"
                        className="size-[18px]"
                        strokeWidth={1.8}
                      />
                    </button>
                  </div>
                </div>

                <CustomerEventListCloudDrawer enabled={cloud.enabled} cloud={cloud}>
                  {cloudFailure?.generation === session.generation ? (
                    <p
                      role="alert"
                      className="px-5 pt-3 text-sm text-destructive"
                    >
                      {cloudFailure.message}
                    </p>
                  ) : null}

                  {!hasEventListItems ? (
                    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-10">
                      <div className="mx-auto max-w-xs text-center">
                        <div className="mx-auto grid size-14 place-items-center rounded-[14px] bg-primary-tint text-primary-strong">
                          <ListChecks aria-hidden="true" strokeWidth={2} className="size-6" />
                        </div>

                        <h3 className="mt-4 text-base font-semibold text-foreground">
                          Your Event List is empty
                        </h3>

                        <p className="mt-2 text-sm leading-6 text-feasta-text-secondary">
                          Customize a package or add an event service to begin
                          planning your event.
                        </p>

                        <Link
                          href="/customer/providers"
                          onClick={() => closeDrawer({restoreFocus: false})}
                          className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold !text-white outline-none transition-[background-color,transform] hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                          style={{color: "#ffffff"}}
                        >
                          Browse services
                          <ArrowRight aria-hidden="true" className="size-4" />
                        </Link>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* PROVIDER CARDS */}
                      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5 [scrollbar-width:thin]">
                        <div className="mb-3.5 flex min-w-0 items-start justify-between gap-2.5 sm:gap-3">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-foreground">
                              {providerGroups.length}{" "}
                              {providerGroups.length === 1
                                ? "provider saved"
                                : "providers saved"}
                            </h3>
                            <p className="mt-0.5 break-words text-xs leading-4 text-feasta-text-secondary">
                              Request and pay each provider separately
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={cloud.enabled && !cloudWritable}
                            onClick={() => setClearConfirmOpen(true)}
                            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-feasta-text-secondary outline-none transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                          >
                            <Trash2
                              aria-hidden="true"
                              className="size-3.5"
                              strokeWidth={1.8}
                            />
                            Clear
                          </button>
                        </div>

                        <div className="grid gap-3.5">
                          {providerGroups.map((group) => {
                            const packageItems = group.items.filter(
                              (entry): entry is CustomerPackageEventListItem =>
                                entry.type !== "custom_menu",
                            );
                            const customItems = group.items.filter(
                              (
                                entry,
                              ): entry is CustomerCustomMenuEventListItem =>
                                entry.type === "custom_menu",
                            );
                            const singlePackage =
                              packageItems.length === 1 &&
                              customItems.length === 0
                                ? packageItems[0]
                                : null;
                            const singlePackageRow = singlePackage
                              ? rowFor(singlePackage)
                              : undefined;
                            const singlePackageReadOnly =
                              singlePackageRow?.readOnly ?? false;
                            const groupHasDuplicatePackages =
                              packageItems.length > 1;

                            let groupSubtotal = 0;
                            let groupAllKnown = true;
                            for (const item of group.items) {
                              const sub = computeItemSubtotal(item);
                              groupSubtotal += sub.amount;
                              if (!sub.allKnown) groupAllKnown = false;
                            }

                            const readiness = providerReadiness.get(group.providerId);
                            const readinessBlocked =
                              readiness?.status === "unavailable" ||
                              readiness?.status === "out_of_coverage";

                            const headerScheduleLine =
                              singlePackage?.configuration
                                ? `${formatCustomerEventDate(singlePackage.configuration.event.eventDate)} · ${formatCustomerEventTime(singlePackage.configuration.event.eventTime)}–${formatCustomerEventTime(singlePackage.configuration.event.eventEndTime)} · ${singlePackage.configuration.event.guestCount} guests`
                                : singlePackage && !singlePackageReadOnly
                                  ? "Event details needed"
                                  : customItems.length > 0 &&
                                      packageItems.length === 0
                                    ? `${customItems.length} menu ${customItems.length === 1 ? "item" : "items"}`
                                    : null;

                            const primaryReviewHref =
                              singlePackage &&
                              !singlePackageReadOnly &&
                              !cloudBookingBlocked &&
                              singlePackage.configuration
                                ? `/customer/packages/${encodeURIComponent(singlePackage.packageId)}/book?${new URLSearchParams(
                                    {
                                      eventListProvider:
                                        singlePackage.providerId,
                                      eventListIntent: "review",
                                    },
                                  )}`
                                : null;

                            const setupHref =
                              singlePackage &&
                              !singlePackageReadOnly &&
                              !singlePackage.configuration
                                ? `/customer/packages/${encodeURIComponent(singlePackage.packageId)}/book`
                                : null;

                            const readOnlyEditHref =
                              singlePackageReadOnly &&
                              singlePackageRow?.canonical.kind ===
                                "catering_package" &&
                              singlePackageRow.canonical.configuration
                                ? canonicalPackageEditHref(
                                    singlePackageRow.canonical,
                                  )
                                : null;

                            const isGroupDeleting =
                              clearingList ||
                              group.items.every((entry) =>
                                isItemDeleting(itemKey(entry)),
                              );
                            if (isGroupDeleting) {
                              return (
                                <EventListDrawerCardSkeleton
                                  key={group.providerId}
                                  label={
                                    clearingList
                                      ? "Clearing Event List"
                                      : `Removing ${group.providerName} from Event List`
                                  }
                                />
                              );
                            }

                            return (
                              <article
                                key={group.providerId}
                                className="min-w-0 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-3.5 shadow-[0_2px_10px_rgb(0_75_59/0.035)]"
                              >
                                {/* Provider Card Header */}
                                <div className="flex items-start justify-between gap-2.5">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary-strong">
                                      <Store
                                        aria-hidden="true"
                                        strokeWidth={2}
                                        className="size-4"
                                      />
                                    </span>
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <h4 className="truncate text-[15px] font-bold leading-tight text-foreground">
                                          {group.providerName}
                                        </h4>
                                        {readiness &&
                                        readiness.status !== "unknown" ? (
                                          <span
                                            className={cn(
                                              "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                              readinessBlocked
                                                ? "bg-destructive/10 text-destructive"
                                                : "bg-primary-tint text-primary-strong",
                                            )}
                                          >
                                            {readinessBlocked
                                              ? readiness.status ===
                                                "out_of_coverage"
                                                ? "Out of coverage"
                                                : "Unavailable"
                                              : "Available"}
                                          </span>
                                        ) : null}
                                      </div>
                                      {headerScheduleLine ? (
                                        <p
                                          className={cn(
                                            "mt-0.5 truncate text-xs",
                                            singlePackage &&
                                              !singlePackage.configuration &&
                                              !singlePackageReadOnly
                                              ? "font-medium text-amber-700"
                                              : "text-feasta-text-secondary",
                                          )}
                                        >
                                          {headerScheduleLine}
                                        </p>
                                      ) : null}
                                    </div>
                                  </div>

                                  {group.items.length === 1 ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        removeDisplayItem(group.items[0])
                                      }
                                      aria-label={`Remove ${
                                        group.items[0].type === "custom_menu"
                                          ? group.items[0].menuItemName
                                          : group.items[0].packageName
                                      } from Event List`}
                                      disabled={cloud.enabled && !cloudWritable}
                                      title="Remove from Event List"
                                      className="grid size-8 shrink-0 place-items-center rounded-full text-feasta-text-tertiary outline-none transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
                                    >
                                      <Trash2
                                        aria-hidden="true"
                                        className="size-4"
                                        strokeWidth={1.8}
                                      />
                                    </button>
                                  ) : null}
                                </div>

                                {/* Saved Items in This Provider Card */}
                                <div className="mt-3 grid gap-2.5">
                                  {group.items.map((item) =>
                                    isItemDeleting(itemKey(item)) ? (
                                      <EventListDrawerItemRowSkeleton
                                        key={itemKey(item)}
                                        label={`Removing ${
                                          item.type === "custom_menu"
                                            ? item.menuItemName
                                            : item.packageName
                                        } from Event List`}
                                      />
                                    ) : item.type === "custom_menu" ? (
                                      <div
                                        key={itemKey(item)}
                                        className="flex items-center gap-3"
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={item.imageUrl}
                                          alt=""
                                          className="size-14 shrink-0 rounded-xl object-cover"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <Link
                                            href={item.providerHref}
                                            onClick={() =>
                                              closeDrawer({restoreFocus: false})
                                            }
                                            className="block truncate rounded text-sm font-semibold text-foreground hover:text-primary-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                          >
                                            {item.menuItemName}
                                          </Link>
                                          <p className="mt-0.5 truncate text-xs text-feasta-text-secondary">
                                            {item.servingOptionName} &middot;{" "}
                                            {menuServingGuestLabel(
                                              item.servingMinimumGuests,
                                              item.servingMaximumGuests,
                                            )}
                                          </p>
                                          {readOnlyNotice(item)}
                                        </div>
                                        {group.items.length > 1 ? (
                                          <button
                                            type="button"
                                            disabled={
                                              cloud.enabled && !cloudWritable
                                            }
                                            onClick={() =>
                                              removeDisplayItem(item)
                                            }
                                            aria-label={`Remove ${item.menuItemName} from Event List`}
                                            className="grid size-7 shrink-0 place-items-center rounded-full text-feasta-text-tertiary hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                          >
                                            <X
                                              aria-hidden="true"
                                              className="size-3.5"
                                            />
                                          </button>
                                        ) : null}
                                      </div>
                                    ) : (
                                      <div
                                        key={itemKey(item)}
                                        className="grid gap-2"
                                      >
                                        <div className="flex items-center gap-3">
                                          <Link
                                            href={item.packageHref}
                                            onClick={() =>
                                              closeDrawer({restoreFocus: false})
                                            }
                                            className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-secondary outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                          >
                                            {item.imageUrl ? (
                                              // eslint-disable-next-line @next/next/no-img-element
                                              <img
                                                src={item.imageUrl}
                                                alt=""
                                                className="size-full object-cover"
                                              />
                                            ) : (
                                              <PackageOpen
                                                aria-hidden="true"
                                                className="size-5 text-primary-strong"
                                              />
                                            )}
                                          </Link>

                                          <div className="min-w-0 flex-1">
                                            <Link
                                              href={item.packageHref}
                                              onClick={() =>
                                                closeDrawer({
                                                  restoreFocus: false,
                                                })
                                              }
                                              className="block rounded outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                            >
                                              <span className="line-clamp-2 text-sm font-semibold leading-5 text-foreground hover:text-primary-strong">
                                                {item.packageName}
                                              </span>
                                            </Link>

                                            {item.configuration?.serviceTier ? (
                                              <p className="mt-0.5 truncate text-[11px] font-medium text-primary-strong">
                                                {cateringPackageServiceTierLabel(
                                                  item.configuration.serviceTier,
                                                )}
                                              </p>
                                            ) : null}

                                            {item.configuration?.event
                                              .eventLocation ? (
                                              <p className="mt-0.5 truncate text-xs text-feasta-text-secondary">
                                                {
                                                  item.configuration.event
                                                    .eventLocation
                                                }
                                              </p>
                                            ) : null}
                                          </div>

                                          {item.configuration &&
                                          !rowFor(item)?.readOnly ? (
                                            <Link
                                              href={eventListPackageEditHref(
                                                item,
                                              )}
                                              onClick={() =>
                                                closeDrawer({
                                                  restoreFocus: false,
                                                })
                                              }
                                              className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-feasta-border-soft px-2.5 text-xs font-semibold text-feasta-text-secondary transition-colors hover:border-primary/30 hover:bg-feasta-canvas hover:text-primary-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                            >
                                              <Pencil
                                                aria-hidden="true"
                                                className="size-3"
                                              />
                                              Edit
                                            </Link>
                                          ) : null}

                                          {group.items.length > 1 ? (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                removeDisplayItem(item)
                                              }
                                              aria-label={`Remove ${item.packageName} from Event List`}
                                              disabled={
                                                cloud.enabled && !cloudWritable
                                              }
                                              title="Remove from Event List"
                                              className="grid size-7 shrink-0 place-items-center rounded-full text-feasta-text-tertiary hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                            >
                                              <X
                                                aria-hidden="true"
                                                className="size-3.5"
                                              />
                                            </button>
                                          ) : null}
                                        </div>

                                        {item.configuration &&
                                        !rowFor(item)?.readOnly &&
                                        canAdjustDropOffOrderQuantity(
                                          item.configuration,
                                        ) ? (
                                          <div className="rounded-xl border border-feasta-border-soft/80 bg-feasta-canvas/60 px-3 py-2">
                                            <DropOffQuantityStepper
                                              compact
                                              quantity={effectiveDropOffOrderQuantity(
                                                item.configuration,
                                              )}
                                              maxQuantity={dropOffOrderLimitForConfiguration(
                                                item.configuration,
                                              )}
                                              packageName={item.packageName}
                                              disabled={
                                                cloud.enabled && !cloudWritable
                                              }
                                              saving={Boolean(
                                                quantitySavingKeys[
                                                  quantityKeyFor(item)
                                                ],
                                              )}
                                              onChange={(nextQty) => {
                                                setDropOffQuantity(
                                                  quantityKeyFor(item),
                                                  nextQty,
                                                );
                                              }}
                                            />
                                          </div>
                                        ) : null}

                                        {readOnlyNotice(item)}

                                        {servicesFor(item).length > 0 ? (
                                          <div className="space-y-1.5 rounded-xl bg-feasta-canvas px-3 py-2">
                                            {servicesFor(item).map(
                                              (service) => (
                                                <div
                                                  key={`${item.packageId}:${service.id}`}
                                                  className="flex items-center justify-between gap-2 text-xs"
                                                >
                                                  <div className="min-w-0">
                                                    <p className="truncate font-medium text-foreground">
                                                      + {service.name}
                                                    </p>
                                                    <p className="truncate text-[11px] text-feasta-text-secondary">
                                                      {service.providerName}
                                                      {service.category
                                                        ? ` · ${humanize(service.category)}`
                                                        : ""}
                                                    </p>
                                                  </div>
                                                  <div className="flex shrink-0 items-center gap-1.5">
                                                    <span className="font-semibold text-primary-strong">
                                                      {formatPrice(
                                                        service.price,
                                                      )}
                                                    </span>
                                                    {!cloud.enabled ? (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          removeService(
                                                            item.packageId,
                                                            service.id,
                                                          )
                                                        }
                                                        aria-label={`Remove ${service.name} from Event List`}
                                                        className="grid size-6 place-items-center rounded-full text-feasta-text-tertiary hover:bg-red-50 hover:text-red-700"
                                                      >
                                                        <X
                                                          aria-hidden="true"
                                                          className="size-3"
                                                        />
                                                      </button>
                                                    ) : null}
                                                  </div>
                                                </div>
                                              ),
                                            )}
                                          </div>
                                        ) : null}
                                      </div>
                                    ),
                                  )}
                                </div>

                                {/* Subtotal Row */}
                                <div className="mt-3 flex items-center justify-between border-t border-feasta-divider pt-3">
                                  <span className="text-xs font-semibold text-feasta-text-secondary">
                                    Subtotal
                                  </span>
                                  <span className="text-[15px] font-bold text-foreground">
                                    {groupAllKnown
                                      ? formatPrice(groupSubtotal)
                                      : groupSubtotal > 0
                                        ? `Est. ${formatPrice(groupSubtotal)}`
                                        : "Price unavailable"}
                                  </span>
                                </div>

                                {/* Per-Provider Action CTA */}
                                {groupHasDuplicatePackages ? (
                                  <p
                                    role="status"
                                    className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
                                  >
                                    Keep one package from {group.providerName}{" "}
                                    to continue to booking review.
                                  </p>
                                ) : primaryReviewHref ? (
                                  <Link
                                    href={primaryReviewHref}
                                    onClick={() =>
                                      closeDrawer({restoreFocus: false})
                                    }
                                    className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold !text-white shadow-[0_6px_16px_rgb(9_59_38/0.12)] outline-none transition-[background-color,transform] hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                    style={{color: "#ffffff"}}
                                  >
                                    <span>Review &amp; Request Booking</span>
                                    <ArrowRight
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </Link>
                                ) : setupHref ? (
                                  <Link
                                    href={setupHref}
                                    onClick={() =>
                                      closeDrawer({restoreFocus: false})
                                    }
                                    className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-primary/30 bg-primary-tint/60 px-4 text-sm font-semibold text-primary-strong outline-none transition-colors hover:bg-primary-tint focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                  >
                                    <span>Set Event Details</span>
                                    <ArrowRight
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </Link>
                                ) : readOnlyEditHref ? (
                                  <Link
                                    href={readOnlyEditHref}
                                    onClick={() =>
                                      closeDrawer({restoreFocus: false})
                                    }
                                    className="mt-3 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full border border-feasta-border-soft bg-feasta-canvas px-4 text-xs font-semibold text-foreground outline-none transition-colors hover:border-primary/30 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary"
                                  >
                                    <Pencil
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                    Edit details
                                  </Link>
                                ) : customItems.length > 0 &&
                                  packageItems.length === 0 ? (
                                  <Link
                                    href="/customer/event-list/review"
                                    onClick={() =>
                                      closeDrawer({restoreFocus: false})
                                    }
                                    className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold !text-white outline-none transition-colors hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                                    style={{color: "#ffffff"}}
                                  >
                                    <span>Review &amp; Request Booking</span>
                                    <ArrowRight
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </Link>
                                ) : null}
                              </article>
                            );
                          })}
                        </div>

                        <Link
                          href="/customer/providers"
                          onClick={() => closeDrawer({restoreFocus: false})}
                          className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[16px] border border-dashed border-primary/30 bg-feasta-canvas px-5 text-sm font-semibold text-foreground outline-none transition-[border-color,background-color,color] hover:border-primary/50 hover:bg-secondary hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <Plus
                            aria-hidden="true"
                            className="size-[18px]"
                            strokeWidth={1.8}
                          />
                          Browse More
                        </Link>
                      </div>

                      {/* COMPACT PLANNING FOOTER */}
                      <div className="shrink-0 border-t border-feasta-divider bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-5">
                        {providerGroups.length > 1 ? (
                          <div className="mb-2.5 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-feasta-text-secondary">
                                Planning estimate ({providerGroups.length}{" "}
                                providers)
                              </p>
                              <p className="text-[11px] leading-4 text-feasta-text-tertiary">
                                Each provider is requested and paid separately.
                              </p>
                            </div>
                            <p className="min-w-0 break-words text-base font-bold tabular-nums text-foreground sm:shrink-0 sm:text-right">
                              {allPricesKnown
                                ? formatPrice(knownTotal)
                                : knownTotal > 0
                                  ? `Est. ${formatPrice(knownTotal)}`
                                  : "Price unavailable"}
                            </p>
                          </div>
                        ) : (
                          <p className="mb-2 text-[11px] text-feasta-text-secondary">
                            Prices and availability are confirmed before you
                            send your request.
                          </p>
                        )}

                        <Link
                          href="/customer/event-list/review"
                          onClick={() => closeDrawer({restoreFocus: false})}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <span>Full List View</span>
                          <ArrowRight
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </Link>
                      </div>
                    </>
                  )}
                </CustomerEventListCloudDrawer>
              </aside>
              </div>
            </>,
            document.body,
          )
        : null}

      <Dialog
        open={clearDialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setClearConfirmOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="grid size-10 shrink-0 place-items-center rounded-full bg-destructive/10 text-destructive"
              >
                <Trash2 className="size-5" strokeWidth={1.9} />
              </span>
              <div className="min-w-0 space-y-1">
                <DialogTitle>Clear Event List?</DialogTitle>
                <DialogDescription>
                  Remove all {selectionCount} saved{" "}
                  {selectionCount === 1 ? "selection" : "selections"} from your
                  Event List? Your saved drafts and bookings will be kept.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="secondary"
              size="compact"
              onClick={() => setClearConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="compact"
              disabled={cloud.enabled && !cloudWritable}
              onClick={confirmClearItems}
            >
              Clear Event List
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {authenticated ? (
        <EventListAddFeedback
          key={`${session.generation}:${String(authenticated)}`}
          mounted={mounted}
          triggerRef={triggerRef}
          selectionCount={selectionCount}
          onOpenEventList={openDrawer}
          onArrivalPulseChange={setIconArriving}
        />
      ) : null}
    </>
  );
}

function subscribeToNothing() {
  return () => {};
}

function humanize(value: string): string {
  return value
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatPrice(price: number | null): string {
  if (price === null) {
    return "Price unavailable";
  }

  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
  }).format(price);
}
