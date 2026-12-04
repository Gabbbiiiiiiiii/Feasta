"use client";

import {eventListItemPrice} from "@/lib/customer/event-list/customer-event-list";
import {
  canAdjustDropOffOrderQuantity,
  dropOffOrderLimitForConfiguration,
  effectiveDropOffOrderQuantity,
  recalculateDropOffConfiguration,
} from "@/lib/customer/event-list/event-list-interactive-helpers";
import {fromWebItem} from "@/lib/customer/event-list/customer-event-list-cloud-contract";
import {
  checkProviderEventDateReadiness,
  type ProviderEventDateReadiness,
} from "@/lib/customer/event-list/event-list-provider-readiness";
import {useDebouncedDropOffQuantity} from "@/lib/customer/event-list/use-debounced-drop-off-quantity";
import {DropOffQuantityStepper} from "./drop-off-quantity-stepper";
import {
  EventListReviewCardSkeleton,
  EventListReviewItemSkeleton,
} from "./event-list-deleting-skeleton";

import {useCustomerEventListSession} from "@/lib/customer/event-list/customer-event-list";
import {CUSTOMER_EVENT_LIST_CLOUD_ENABLED} from "@/lib/customer/event-list/customer-event-list-cloud-transport";
import {useCustomerEventListCloudAsync} from "@/lib/customer/event-list/use-customer-event-list-cloud-async";
import {projectCanonicalBookingReview} from "@/lib/customer/event-list/configuration-edit";


import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock3,
  MapPin,
  PackageOpen,
  PartyPopper,
  Pencil,
  Plus,
  Store,
  Trash2,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import {EventServiceAreaInput} from "@/components/customer/bookings/event-service-area-input";
import {ConfigurationSummary} from "./configuration-summary";
import {canonicalPackageEditHref} from "@/lib/customer/event-list/configuration-edit";
import {eventListPackageEditHref} from "@/lib/customer/event-list/configuration-edit";
import {useRouter} from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {PhilippineDateInput} from "@/components/forms/philippine-date-input";
import {PreBookingCancellationCutoffNotice} from "@/components/customer/bookings/cancellation-cutoff-notice";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {auth} from "@/lib/firebase/client";
import {
  loadCustomerMenuItemForEditAction,
} from "@/app/customer/providers/menu-item-actions";
import {
  abandonUnresolvedCustomerBookingSubmission,
  bookingSubmissionRequiresPreviousRequestRecovery,
  bookingSubmissionRequiresRefundPolicyRefresh,
  hasPreviousBookingRequest,
  submitCustomerBookingRequest,
  reconcileCustomerBookingSubmission,
  type SubmitCustomMenuBookingRequestInput,
} from "@/lib/customer/bookings/customer-booking-submission-client";
import {
  buildRefundPolicyAcknowledgements,
  getCustomerBookingRefundPolicyDisclosures,
  normalizeDisclosureError,
  type CustomerRefundPolicyDisclosure,
  type CustomerRefundPolicyDisclosureResult,
  type RefundPolicyDisclosureError,
} from "@/lib/customer/bookings/customer-refund-policy-client";
import {
  customerEventListItemKey,
  type CustomerCustomMenuEventListItem,
  type CustomerEventListItem,
  type CustomerEventListSchedule,
  type CustomerPackageEventListItem,
  useCustomerEventList,
  useCustomerEventListSchedule,
  } from "@/lib/customer/event-list/customer-event-list";
import {
  CUSTOMER_PLANNING_EVENT_TYPES,
  formatCustomerEventDate,
  formatCustomerEventTime,
  manilaDateValue,
  type CustomerPlanningEventType,
} from "@/lib/customer/planning/event-planning-context";
import {
  menuServingGuestLabel,
  type ProviderMenuImage,
} from "@/lib/provider/provider-menu";

const money =
  new Intl.NumberFormat(
    "en-PH",
    {
      style: "currency",
      currency: "PHP",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    },
  );

const EVENT_TYPE_LABELS = {
  birthday: "Birthday",
  wedding: "Wedding",
  debut: "Debut",
  corporate: "Corporate",
  anniversary: "Anniversary",
  other: "Other",
} satisfies Record<
  CustomerPlanningEventType,
  string
>;

type ProviderGroup = {
  providerId: string;
  providerName: string;
  items: CustomerEventListItem[];
};

type EventDetailsDraft = {
  eventType: CustomerPlanningEventType | "";
  eventDate: string;
  eventTime: string;
  eventLocation: string;
  eventAddress: string;
  specialRequest: string;
};

type EventDetailsErrors =
  Partial<
    Record<
      keyof EventDetailsDraft,
      string
    >
  >;

type CompleteEventSchedule =
  CustomerEventListSchedule & {
    eventType: CustomerPlanningEventType;
    eventLocation: string;
    eventAddress: string;
  };

type RefundPolicyStatus =
  | "idle"
  | "loading"
  | "ready"
  | "error";

function CustomerEventListReviewSession({
  platformCommissionRateBps,
}: {
  platformCommissionRateBps?: number;
}) {
  const localList = useCustomerEventList();
  const cloudList = useCustomerEventListCloudAsync();
  const cloudProjections = useMemo(() =>
    cloudList.state.document?.entries.map(projectCanonicalBookingReview) ?? [],
    [cloudList.state.document],
  );
  const cloudItems = useMemo(() => cloudProjections.flatMap(
    (entry) => entry.status === "supported" ? [entry.item] : [],
  ), [cloudProjections]);
  const readOnlyCloud = cloudProjections.filter(
    (entry) => entry.status === "read_only",
  );
  const [providerReadiness, setProviderReadiness] = useState<
    ReadonlyMap<string, ProviderEventDateReadiness>
  >(new Map());
  const [deletingAtRevision, setDeletingAtRevision] = useState<
    Readonly<Record<string, number>>
  >({});
  const [clearingAtRevision, setClearingAtRevision] = useState<number | null>(
    null,
  );
  const [
    submissionError,
    setSubmissionError,
  ] =
    useState<string | null>(
      null,
    );
  const {
    optimistic: optimisticQuantities,
    savingKeys: quantitySavingKeys,
    setQuantity: setDropOffQuantity,
  } = useDebouncedDropOffQuantity({
    onCommit: async (key, nextQuantity) => {
      if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
        await cloudList.updateDropOffQuantityAsync(key, nextQuantity);
      } else if (!localList.updateDropOffQuantity(key, nextQuantity)) {
        throw new Error("Could not update order quantity.");
      }
    },
    onError: (message) => {
      setSubmissionError(message);
    },
  });
  const baseItems = CUSTOMER_EVENT_LIST_CLOUD_ENABLED ? cloudItems : localList.items;
  const items = useMemo(
    () =>
      baseItems.map((item) => {
        if (item.type === "custom_menu" || !item.configuration) return item;
        const key = CUSTOMER_EVENT_LIST_CLOUD_ENABLED
          ? fromWebItem(item).identity
          : item.packageId;
        const overrideQty = optimisticQuantities[key];
        if (overrideQty === undefined) return item;
        const recalculated = recalculateDropOffConfiguration(
          item.configuration,
          overrideQty,
        );
        return recalculated ? {...item, configuration: recalculated} : item;
      }),
    [baseItems, optimisticQuantities],
  );
  const readItems = () => CUSTOMER_EVENT_LIST_CLOUD_ENABLED
    ? items : localList.readItems();

  const submissionOwner = useRef(auth.currentUser?.uid);
  const [pendingRequestOwnerId, setPendingRequestOwnerId] = useState<string | undefined>(
    () => auth.currentUser?.uid,
  );
  const [submissionCheckVersion, setSubmissionCheckVersion] = useState(0);
  const [freshAttempt, setFreshAttempt] = useState(false);
  const [unresolvedRequest, setUnresolvedRequest] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    void (auth.authStateReady?.() ?? Promise.resolve()).then(() => {
      if (!mounted) return;
      if (!submissionOwner.current) submissionOwner.current = auth.currentUser?.uid;
      setPendingRequestOwnerId(submissionOwner.current ?? auth.currentUser?.uid);
    });
    return () => { mounted = false; };
  }, []);
  void submissionCheckVersion;
  const hasPendingPreviousRequest = Boolean(
    pendingRequestOwnerId &&
      typeof hasPreviousBookingRequest === "function" &&
      hasPreviousBookingRequest(pendingRequestOwnerId),
  );
  const showPreviousRequestRecovery =
    (hasPendingPreviousRequest && !freshAttempt) || unresolvedRequest;
  const router =
    useRouter();

  const {removeSubmittedItems} = localList;
  const localSchedule = useCustomerEventListSchedule();
  const schedule = CUSTOMER_EVENT_LIST_CLOUD_ENABLED
    ? (cloudList.state.document?.schedule as CustomerEventListSchedule | null ?? null)
    : localSchedule;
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
    if (readinessTargets.length === 0) return;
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
  }, [readinessTargets]);

  const [
    eventDialogOpen,
    setEventDialogOpen,
  ] =
    useState(false);

  const [
    eventDraft,
    setEventDraft,
  ] =
    useState<EventDetailsDraft>(
      emptyEventDraft(),
    );

  const [
    eventErrors,
    setEventErrors,
  ] =
    useState<EventDetailsErrors>(
      {},
    );

  const [
    refundPolicyStatus,
    setRefundPolicyStatus,
  ] =
    useState<RefundPolicyStatus>(
      "idle",
    );

  const [
    refundPolicyResult,
    setRefundPolicyResult,
  ] =
    useState<CustomerRefundPolicyDisclosureResult | null>(
      null,
    );

  const [
    refundPolicyError,
    setRefundPolicyError,
  ] =
    useState<RefundPolicyDisclosureError | null>(
      null,
    );

  const [
    refundPolicyNotice,
    setRefundPolicyNotice,
  ] =
    useState<string | null>(
      null,
    );

  const [
    refundRetryNonce,
    setRefundRetryNonce,
  ] =
    useState(0);

  const [
    acknowledgedPolicyKeys,
    setAcknowledgedPolicyKeys,
  ] =
    useState<
      Record<string, string>
    >({});

  const [
    isSubmitting,
    setIsSubmitting,
  ] =
    useState(false);

  const [
    menuEditOpen,
    setMenuEditOpen,
  ] =
    useState(false);

  const [
    clearConfirmOpen,
    setClearConfirmOpen,
  ] =
    useState(false);

  const [
    menuEditSourceItem,
    setMenuEditSourceItem,
  ] =
    useState<CustomerCustomMenuEventListItem | null>(
      null,
    );

  const [
    menuEditRecord,
    setMenuEditRecord,
  ] =
    useState<ProviderMenuImage | null>(
      null,
    );

  const [
    menuEditSelectedId,
    setMenuEditSelectedId,
  ] =
    useState<string | null>(
      null,
    );

  const [
    menuEditLoading,
    setMenuEditLoading,
  ] =
    useState(false);

  const [
    menuEditError,
    setMenuEditError,
  ] =
    useState<string | null>(
      null,
    );
  const submissionIdentityRef =
    useRef<{
      draftKey: string;
      clientRequestId: string;
    } | null>(null);

  const providerGroups =
    useMemo(() => {
      const groups =
        new Map<
          string,
          ProviderGroup
        >();

      for (const item of items) {
        const current =
          groups.get(
            item.providerId,
          );

        if (current) {
          current.items.push(
            item,
          );
          continue;
        }

        groups.set(
          item.providerId,
          {
            providerId:
              item.providerId,

            providerName:
              item.providerName,

            items: [
              item,
            ],
          },
        );
      }

      return [
        ...groups.values(),
      ];
    }, [items]);

  const {
    estimatedTotal,
    allPricesKnown,
  } =
    useMemo(() => {
      let total = 0;
      let known = true;

      // Preserve planning estimates even when a saved selection is read-only.
      // Booking and editing eligibility are checked separately.
      for (const entry of readOnlyCloud) {
        if (entry.status !== "read_only") continue;

        const configuration = entry.preserved.configuration;
        const configuredValue =
          configuration &&
          typeof configuration === "object" &&
          "estimatedTotal" in configuration
            ? configuration.estimatedTotal
            : null;

        const savedValue = entry.preserved.estimatedPrice;

        const configuredPrice =
          typeof configuredValue === "number" &&
          Number.isFinite(configuredValue) &&
          configuredValue >= 0
            ? configuredValue
            : null;

        const fallbackPrice =
          typeof savedValue === "number" &&
          Number.isFinite(savedValue) &&
          savedValue >= 0
            ? savedValue
            : null;

        const selectionPrice = configuredPrice ?? fallbackPrice;

        if (selectionPrice === null) {
          known = false;
        } else {
          total += selectionPrice;
        }
      }

      for (const item of items) {
        const itemPrice = eventListItemPrice(item);
        if (
          itemPrice === null
        ) {
          known = false;
        }
        else {
          total +=
            itemPrice;
        }

        if (
          item.type ===
          "custom_menu"
        ) {
          continue;
        }

        for (
          const service of
          item.configuration
            ?.selectedEventServices ??
          []
        ) {
          if (
            service.price ===
            null
          ) {
            known = false;
          }
          else {
            total +=
              service.price;
          }
        }
      }

      return {
        estimatedTotal:
          total,

        allPricesKnown:
          known,
      };
    }, [items, readOnlyCloud]);

  const customMenuItems =
    useMemo(
      () =>
        items.filter(
          (
            item,
          ): item is CustomerCustomMenuEventListItem =>
            item.type ===
            "custom_menu",
        ),
      [items],
    );

  const packageItems =
    useMemo(
      () =>
        items.filter(
          (
            item,
          ): item is CustomerPackageEventListItem =>
            item.type !==
            "custom_menu",
        ),
      [items],
    );

  const customMenuProviderIds =
    useMemo(
      () =>
        [
          ...new Set(
            customMenuItems.map(
              (item) =>
                item.providerId,
            ),
          ),
        ],
      [customMenuItems],
    );

  const hasCustomMenuItems =
    customMenuItems.length > 0;

  const hasPackageItems =
    packageItems.length > 0;

  const cloudStateBlocked = CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
    (cloudList.state.status !== "ready" || (cloudList.recovery != null && !["idle", "confirmed"].includes(cloudList.recovery.status)));
  const cloudReviewBlocked = cloudStateBlocked || (CUSTOMER_EVENT_LIST_CLOUD_ENABLED && readOnlyCloud.length > 0);
  const customMenuEligible =
    !cloudReviewBlocked && hasCustomMenuItems &&
    !hasPackageItems &&
    customMenuProviderIds.length === 1;

  const customMenuProviderId =
    customMenuEligible
      ? customMenuProviderIds[0] ??
        null
      : null;


  const eventDetailsComplete =
    isCompleteEventSchedule(
      schedule,
    );
  const [bookingAgreements, setBookingAgreements] = useState<BookingAgreementDisclosure[]>([]);
  const [agreementKeys, setAgreementKeys] = useState<Record<string, string>>({});
  const [agreementError, setAgreementError] = useState<string | null>(null);
  const [agreementNonce, setAgreementNonce] = useState(0);
  const [loadedAgreementSelection, setLoadedAgreementSelection] = useState<string | null>(null);
  const agreementSelection = schedule && customMenuEligible ? JSON.stringify({clientRequestId: "agreement-preview",
    cateringSelectionType: "custom_menu", providerId: customMenuProviderId, eventType: schedule.eventType,
    eventDate: schedule.eventDate, eventTime: schedule.eventTime, eventLocation: schedule.eventLocation,
    eventAddress: schedule.eventAddress, menuSelections: customMenuItems.map(item => ({menuItemId: item.menuItemId, servingOptionId: item.servingOptionId}))
      .sort((a, b) => `${a.menuItemId}:${a.servingOptionId}`.localeCompare(`${b.menuItemId}:${b.servingOptionId}`)),
    addonIds: [], willArrangeOwnAddOns: false, policyAcknowledgements: []}) : null;
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setBookingAgreements([]); setAgreementKeys({}); setAgreementError(null); setLoadedAgreementSelection(null);
      if (!agreementSelection) return;
      try {
        const result = await getCustomerBookingPaymentAgreements(JSON.parse(agreementSelection));
        if (active) { setBookingAgreements(result); setLoadedAgreementSelection(agreementSelection); }
      } catch (error) { if (active) setAgreementError(error instanceof Error ? error.message : "Agreement could not be loaded."); }
    });
    return () => { active = false; };
  }, [agreementSelection, agreementNonce]);
  const agreementsReady = loadedAgreementSelection === agreementSelection && bookingAgreements.length > 0 && bookingAgreements.every(item => agreementKeys[item.providerId] === item.agreementKey);

  useEffect(() => {
    if (
      !customMenuEligible ||
      !customMenuProviderId
    ) {
      return undefined;
    }

    let cancelled =
      false;

    const timer =
      window.setTimeout(
        () => {
          void (
            async () => {
              setRefundPolicyStatus(
                "loading",
              );

              setRefundPolicyError(
                null,
              );

              try {
                const result =
                  await getCustomerBookingRefundPolicyDisclosures(
                    {
                      cateringSelectionType:
                        "custom_menu",

                      providerId:
                        customMenuProviderId,

                      addonIds: [],
                    },
                  );

                if (cancelled) {
                  return;
                }

                setRefundPolicyResult(
                  result,
                );

                setRefundPolicyStatus(
                  "ready",
                );

                setAcknowledgedPolicyKeys(
                  {},
                );
              }
              catch (error) {
                if (cancelled) {
                  return;
                }

                setRefundPolicyResult(
                  null,
                );

                setRefundPolicyError(
                  normalizeDisclosureError(
                    error,
                  ),
                );

                setRefundPolicyStatus(
                  "error",
                );
              }
            }
          )();
        },
        0,
      );

    return () => {
      cancelled =
        true;

      window.clearTimeout(
        timer,
      );
    };
  }, [
    customMenuEligible,
    customMenuProviderId,
    refundRetryNonce,
  ]);

  async function openCustomMenuEditor(
    item: CustomerCustomMenuEventListItem,
  ) {
    setMenuEditSourceItem(
      item,
    );

    setMenuEditRecord(
      null,
    );

    setMenuEditSelectedId(
      null,
    );

    setMenuEditError(
      null,
    );

    setMenuEditOpen(
      true,
    );

    setMenuEditLoading(
      true,
    );

    try {
      const currentItem =
        await loadCustomerMenuItemForEditAction(
          {
            providerId:
              item.providerId,

            menuItemId:
              item.menuItemId,
          },
        );

      if (!currentItem) {
        setMenuEditError(
          "This menu item is no longer available.",
        );

        return;
      }

      const options =
        currentItem.servingOptions ??
        [];

      if (options.length === 0) {
        setMenuEditError(
          "This menu item does not currently have selectable serving sizes.",
        );

        return;
      }

      setMenuEditRecord(
        currentItem,
      );

      setMenuEditSelectedId(
        options.some(
          (option) =>
            option.id ===
            item.servingOptionId,
        )
          ? item.servingOptionId
          : null,
      );
    }
    catch {
      setMenuEditError(
        "The latest menu information could not be loaded. Please try again.",
      );
    }
    finally {
      setMenuEditLoading(
        false,
      );
    }
  }

  async function saveCustomMenuEdit() {
    if (!auth.currentUser || auth.currentUser.uid !== submissionOwner.current) {
      setMenuEditError("Sign in with the original account to save changes."); return;
    }
    if (!menuEditSourceItem || !readItems().some(item => customerEventListItemKey(item) === customerEventListItemKey(menuEditSourceItem))) {
      setMenuEditError("This item was deleted or cleared. Return to Event List."); return;
    }

    if (
      !menuEditSourceItem ||
      !menuEditRecord ||
      !menuEditSelectedId
    ) {
      return;
    }

    const selected =
      (
        menuEditRecord
          .servingOptions ??
        []
      ).find(
        (option) =>
          option.id ===
          menuEditSelectedId,
      );

    if (!selected) {
      setMenuEditError(
        "Choose an available serving size.",
      );

      return;
    }

    const updated:
      CustomerCustomMenuEventListItem =
    {
      ...menuEditSourceItem,

      menuItemName:
        menuEditRecord.title ||
        menuEditSourceItem
          .menuItemName,

      servingOptionId:
        selected.id,

      servingOptionName:
        selected.name,

      servingDescription:
        selected.description,

      servingMinimumGuests:
        selected.minimumGuests,

      servingMaximumGuests:
        selected.maximumGuests,

      price:
        selected.price,

      imageUrl:
        menuEditRecord.url,
    };

    if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
      // Changing serving variant changes canonical identity; it cannot be
      // silently overwritten as if it were the same saved selection.
      if (updated.servingOptionId !== menuEditSourceItem.servingOptionId) {
        setMenuEditError("To change serving size, remove the old selection and add the new size.");
        return;
      }
      try {
        await cloudList.saveItemAsync(updated);
        setRecoveryNotice("Menu edit sent. Waiting for server-confirmed Event List state.");
      } catch (error) {
        setMenuEditError(error instanceof Error ? error.message :
          "The menu edit was not confirmed.");
        return;
      }
    } else {
      localList.addItem(updated);
    }

    submissionIdentityRef.current =
      null;

    setSubmissionError(
      null,
    );

    setMenuEditOpen(
      false,
    );
  }
  function openEventEditor() {
    setEventErrors(
      {},
    );

    setEventDraft(
      eventDraftFromSchedule(
        schedule,
      ),
    );

    setEventDialogOpen(
      true,
    );
  }

  async function saveEventDetails() {
    if (!auth.currentUser || auth.currentUser.uid !== submissionOwner.current) {
      setSubmissionError("Sign in with the original account to save changes."); return;
    }

    const result =
      validateEventDraft(eventDraft);

    setEventErrors(
      result.errors,
    );

    if (!result.schedule) {
      return;
    }

    try {
      if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
        await cloudList.writeScheduleAsync(result.schedule);
        setRecoveryNotice("Schedule change sent. Waiting for cloud confirmation.");
      } else {
        localList.writeSchedule(result.schedule);
      }
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message :
        "The event schedule was not confirmed.");
      return;
    }

    submissionIdentityRef.current =
      null;

    setSubmissionError(
      null,
    );

    setEventDialogOpen(
      false,
    );
  }

  const currentCloudRevision = cloudList.state.document?.revision ?? -1;
  const isItemDeleting = (key: string) =>
    CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
    deletingAtRevision[key] !== undefined &&
    deletingAtRevision[key] === currentCloudRevision;
  const clearingList =
    CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
    clearingAtRevision !== null &&
    clearingAtRevision === currentCloudRevision;

  async function removeItem(
    item: CustomerEventListItem,
  ) {
    const deleteKey = customerEventListItemKey(item);
    const rev = currentCloudRevision;
    if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
      setDeletingAtRevision((current) => ({...current, [deleteKey]: rev}));
    }
    try {
      if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
        await cloudList.removeItemAsync(item);
        setRecoveryNotice("Removal sent. Waiting for cloud confirmation.");
      } else {
        localList.removeItem(deleteKey);
      }
    } catch (error) {
      if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
        setDeletingAtRevision((current) => {
          if (current[deleteKey] !== rev) return current;
          const next = {...current};
          delete next[deleteKey];
          return next;
        });
      }
      setSubmissionError(error instanceof Error ? error.message :
        "Removal could not be confirmed.");
      return;
    }

    submissionIdentityRef.current =
      null;

    setSubmissionError(
      null,
    );
  }

  function updateAcknowledgement(
    policy:
      CustomerRefundPolicyDisclosure,
    checked: boolean,
  ) {
    setAcknowledgedPolicyKeys(
      (current) => {
        if (checked) {
          return {
            ...current,

            [policy.providerId]:
              policy.effectivePolicyKey,
          };
        }

        const next = {
          ...current,
        };

        delete next[
          policy.providerId
        ];

        return next;
      },
    );
  }

  async function applyRejectedRecovery(notice: string) {
    setAcknowledgedPolicyKeys({});
    setAgreementKeys({});
    setBookingAgreements([]);
    setAgreementNonce(value => value + 1);
    setRefundRetryNonce(value => value + 1);
    setUnresolvedRequest(false);
    setFreshAttempt(true);
    setRecoveryNotice(notice);
  }

  async function checkPreviousRequest() {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFreshAttempt(false);
    try {
      const result = await reconcileCustomerBookingSubmission(submissionOwner.current);
      setUnresolvedRequest(result.outcome === "unresolved");
      if (result.outcome === "confirmed_created") {
        router.replace(`/customer/bookings?submitted=${encodeURIComponent(result.booking.bookingId)}`);
      } else if (result.outcome === "confirmed_rejected") {
        await applyRejectedRecovery(
          "Previous request was confirmed rejected. Review and acknowledge the current policies and agreement. Submit Booking will start a fresh attempt.",
        );
      } else {
        setRecoveryNotice("Previous request is unresolved. Another submission is blocked. Keep this request and check again, or start a new attempt if you never received confirmation.");
      }
    } catch (error) {
      setRecoveryNotice(error instanceof Error ? error.message : "Unable to check the previous request. Check again.");
    } finally {
      setIsSubmitting(false);
      setSubmissionCheckVersion((version) => version + 1);
    }
  }

  async function startNewAttemptAfterUnresolved() {
    if (isSubmitting || !unresolvedRequest) return;
    setIsSubmitting(true);
    try {
      const result = await abandonUnresolvedCustomerBookingSubmission(submissionOwner.current);
      if (result.outcome === "confirmed_created") {
        router.replace(`/customer/bookings?submitted=${encodeURIComponent(result.booking.bookingId)}`);
        return;
      }
      await applyRejectedRecovery(
        "Previous unresolved request was closed. Review and acknowledge the current policies and agreement. Submit Booking will start a fresh attempt.",
      );
    } catch (error) {
      setRecoveryNotice(error instanceof Error ? error.message : "Unable to start a new attempt. Check again.");
    } finally {
      setIsSubmitting(false);
      setSubmissionCheckVersion((version) => version + 1);
    }
  }

  async function submitCustomMenuBooking() {
    if (!agreementsReady) {
      setSubmissionError("Review and acknowledge the current Booking & Payment Agreement before submitting.");
      return;
    }
    setSubmissionError(
      null,
    );

    if (
      isSubmitting ||
      !customMenuEligible ||
      !customMenuProviderId
    ) {
      return;
    }

    if (
      !schedule ||
      !isCompleteEventSchedule(
        schedule,
      )
    ) {
      setSubmissionError(
        "Complete the event details before submitting your booking.",
      );

      openEventEditor();

      return;
    }

    const currentEventValidation =
      validateCompleteScheduleForSubmission(schedule);

    if (currentEventValidation) {
      setSubmissionError(
        currentEventValidation,
      );

      openEventEditor();

      return;
    }

    if (
      refundPolicyStatus !==
        "ready" ||
      !refundPolicyResult
    ) {
      setSubmissionError(
        "Wait for the current refund policy to load before submitting.",
      );

      return;
    }

    const everyPolicyAcknowledged =
      refundPolicyResult.policies.every(
        (policy) =>
          acknowledgedPolicyKeys[
            policy.providerId
          ] ===
          policy.effectivePolicyKey,
      );

    if (
      !everyPolicyAcknowledged
    ) {
      setSubmissionError(
        "Review and acknowledge the Provider refund policy before submitting.",
      );

      return;
    }

    try {
      setIsSubmitting(
        true,
      );

      const menuSelections =
        customMenuItems
          .map(
            (item) => ({
              menuItemId:
                item.menuItemId,

              servingOptionId:
                item.servingOptionId,
            }),
          )
          .sort(
            (left, right) =>
              `${left.menuItemId}:${left.servingOptionId}`.localeCompare(
                `${right.menuItemId}:${right.servingOptionId}`,
              ),
          );

      const draftKey =
        JSON.stringify({
          providerId:
            customMenuProviderId,

          menuSelections,

          eventType:
            schedule.eventType,

          eventDate:
            schedule.eventDate,

          eventTime:
            schedule.eventTime,
          eventLocation:
            schedule.eventLocation,

          eventAddress:
            schedule.eventAddress,

          specialRequest:
            schedule.specialRequest ??
            "",
        });

      const clientRequestId =
        getSubmissionClientRequestId(
          draftKey,
          submissionIdentityRef,
        );

      const input:
        SubmitCustomMenuBookingRequestInput =
        {
          clientRequestId,

          cateringSelectionType:
            "custom_menu",

          providerId:
            customMenuProviderId,

          eventType:
            schedule.eventType,

          eventDate:
            schedule.eventDate,

          eventTime:
            schedule.eventTime,
          eventLocation:
            schedule.eventLocation,

          eventAddress:
            schedule.eventAddress,
          menuSelections,

          addonIds: [],

          ...(schedule.specialRequest
            ? {
                specialRequest:
                  schedule.specialRequest,
              }
            : {}),

          willArrangeOwnAddOns:
            false,

          policyAcknowledgements:
            buildRefundPolicyAcknowledgements(
              refundPolicyResult
                .policies,
            ),
        };

      const result =
        await submitCustomerBookingRequest(
          {...input, agreementAcknowledgements: bookingAgreements.map(({providerId, agreementKey}) => ({providerId, agreementKey}))},
          {customerId: submissionOwner.current, freshAttempt},
        );

      // Cloud cleanup requires booking-proof snapshots and cannot be replaced
      // with ordinary client-side removal. Retain cloud entries until proven.
      if (!CUSTOMER_EVENT_LIST_CLOUD_ENABLED) {
        removeSubmittedItems(customMenuItems);
      }

      router.replace(
        `/customer/bookings?submitted=${encodeURIComponent(
          result.bookingId,
        )}`,
      );
    }
    catch (error) {
      if ((error as {reason?: string})?.reason?.startsWith("BOOKING_PAYMENT_AGREEMENT_")) {
        setAgreementKeys({}); setBookingAgreements([]); setAgreementNonce(value => value + 1);
      }
      if (
        bookingSubmissionRequiresRefundPolicyRefresh(
          error,
        )
      ) {
        setAcknowledgedPolicyKeys(
          {},
        );

        setRefundPolicyNotice(
          "A Provider refund policy changed. Review the updated policy and acknowledge it again before submitting.",
        );

        setRefundRetryNonce(
          (current) =>
            current + 1,
        );
      }

      if (bookingSubmissionRequiresPreviousRequestRecovery(error)) {
        setUnresolvedRequest(true);
        setRecoveryNotice(
          "Previous request is unresolved. Check Previous Request, or start a new attempt if you never received confirmation.",
        );
      }

      setSubmissionError(
        error instanceof Error &&
          error.message.trim()
          ? error.message
          : "We could not submit your booking request. Please try again.",
      );
    }
    finally {
      setIsSubmitting(
        false,
      );
      setSubmissionCheckVersion((version) => version + 1);
    }
  }

  if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
      !["ready", "missing", "pending", "error"].includes(cloudList.state.status)) {
    return <main className="mx-auto max-w-5xl p-6" role="status">
      Loading your server-confirmed Event List…
    </main>;
  }

  if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
      cloudList.state.status === "missing") {
    return <main className="mx-auto max-w-5xl space-y-4 p-6">
      <h1 className="text-2xl font-bold">Your cloud Event List is not initialized</h1>
      <p>Your existing local selections will be imported only when you choose to initialize.</p>
      <button type="button" className="rounded-full bg-primary px-5 py-3 text-white"
        onClick={() => { void cloudList.initializeCloudListAsync(
          localList.items, localList.readSchedule(),
        ).catch(error => setSubmissionError(
          error instanceof Error ? error.message : "Cloud initialization failed.",
        )); }}>
        Import saved Event List
      </button>
      {submissionError && <p role="alert">{submissionError}</p>}
    </main>;
  }

  // A failed or unresolved cloud read must not masquerade as an empty list.
  if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
      cloudList.state.status === "error" &&
      items.length === 0 && readOnlyCloud.length === 0) {
    return <main role="alert" className="mx-auto max-w-5xl p-6">
      The cloud Event List could not be verified. Your saved selections have not been deleted.
      Check your connection and sign-in state, then retry.
    </main>;
  }

  if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
      cloudList.state.status === "pending" &&
      items.length === 0 && readOnlyCloud.length === 0) {
    return <main role="status" className="mx-auto max-w-5xl p-6">
      Waiting for Firestore to confirm your Event List.
    </main>;
  }

  if (CUSTOMER_EVENT_LIST_CLOUD_ENABLED &&
      cloudList.state.status === "ready" &&
      (cloudList.state.document?.entries.length ?? 0) > 0 &&
      items.length === 0 && readOnlyCloud.length === 0) {
    return <main role="alert" className="mx-auto max-w-5xl p-6">
      Cloud selections were received but could not be displayed.
      No saved entries have been removed.
    </main>;
  }

  if (items.length === 0 && readOnlyCloud.length === 0) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
        <section className="rounded-[24px] border border-feasta-border-soft bg-white p-6 text-center shadow-[0_8px_28px_rgb(0_75_59/0.04)] sm:p-8">
          <h1 className="text-2xl font-extrabold text-foreground">
            Your Event List is empty
          </h1>
          {showPreviousRequestRecovery || recoveryNotice ? (
            <div className="mt-3 flex flex-col items-center gap-2">
              {showPreviousRequestRecovery ? (
                <button type="button" className="min-h-11 font-semibold text-primary" disabled={isSubmitting} onClick={checkPreviousRequest}>Check Previous Request</button>
              ) : null}
              {unresolvedRequest ? <button type="button" className="min-h-11 font-semibold text-primary" disabled={isSubmitting} onClick={startNewAttemptAfterUnresolved}>Start a new attempt</button> : null}
              {recoveryNotice ? <p role="status">{recoveryNotice}</p> : null}
            </div>
          ) : null}

          <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-feasta-text-secondary">
            Browse providers, packages, and menu items before reviewing your event.
          </p>

          <Link
            href="/customer/providers"
            className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            Browse providers

            <ArrowRight
              aria-hidden="true"
              className="size-4"
            />
          </Link>
        </section>
      </main>
    );
  }

  const mixedBookingTypes =
    hasCustomMenuItems &&
    hasPackageItems;

  const multipleMenuProviders =
    hasCustomMenuItems &&
    !hasPackageItems &&
    customMenuProviderIds.length > 1;

  const everyPolicyAcknowledged =
    refundPolicyStatus ===
      "ready" &&
    refundPolicyResult !==
      null &&
    refundPolicyResult.policies.every(
      (policy) =>
        acknowledgedPolicyKeys[
          policy.providerId
        ] ===
        policy.effectivePolicyKey,
    );

  return (
    <>
      <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-8 sm:px-6 lg:px-8">
        {showPreviousRequestRecovery || recoveryNotice ? (
          <div className="flex flex-wrap items-center gap-3">
            {showPreviousRequestRecovery ? (
              <button type="button" className="min-h-11 font-semibold text-primary" disabled={isSubmitting} onClick={checkPreviousRequest}>Check Previous Request</button>
            ) : null}
            {unresolvedRequest ? <button type="button" className="min-h-11 font-semibold text-primary" disabled={isSubmitting} onClick={startNewAttemptAfterUnresolved}>Start a new attempt</button> : null}
            {recoveryNotice ? <p role="status">{recoveryNotice}</p> : null}
          </div>
        ) : null}
        <header>
          <Link
            href="/customer/providers"
            className="inline-flex min-h-10 items-center gap-2 rounded-full text-sm font-bold text-primary-strong outline-none transition hover:text-primary focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <ArrowLeft
              aria-hidden="true"
              className="size-4"
            />

            Continue browsing
          </Link>

          <p className="mt-6 text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
            Your selections
          </p>

          <h1 className="mt-2 text-3xl font-extrabold tracking-[-0.035em] text-foreground sm:text-4xl">
            Event List
          </h1>
          {CUSTOMER_EVENT_LIST_CLOUD_ENABLED && (
            <div className="mt-3 space-y-2">
              {cloudList.recovery?.status === "uncertain" || cloudList.state.status !== "ready" ? (
                <p role="status" className="text-sm text-feasta-text-secondary">
                  {cloudList.recovery?.status === "uncertain"
                    ? "An earlier cloud change needs a same-request retry."
                    : cloudList.state.status === "pending"
                      ? "Waiting for cloud confirmation…"
                      : "Cloud Event List is not ready for changes."}
                </p>
              ) : null}
              {cloudList.recovery?.status === "uncertain" && (
                <button type="button" className="rounded-full border px-4 py-2"
                  onClick={() => { void cloudList.retryUncertainAsync().catch(error =>
                    setSubmissionError(error instanceof Error ? error.message : "Retry failed.")); }}>
                  Retry pending cloud change
                </button>
              )}
              {cloudList.state.status === "ready" && items.length > 0 && (
                <>
                  <button
                    type="button"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-feasta-border-soft bg-white px-3.5 text-xs font-semibold text-feasta-text-secondary transition-colors hover:border-destructive/30 hover:bg-destructive-subtle hover:text-destructive"
                    onClick={() => setClearConfirmOpen(true)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    Clear saved list
                  </button>
                  <Dialog
                    open={clearConfirmOpen}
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
                              Remove all saved selections from your Event List? Your saved drafts and bookings will be kept.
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
                          onClick={() => {
                            setClearConfirmOpen(false);
                            const rev = currentCloudRevision;
                            setClearingAtRevision(rev);
                            void cloudList
                              .clearListAsync()
                              .catch((error) => {
                                setClearingAtRevision((current) =>
                                  current === rev ? null : current,
                                );
                                setSubmissionError(
                                  error instanceof Error
                                    ? error.message
                                    : "Clear failed.",
                                );
                              });
                          }}
                        >
                          Clear Event List
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </>
              )}
              {submissionError && <p role="alert" className="text-sm text-destructive">{submissionError}</p>}
            </div>
          )}

          <p className="mt-3 max-w-2xl text-sm leading-6 text-feasta-text-secondary">
            Review each provider below and request bookings one at a time. Each provider confirms availability and handles payment separately.
          </p>
        </header>

        {(hasCustomMenuItems || schedule) ? (
        <section className="rounded-[24px] border border-feasta-border-soft bg-white p-5 shadow-[0_8px_28px_rgb(0_75_59/0.04)] sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.1em] text-primary-strong">
                Your event
              </p>

              <h2 className="mt-2 text-xl font-extrabold text-foreground">
                Event schedule
              </h2>
            </div>

            {hasCustomMenuItems ? (
              <button
                type="button"
                onClick={
                  openEventEditor
                }
                className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-full border border-feasta-border-soft bg-white px-4 text-sm font-bold text-primary-strong outline-none transition hover:border-primary/25 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <Pencil
                  aria-hidden="true"
                  className="size-4"
                />

                {eventDetailsComplete
                  ? "Edit event"
                  : "Complete event details"}
              </button>
            ) : null}
          </div>

          {schedule ? (
            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <EventDetail
                icon={
                  <CalendarDays className="size-4" />
                }
                label="Event date"
                value={
                  formatCustomerEventDate(
                    schedule.eventDate,
                  )
                }
              />

              <EventDetail
                icon={
                  <Clock3 className="size-4" />
                }
                label="Start time"
                value={
                  formatCustomerEventTime(
                    schedule.eventTime,
                  )
                }
              />

              {!hasCustomMenuItems && schedule.eventEndTime ? (
                <EventDetail
                  icon={
                    <Clock3 className="size-4" />
                  }
                  label="End time"
                  value={
                    formatCustomerEventTime(
                      schedule.eventEndTime,
                    )
                  }
                />
              ) : null}

              {schedule.eventType ? (
                <EventDetail
                  icon={
                    <PartyPopper className="size-4" />
                  }
                  label="Event type"
                  value={
                    EVENT_TYPE_LABELS[
                      schedule.eventType
                    ]
                  }
                />
              ) : null}

              {!hasCustomMenuItems && schedule.guestCount !==
              undefined ? (
                <EventDetail
                  icon={
                    <UsersRound className="size-4" />
                  }
                  label="Guests"
                  value={`${schedule.guestCount} guests`}
                />
              ) : null}

              {schedule.eventLocation ? (
                <EventDetail
                  icon={
                    <MapPin className="size-4" />
                  }
                  label="Event location"
                  value={
                    schedule.eventLocation
                  }
                />
              ) : null}
            </dl>
          ) : (
            <p className="mt-3 text-sm leading-6 text-feasta-text-secondary">
              Add your event details before submitting this Event List.
            </p>
          )}

          {schedule?.eventAddress ? (
            <div className="mt-3 rounded-[16px] border border-feasta-border-soft bg-feasta-canvas p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                Complete event address
              </p>

              <p className="mt-1 text-sm font-semibold leading-6 text-foreground">
                {schedule.eventAddress}
              </p>
            </div>
          ) : null}

          {schedule?.specialRequest ? (
            <div className="mt-3 rounded-[16px] border border-feasta-border-soft bg-feasta-canvas p-4">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                Special request
              </p>

              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-foreground">
                {schedule.specialRequest}
              </p>
            </div>
          ) : null}
        </section>
        ) : null}

        {CUSTOMER_EVENT_LIST_CLOUD_ENABLED && readOnlyCloud.length > 0 && (
          <div
            className="grid gap-5"
            aria-label="Saved selections requiring compatible review"
          >
            {readOnlyCloud.map((entry) =>
              entry.status === "read_only" ? (
                clearingList ? (
                  <EventListReviewCardSkeleton
                    key={entry.preserved.identity}
                    label="Clearing Event List"
                  />
                ) : (
                <section
                  key={entry.preserved.identity}
                  className="overflow-hidden rounded-[24px] border border-feasta-border-soft bg-white shadow-[0_8px_28px_rgb(0_75_59/0.04)]"
                >
                  <header className="flex items-center gap-3 border-b border-feasta-divider bg-feasta-canvas px-5 py-4 sm:px-6">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary-strong">
                      <Store aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-primary-strong">
                        Provider
                      </p>
                      <h2 className="truncate text-base font-extrabold text-foreground">
                        {String(entry.preserved.providerName)}
                      </h2>
                    </div>
                  </header>

                  <div className="p-4 sm:p-5">
                    <article className="rounded-[16px] border border-feasta-border-soft bg-white p-4">
                      <div className="flex flex-col gap-4 sm:flex-row">
                        <div className="shrink-0">
                          {typeof entry.preserved.imageUrl === "string" &&
                          entry.preserved.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={entry.preserved.imageUrl}
                              alt=""
                              className="size-20 rounded-xl object-cover sm:size-24"
                            />
                          ) : (
                            <div className="grid size-20 place-items-center rounded-xl bg-feasta-surface-muted sm:size-24">
                              <PackageOpen
                                aria-hidden="true"
                                className="size-7 text-feasta-text-tertiary"
                              />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-extrabold leading-6 text-foreground">
                            {String(entry.preserved.name)}
                          </h3>

                          <p className="mt-1 text-xs text-feasta-text-secondary">
                            Saved Event List selection
                          </p>

                          <p className="mt-3 text-xl font-extrabold text-primary-strong">
                            {typeof entry.preserved.estimatedPrice === "number"
                              ? money.format(entry.preserved.estimatedPrice)
                              : "Price unavailable"}
                          </p>

                          <p className="mt-1 text-xs text-feasta-text-secondary">
                            Saved planning estimate
                          </p>
                        </div>
                      </div>

                      <div
                        role="status"
                        className="mt-4 rounded-[14px] border border-primary/10 bg-secondary/50 px-4 py-3"
                      >
                        <p className="text-xs font-semibold leading-5 text-primary-strong">
                          Compatible booking review required
                        </p>
                        <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
                          {entry.reason} Your saved details are preserved.
                          This selection cannot be submitted from this page yet.
                        </p>
                      </div>

                      <div className="mt-4 space-y-2">
                        {entry.preserved.kind === "catering_package" && entry.preserved.configuration ? <Link href={canonicalPackageEditHref(entry.preserved)} className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover">Edit details</Link> : <button
                          type="button"
                          disabled
                          aria-describedby={`read-only-edit-note-${entry.preserved.identity}`}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-feasta-border-soft bg-feasta-canvas px-5 text-sm font-semibold text-feasta-text-secondary opacity-70 disabled:cursor-not-allowed"
                        >
                          Edit details
                        </button>}

                        <p
                          id={`read-only-edit-note-${entry.preserved.identity}`}
                          className="text-xs leading-5 text-feasta-text-secondary"
                        >
                          {entry.preserved.kind === "catering_package" && entry.preserved.configuration
                            ? "Review your saved details and current package options before saving."
                            : "Open this saved selection on a compatible device to edit its details."}
                        </p>
                      </div>


                      {entry.preserved.menu && (
                        <div className="mt-3">
                          <SavedReviewDetails value={entry.preserved.menu} />
                        </div>
                      )}
                    </article>
                  </div>
                </section>
                )
              ) : null
            )}
          </div>
        )}
        <div className="grid gap-5">
          {providerGroups.map((group) => {
            const groupPackageItems = group.items.filter(
              (entry): entry is CustomerPackageEventListItem =>
                entry.type !== "custom_menu",
            );
            const groupHasDuplicatePackages = groupPackageItems.length > 1;
            const singlePackage =
              groupPackageItems.length === 1 ? groupPackageItems[0] : null;
            let groupSubtotal = 0;
            let groupAllPricesKnown = true;
            for (const entry of group.items) {
              const basePrice = eventListItemPrice(entry);
              if (basePrice === null) {
                groupAllPricesKnown = false;
              } else {
                groupSubtotal += basePrice;
              }
              if (entry.type !== "custom_menu") {
                for (const service of entry.configuration
                  ?.selectedEventServices ?? []) {
                  if (service.price === null) {
                    groupAllPricesKnown = false;
                  } else {
                    groupSubtotal += service.price;
                  }
                }
              }
            }

            const providerReviewHref =
              singlePackage &&
              singlePackage.configuration &&
              !cloudStateBlocked &&
              Object.keys(quantitySavingKeys).length === 0
                ? `/customer/packages/${encodeURIComponent(singlePackage.packageId)}/book?${new URLSearchParams(
                    {
                      eventListProvider: singlePackage.providerId,
                      eventListIntent: "review",
                    },
                  )}`
                : null;

            const providerSetupHref =
              singlePackage && !singlePackage.configuration
                ? `/customer/packages/${encodeURIComponent(singlePackage.packageId)}/book`
                : null;
            const readiness = providerReadiness.get(group.providerId);
            const readinessBlocked =
              readiness?.status === "unavailable" ||
              readiness?.status === "out_of_coverage";

            const isGroupDeleting =
              clearingList ||
              group.items.every((entry) =>
                isItemDeleting(customerEventListItemKey(entry)),
              );
            if (isGroupDeleting) {
              return (
                <EventListReviewCardSkeleton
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
              <section
                key={group.providerId}
                className="overflow-hidden rounded-[24px] border border-feasta-border-soft bg-white shadow-[0_8px_28px_rgb(0_75_59/0.04)]"
              >
                <header className="flex items-center justify-between gap-3 border-b border-feasta-divider bg-feasta-canvas px-5 py-4 sm:px-6">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary-strong">
                      <Store aria-hidden="true" className="size-5" />
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-primary-strong">
                          Provider
                        </p>
                        {readiness && readiness.status !== "unknown" ? (
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              readinessBlocked
                                ? "bg-destructive/10 text-destructive"
                                : "bg-primary-tint text-primary-strong"
                            }`}
                          >
                            {readiness.label}
                          </span>
                        ) : null}
                      </div>

                      <h2 className="truncate text-base font-extrabold text-foreground">
                        {group.providerName}
                      </h2>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                      Subtotal
                    </p>
                    <p className="text-base font-extrabold text-primary-strong">
                      {groupAllPricesKnown
                        ? money.format(groupSubtotal)
                        : groupSubtotal > 0
                          ? `Est. ${money.format(groupSubtotal)}`
                          : "Price unavailable"}
                    </p>
                  </div>
                </header>

                <div className="grid gap-3 p-4 sm:p-5">
                  {group.items.map((item) =>
                    isItemDeleting(customerEventListItemKey(item)) ? (
                      <EventListReviewItemSkeleton
                        key={item.type === "custom_menu" ? item.key : item.packageId}
                        label={`Removing ${
                          item.type === "custom_menu"
                            ? item.menuItemName
                            : item.packageName
                        } from Event List`}
                      />
                    ) : item.type === "custom_menu" ? (
                      <article
                        key={item.key}
                        className="grid min-w-0 gap-3 rounded-[16px] border border-feasta-border-soft bg-white p-3 sm:grid-cols-[4rem_minmax(0,1fr)_auto]"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.imageUrl}
                          alt=""
                          className="size-16 rounded-xl object-cover"
                        />

                        <div className="min-w-0">
                          <p className="truncate text-sm font-extrabold text-foreground">
                            {item.menuItemName}
                          </p>

                          <p className="mt-1 text-xs font-semibold text-feasta-text-secondary">
                            {item.servingOptionName}
                          </p>

                          <p className="mt-1 text-xs text-feasta-text-secondary">
                            {menuServingGuestLabel(
                              item.servingMinimumGuests,
                              item.servingMaximumGuests,
                            )}
                          </p>

                          {item.servingDescription ? (
                            <p className="mt-1 text-xs leading-5 text-feasta-text-tertiary">
                              {item.servingDescription}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex min-w-0 flex-row items-center justify-between gap-3 sm:min-w-[8rem] sm:flex-col sm:items-end sm:justify-start">
                          <p className="min-w-0 break-words text-sm font-extrabold tabular-nums text-primary-strong sm:whitespace-nowrap">
                            {money.format(item.price)}
                          </p>

                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => void openCustomMenuEditor(item)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-feasta-border-soft bg-white px-3 text-xs font-bold text-foreground outline-none transition hover:border-primary/30 hover:bg-feasta-canvas focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                            >
                              <Pencil aria-hidden="true" className="size-3.5" />
                              Edit
                            </button>

                            <button
                              type="button"
                              aria-label={`Remove ${item.menuItemName} from Event List`}
                              onClick={() => removeItem(item)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-feasta-border-soft px-3 text-xs font-bold text-destructive outline-none transition hover:bg-destructive-subtle focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
                            >
                              <Trash2 aria-hidden="true" className="size-3.5" />
                              Remove
                            </button>
                          </div>
                        </div>
                      </article>
                    ) : (
                      <article
                        key={item.packageId}
                        className="grid min-w-0 gap-3 rounded-[16px] border border-feasta-border-soft bg-white p-3.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]"
                      >
                        <div className="grid size-[72px] place-items-center overflow-hidden rounded-xl bg-feasta-surface-muted">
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
                              className="size-6 text-feasta-text-tertiary"
                            />
                          )}
                        </div>

                        <div className="min-w-0">
                          <Link
                            href={item.packageHref}
                            className="rounded-md text-sm font-extrabold text-foreground outline-none hover:text-primary-strong focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            {item.packageName}
                          </Link>

                          <ConfigurationSummary item={item} />

                          {item.configuration &&
                          canAdjustDropOffOrderQuantity(item.configuration) ? (
                            <div className="mt-2.5 max-w-sm rounded-xl border border-feasta-border-soft/80 bg-feasta-canvas/60 px-3 py-2">
                              <DropOffQuantityStepper
                                quantity={effectiveDropOffOrderQuantity(
                                  item.configuration,
                                )}
                                maxQuantity={dropOffOrderLimitForConfiguration(
                                  item.configuration,
                                )}
                                packageName={item.packageName}
                                disabled={cloudStateBlocked}
                                saving={Boolean(
                                  quantitySavingKeys[
                                    CUSTOMER_EVENT_LIST_CLOUD_ENABLED
                                      ? fromWebItem(item).identity
                                      : item.packageId
                                  ],
                                )}
                                onChange={(nextQty) => {
                                  setDropOffQuantity(
                                    CUSTOMER_EVENT_LIST_CLOUD_ENABLED
                                      ? fromWebItem(item).identity
                                      : item.packageId,
                                    nextQty,
                                  );
                                }}
                              />
                            </div>
                          ) : null}
                        </div>

                        <div className="flex flex-row items-center justify-between gap-2 sm:flex-col sm:items-end sm:justify-start">
                          <div className="flex flex-wrap justify-end gap-2">
                            {item.configuration ? (
                              <Link
                                href={eventListPackageEditHref(item)}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-feasta-border-soft bg-white px-3.5 text-xs font-semibold text-foreground outline-none transition hover:border-primary/30 hover:bg-feasta-canvas focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                              >
                                <Pencil
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                Edit details
                              </Link>
                            ) : null}

                            <button
                              type="button"
                              aria-label={`Remove ${item.packageName} from Event List`}
                              onClick={() => removeItem(item)}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-feasta-border-soft px-3 text-xs font-semibold text-destructive outline-none transition hover:bg-destructive-subtle focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2"
                            >
                              <Trash2 aria-hidden="true" className="size-3.5" />
                              Remove
                            </button>
                          </div>
                        </div>
                      </article>
                    ),
                  )}
                </div>

                {groupPackageItems.length > 0 ? (
                  <footer className="flex flex-col gap-3 border-t border-feasta-divider bg-feasta-canvas/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    {groupHasDuplicatePackages ? (
                      <p
                        role="alert"
                        className="text-sm font-semibold text-foreground"
                      >
                        Only one package per provider can be included in a
                        booking request. Remove one package from{" "}
                        {group.providerName} to continue.
                      </p>
                    ) : (
                      <>
                        <p className="text-xs leading-5 text-feasta-text-secondary">
                          {singlePackage?.configuration
                            ? "Requested and paid separately after provider accepts."
                            : "Set your event date, guests, and venue before requesting this provider."}
                        </p>

                        {cloudStateBlocked ? (
                          <button
                            type="button"
                            disabled
                            className="inline-flex min-h-11 shrink-0 cursor-not-allowed items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-white opacity-50"
                          >
                            Waiting for verification…
                          </button>
                        ) : providerReviewHref ? (
                          <Link
                            href={providerReviewHref}
                            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold !text-white shadow-[0_6px_16px_rgb(9_59_38/0.14)] outline-none transition-[transform,background-color,box-shadow] hover:-translate-y-0.5 hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transform-none"
                            style={{color: "#ffffff"}}
                          >
                            Review &amp; Request Booking
                            <ArrowRight
                              aria-hidden="true"
                              className="size-4"
                            />
                          </Link>
                        ) : providerSetupHref ? (
                          <Link
                            href={providerSetupHref}
                            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border border-primary/30 bg-primary-tint/70 px-5 text-sm font-semibold text-primary-strong outline-none transition-colors hover:bg-primary-tint focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                          >
                            Set Event Details
                            <ArrowRight
                              aria-hidden="true"
                              className="size-4"
                            />
                          </Link>
                        ) : null}
                      </>
                    )}
                  </footer>
                ) : null}
              </section>
            );
          })}
        </div>

        {customMenuEligible && <BookingPaymentAgreementReview agreements={loadedAgreementSelection === agreementSelection ? bookingAgreements : []} acknowledged={agreementKeys}
          error={agreementError} onReload={() => setAgreementNonce(value => value + 1)}
          onChange={(id, key) => setAgreementKeys(current => { const next = {...current}; if (key) next[id] = key; else delete next[id]; return next; })} />}
        {customMenuEligible ? (
          <RefundPolicySection
            status={
              refundPolicyStatus
            }
            result={
              refundPolicyResult
            }
            error={
              refundPolicyError
            }
            notice={
              refundPolicyNotice
            }
            eventDate={schedule?.eventDate}
            eventTime={schedule?.eventTime}
            acknowledgedPolicyKeys={
              acknowledgedPolicyKeys
            }
            onAcknowledgementChange={
              updateAcknowledgement
            }
            onRetry={() =>
              setRefundRetryNonce(
                (current) =>
                  current + 1,
              )
            }
          />
        ) : null}

        <section className="rounded-[24px] border border-feasta-border-soft bg-white p-5 shadow-[0_8px_28px_rgb(0_75_59/0.04)] sm:p-6">
          {(() => {
            const estimatedServiceFee =
              allPricesKnown && estimatedTotal > 0
                ? customerFeastaCommissionEstimatePesos(
                    estimatedTotal,
                    platformCommissionRateBps,
                  )
                : null;
            const estimatedTotalWithFee =
              estimatedServiceFee !== null
                ? Math.round((estimatedTotal + estimatedServiceFee) * 100) / 100
                : estimatedTotal;
            return (
              <div className="grid gap-3">
                {estimatedServiceFee !== null ? (
                  <dl className="grid gap-1.5 border-b border-feasta-border-soft pb-3 text-sm">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-feasta-text-secondary">
                        Service subtotal
                      </dt>
                      <dd className="font-semibold text-foreground">
                        {money.format(estimatedTotal)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="text-feasta-text-secondary">
                        Estimated FEASTA service fee (
                        {formatPlatformCommissionRatePercent(
                          platformCommissionRateBps,
                        )}
                        )
                      </dt>
                      <dd className="font-semibold text-foreground">
                        +{money.format(estimatedServiceFee)}
                      </dd>
                    </div>
                  </dl>
                ) : null}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                      Estimated event total
                    </p>

                    <p className="mt-2 text-xs leading-5 text-feasta-text-secondary">
                      {hasCustomMenuItems
                        ? "Displayed prices are reviewed again before the final booking request is created."
                        : "Planning estimate only. Each provider is requested and paid separately after they accept."}
                    </p>
                  </div>

                  <p className="shrink-0 text-2xl font-extrabold text-foreground">
                    {allPricesKnown
                      ? money.format(
                          estimatedTotalWithFee,
                        )
                      : estimatedTotal > 0 ? `Partial estimate: ${money.format(estimatedTotal)}` : "Estimate unavailable"}
                  </p>
                </div>
              </div>
            );
          })()}

          {mixedBookingTypes ? (
            <p
              role="alert"
              className="mt-5 rounded-[16px] border border-primary/15 bg-secondary p-4 text-sm font-semibold leading-6 text-foreground"
            >
              Package and custom-menu selections cannot be submitted together yet. Remove one booking type or submit them separately.
            </p>
          ) : null}

          {multipleMenuProviders ? (
            <p
              role="alert"
              className="mt-5 rounded-[16px] border border-primary/15 bg-secondary p-4 text-sm font-semibold leading-6 text-foreground"
            >
              Custom-menu selections from different providers must be submitted separately.
            </p>
          ) : null}

          {submissionError ? (
            <p
              role="alert"
              className="mt-5 rounded-[16px] border border-destructive/20 bg-destructive-subtle p-4 text-sm font-semibold leading-6 text-destructive"
            >
              {submissionError}
            </p>
          ) : null}

          {(cloudStateBlocked || (CUSTOMER_EVENT_LIST_CLOUD_ENABLED && readOnlyCloud.length > 0)) && (
            <p role="alert" className="mt-5 rounded-[16px] border border-primary/15 bg-secondary p-4 text-sm font-semibold leading-6 text-foreground">
              {cloudStateBlocked
                ? "Wait for your saved list to be verified before submitting."
                : "One or more saved selections require a compatible editor before booking."}
            </p>
          )}
          {customMenuEligible ? (
            <>
              {!eventDetailsComplete ? (
                <button
                  type="button"
                  onClick={
                    openEventEditor
                  }
                  className="mt-6 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white shadow-[0_8px_20px_rgb(9_59_38/0.14)] outline-none transition hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  Complete Event Details

                  <Pencil
                    aria-hidden="true"
                    className="size-4"
                  />
                </button>
              ) : (
                <>
                  {refundPolicyStatus ===
                  "loading" ? (
                    <p className="mt-5 text-center text-sm font-semibold text-feasta-text-secondary">
                      Loading the current Provider refund policy…
                    </p>
                  ) : null}

                  {refundPolicyStatus ===
                    "ready" &&
                  !everyPolicyAcknowledged ? (
                    <p className="mt-5 text-center text-sm font-semibold text-feasta-text-secondary">
                      Review and acknowledge the refund policy before submitting.
                    </p>
                  ) : null}

                  <button
                    type="button"
                    disabled={
                      isSubmitting ||
                      refundPolicyStatus !==
                        "ready" ||
                      !everyPolicyAcknowledged
                      || !agreementsReady
                    }
                    onClick={() =>
                      void submitCustomMenuBooking()
                    }
                    className="mt-6 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white shadow-[0_8px_20px_rgb(9_59_38/0.14)] outline-none transition-[transform,background-color,box-shadow,opacity] enabled:hover:-translate-y-0.5 enabled:hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transform-none"
                  >
                    {isSubmitting
                      ? "Submitting booking..."
                      : refundPolicyStatus ===
                          "loading"
                        ? "Loading refund policy..."
                        : "Submit Booking"}

                    {!isSubmitting ? (
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4"
                      />
                    ) : null}
                  </button>
                </>
              )}
            </>
          ) : !hasCustomMenuItems ? (
            <div className="mt-5 flex flex-col gap-3 border-t border-feasta-divider pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-5 text-feasta-text-secondary">
                Select a provider above to review availability and send your booking request.
              </p>

              <Link
                href="/customer/providers"
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-full border border-dashed border-primary/35 bg-feasta-canvas px-4 text-xs font-semibold text-primary-strong outline-none transition-colors hover:border-primary/55 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Plus aria-hidden="true" className="size-4" />
                Browse More Providers
              </Link>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <button
                type="button"
                disabled
                aria-describedby="event-list-booking-unavailable"
                className="flex min-h-[52px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-white opacity-50"
              >
                Review and submit booking request
                <ArrowRight
                  aria-hidden="true"
                  className="size-4"
                />
              </button>

              <p
                id="event-list-booking-unavailable"
                role="status"
                className="text-center text-sm font-medium leading-6 text-feasta-text-secondary"
              >
                Booking review is unavailable until your saved selections
                meet the current booking requirements.
              </p>
            </div>
          )}
        </section>
      </main>

      <CustomMenuEditDialog
        open={
          menuEditOpen
        }
        sourceItem={
          menuEditSourceItem
        }
        menuItem={
          menuEditRecord
        }
        selectedId={
          menuEditSelectedId
        }
        loading={
          menuEditLoading
        }
        error={
          menuEditError
        }
        onOpenChange={
          setMenuEditOpen
        }
        onSelectedIdChange={
          setMenuEditSelectedId
        }
        onSave={
          saveCustomMenuEdit
        }
      />
      <EventDetailsDialog
        open={
          eventDialogOpen
        }
        draft={
          eventDraft
        }
        errors={
          eventErrors
        }
        onOpenChange={
          setEventDialogOpen
        }
        onChange={(
          field,
          value,
        ) => {
          setEventDraft(
            (current) => ({
              ...current,
              [field]:
                value,
            }),
          );

          setEventErrors(
            (current) => ({
              ...current,
              [field]:
                undefined,
            }),
          );
        }}
        onSave={
          saveEventDetails
        }
      />
    </>
  );
}

function EventDetail({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-[16px] border border-feasta-border-soft bg-feasta-canvas p-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary-strong">
        {icon}
      </span>

      <div className="min-w-0">
        <dt className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
          {label}
        </dt>

        <dd className="mt-1 break-words text-sm font-bold text-foreground">
          {value}
        </dd>
      </div>
    </div>
  );
}

function CustomMenuEditDialog({
  open,
  sourceItem,
  menuItem,
  selectedId,
  loading,
  error,
  onOpenChange,
  onSelectedIdChange,
  onSave,
}: {
  open: boolean;

  sourceItem:
    CustomerCustomMenuEventListItem | null;

  menuItem:
    ProviderMenuImage | null;

  selectedId:
    string | null;

  loading: boolean;

  error:
    string | null;

  onOpenChange: (
    open: boolean,
  ) => void;

  onSelectedIdChange: (
    id: string,
  ) => void;

  onSave: () => void;
}) {
  const options =
    menuItem?.servingOptions ??
    [];

  const selected =
    options.find(
      (option) =>
        option.id ===
        selectedId,
    ) ?? null;

  return (
    <Dialog
      open={
        open
      }
      onOpenChange={
        onOpenChange
      }
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Edit menu item
          </DialogTitle>

          <DialogDescription>
            Change the serving size without leaving your Review List.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p
            role="status"
            className="py-8 text-center text-sm font-semibold text-feasta-text-secondary"
          >
            Loading current menu options…
          </p>
        ) : error ? (
          <p
            role="alert"
            className="rounded-[16px] border border-destructive/20 bg-destructive-subtle p-4 text-sm font-semibold leading-6 text-destructive"
          >
            {error}
          </p>
        ) : menuItem ? (
          <div className="grid gap-5">
            <div className="flex gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={
                  menuItem.url
                }
                alt=""
                className="size-24 shrink-0 rounded-2xl object-cover"
              />

              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-foreground">
                  {menuItem.title ||
                    sourceItem?.menuItemName ||
                    "Menu item"}
                </h3>

                {menuItem.category ? (
                  <p className="mt-1 text-sm font-semibold text-primary-strong">
                    {menuItem.category}
                  </p>
                ) : null}

                {menuItem.description ? (
                  <p className="mt-2 text-sm leading-6 text-feasta-text-secondary">
                    {menuItem.description}
                  </p>
                ) : null}
              </div>
            </div>

            <fieldset className="grid gap-3">
              <legend className="font-extrabold text-foreground">
                Choose serving size
              </legend>

              {options.map(
                (option) => (
                  <label
                    key={
                      option.id
                    }
                    className={`flex cursor-pointer items-start gap-3 rounded-[16px] border p-4 transition focus-within:ring-2 focus-within:ring-primary ${
                      selectedId ===
                      option.id
                        ? "border-primary bg-secondary"
                        : "border-feasta-border-soft bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="review-menu-serving-size"
                      value={
                        option.id
                      }
                      checked={
                        selectedId ===
                        option.id
                      }
                      onChange={() =>
                        onSelectedIdChange(
                          option.id,
                        )
                      }
                      className="mt-1 accent-primary"
                    />

                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-foreground">
                        {option.name}
                      </span>

                      {option.description ? (
                        <span className="mt-1 block text-sm text-feasta-text-secondary">
                          {option.description}
                        </span>
                      ) : null}

                      <span className="mt-1 block text-sm text-feasta-text-secondary">
                        {menuServingGuestLabel(
                          option.minimumGuests,
                          option.maximumGuests,
                        )}
                      </span>

                      <span className="mt-2 block font-extrabold text-primary-strong">
                        {money.format(
                          option.price,
                        )}
                      </span>
                    </span>
                  </label>
                ),
              )}
            </fieldset>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() =>
                  onOpenChange(
                    false,
                  )
                }
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-feasta-border-soft bg-white px-5 text-sm font-bold text-foreground transition hover:bg-feasta-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={
                  selected ===
                  null
                }
                onClick={
                  onSave
                }
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-bold text-white transition hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Update selection
              </button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EventDetailsDialog({
  open,
  draft,
  errors,
  onOpenChange,
  onChange,
  onSave,
}: {
  open: boolean;
  draft: EventDetailsDraft;
  errors: EventDetailsErrors;

  onOpenChange: (
    open: boolean,
  ) => void;

  onChange: (
    field:
      keyof EventDetailsDraft,
    value: string,
  ) => void;

  onSave: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={
        onOpenChange
      }
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            Order details
          </DialogTitle>

          <DialogDescription>
            Complete the details FEASTA needs for this a la carte order.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <FormField
            label="Event type"
            error={
              errors.eventType
            }
          >
            <select
              value={
                draft.eventType
              }
              onChange={(
                event,
              ) =>
                onChange(
                  "eventType",
                  event.currentTarget
                    .value,
                )
              }
              className="flex min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <option value="">
                Select event type
              </option>

              {CUSTOMER_PLANNING_EVENT_TYPES.map(
                (type) => (
                  <option
                    key={type}
                    value={type}
                  >
                    {
                      EVENT_TYPE_LABELS[
                        type
                      ]
                    }
                  </option>
                ),
              )}
            </select>
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Order / event date"
              error={
                errors.eventDate
              }
            >
              <PhilippineDateInput
                value={
                  draft.eventDate
                }
                onChange={(
                  event,
                ) =>
                  onChange(
                    "eventDate",
                    event.currentTarget
                      .value,
                  )
                }
              />
            </FormField>

            <FormField
              label="Requested time"
              error={
                errors.eventTime
              }
            >
              <Input
                type="time"
                value={
                  draft.eventTime
                }
                onChange={(
                  event,
                ) =>
                  onChange(
                    "eventTime",
                    event.currentTarget
                      .value,
                  )
                }
              />
            </FormField>
          </div>

          <FormField
            label="Location"
            error={
              errors.eventLocation
            }
            hint="City or municipality in Leyte where the event takes place."
          >
            <EventServiceAreaInput
              placeholder="e.g. Ormoc City"
              value={
                draft.eventLocation
              }
              ariaInvalid={Boolean(errors.eventLocation)}
              onChange={(value) =>
                onChange("eventLocation", value)
              }
            />
          </FormField>

          <FormField
            label="Complete address"
            error={
              errors.eventAddress
            }
            hint={`${draft.eventAddress.length}/500 characters`}
          >
            <Textarea
              rows={4}
              maxLength={500}
              placeholder="Street, barangay, landmark, venue, or delivery details..."
              value={
                draft.eventAddress
              }
              onChange={(
                event,
              ) =>
                onChange(
                  "eventAddress",
                  event.currentTarget
                    .value,
                )
              }
            />
          </FormField>

          <FormField
            label="Special requests"
            optional
            error={
              errors.specialRequest
            }
            hint={`${draft.specialRequest.length}/1000 characters`}
          >
            <Textarea
              rows={4}
              maxLength={1000}
              placeholder="Food notes, preparation requests, timing concerns, or other details..."
              value={
                draft.specialRequest
              }
              onChange={(
                event,
              ) =>
                onChange(
                  "specialRequest",
                  event.currentTarget
                    .value,
                )
              }
            />
          </FormField>
        </div>

        <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() =>
              onOpenChange(
                false,
              )
            }
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-feasta-border-soft bg-white px-5 text-sm font-bold text-foreground outline-none transition hover:bg-feasta-canvas focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={
              onSave
            }
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-bold text-white outline-none transition hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            Save details
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FormField({
  label,
  hint,
  error,
  optional = false,
  children,
}: {
  label: string;
  hint?: string | null;
  error?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1.5 text-sm font-semibold text-foreground">
      <span>
        {label}

        {!optional ? (
          <span className="text-primary-strong">
            {" "}*
          </span>
        ) : (
          <span className="ml-1 text-xs font-medium text-feasta-text-tertiary">
            optional
          </span>
        )}
      </span>

      {children}

      {error ? (
        <span className="text-xs font-semibold text-destructive">
          {error}
        </span>
      ) : hint ? (
        <span className="text-xs font-medium leading-5 text-feasta-text-tertiary">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

function RefundPolicySection({
  status,
  result,
  error,
  notice,
  eventDate,
  eventTime,
  acknowledgedPolicyKeys,
  onAcknowledgementChange,
  onRetry,
}: {
  status: RefundPolicyStatus;
  result:
    CustomerRefundPolicyDisclosureResult | null;
  error:
    RefundPolicyDisclosureError | null;
  notice: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  acknowledgedPolicyKeys:
    Readonly<
      Record<string, string>
    >;
  onAcknowledgementChange: (
    policy:
      CustomerRefundPolicyDisclosure,
    checked: boolean,
  ) => void;
  onRetry: () => void;
}) {
  return (
    <section className="rounded-[24px] border border-feasta-border-soft bg-white p-5 shadow-[0_8px_28px_rgb(0_75_59/0.04)] sm:p-6">
      <p className="text-xs font-extrabold uppercase tracking-[0.1em] text-primary-strong">
        Refund policy
      </p>

      <h2 className="mt-2 text-xl font-extrabold text-foreground">
        Review before submitting
      </h2>

      {notice ? (
        <p className="mt-4 rounded-[16px] border border-primary/15 bg-secondary p-4 text-sm font-semibold leading-6 text-foreground">
          {notice}
        </p>
      ) : null}

      {status ===
        "idle" ||
      status ===
        "loading" ? (
        <p
          role="status"
          className="mt-4 text-sm font-semibold text-feasta-text-secondary"
        >
          Loading current Provider refund policy…
        </p>
      ) : null}

      {status ===
      "error" ? (
        <div
          role="alert"
          className="mt-4 rounded-[16px] border border-destructive/20 bg-destructive-subtle p-4"
        >
          <p className="font-bold text-destructive">
            {error?.title ??
              "Refund policy unavailable"}
          </p>

          <p className="mt-1 text-sm leading-6 text-feasta-text-secondary">
            {error?.message ??
              "The current Provider refund policy could not be loaded."}
          </p>

          {error?.retryable !==
          false ? (
            <button
              type="button"
              onClick={
                onRetry
              }
              className="mt-3 inline-flex min-h-10 items-center justify-center rounded-full border border-feasta-border-soft bg-white px-4 text-sm font-bold text-primary-strong outline-none transition hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Try again
            </button>
          ) : null}
        </div>
      ) : null}

      {status ===
        "ready" &&
      result ? (
        <div className="mt-4 grid gap-4">
          {result.policies.map(
            (policy) => {
              const checked =
                acknowledgedPolicyKeys[
                  policy.providerId
                ] ===
                policy.effectivePolicyKey;

              return (
                <article
                  key={
                    policy.providerId
                  }
                  className="rounded-[18px] border border-feasta-border-soft bg-feasta-canvas p-4 sm:p-5"
                >
                  <h3 className="font-extrabold text-foreground">
                    {policy.providerName}
                  </h3>

                  {policy.cancellationCutoff ? (
                    <PreBookingCancellationCutoffNotice
                      cutoff={policy.cancellationCutoff}
                      eventDate={eventDate}
                      eventTime={eventTime}
                    />
                  ) : null}

                  {policy.terms ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-feasta-text-secondary">
                      {policy.terms}
                    </p>
                  ) : null}

                  <div className="mt-3 grid gap-2">
                    <div className="flex items-center justify-between gap-4 rounded-xl border border-primary/20 bg-white px-3 py-2 text-sm">
                      <span className="font-semibold text-feasta-text-secondary">
                        Before cancellation cutoff
                      </span>

                      <span className="font-extrabold text-foreground">
                        {formatRefundPercentage(
                          policy.rules.find(
                            (rule) =>
                              rule.stage ===
                              "preparation_not_started",
                          )?.refundBasisPoints ?? 0,
                        )}{" "}
                        refund
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-xl border border-feasta-border-soft bg-white px-3 py-2 text-sm">
                      <span className="font-semibold text-feasta-text-secondary">
                        After cancellation cutoff
                      </span>

                      <span className="font-extrabold text-foreground">
                        0% refund · Cancellation closed
                      </span>
                    </div>
                  </div>

                  <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-[14px] border border-primary/15 bg-secondary p-4">
                    <input
                      type="checkbox"
                      checked={
                        checked
                      }
                      onChange={(
                        event,
                      ) =>
                        onAcknowledgementChange(
                          policy,
                          event.currentTarget
                            .checked,
                        )
                      }
                      className="mt-0.5 size-4 accent-primary"
                    />

                    <span className="text-sm font-semibold leading-6 text-foreground">
                      I reviewed and agree to {policy.providerName}&apos;s current refund policy.
                    </span>
                  </label>
                </article>
              );
            },
          )}
        </div>
      ) : null}
    </section>
  );
}

function emptyEventDraft():
  EventDetailsDraft {
  return {
    eventType: "",
    eventDate: "",
    eventTime: "",
    eventLocation: "",
    eventAddress: "",
    specialRequest: "",
  };
}

function eventDraftFromSchedule(
  schedule:
    CustomerEventListSchedule | null,
): EventDetailsDraft {
  if (!schedule) {
    return emptyEventDraft();
  }

  return {
    eventType:
      schedule.eventType ??
      "",

    eventDate:
      schedule.eventDate,

    eventTime:
      schedule.eventTime,

    eventLocation:
      schedule.eventLocation ??
      "",

    eventAddress:
      schedule.eventAddress ??
      "",

    specialRequest:
      schedule.specialRequest ??
      "",
  };
}

function validateEventDraft(
  draft:
    EventDetailsDraft,
): {
  errors:
    EventDetailsErrors;

  schedule:
    CustomerEventListSchedule | null;
} {
  const errors:
    EventDetailsErrors =
    {};

  const eventType =
    draft.eventType;

  const eventDate =
    draft.eventDate.trim();

  const eventTime =
    draft.eventTime.trim();

  const eventLocation =
    draft.eventLocation.trim();

  const eventAddress =
    draft.eventAddress.trim();

  const specialRequest =
    draft.specialRequest.trim();

  if (
    !eventType ||
    !CUSTOMER_PLANNING_EVENT_TYPES.includes(
      eventType,
    )
  ) {
    errors.eventType =
      "Choose an event type.";
  }

  if (
    !/^\d{4}-\d{2}-\d{2}$/u.test(
      eventDate,
    ) ||
    eventDate <
      manilaDateValue()
  ) {
    errors.eventDate =
      "Choose a valid date.";
  }

  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/u.test(
      eventTime,
    )
  ) {
    errors.eventTime =
      "Choose a valid requested time.";
  }

  if (
    !eventLocation ||
    eventLocation.length > 180
  ) {
    errors.eventLocation =
      "Enter the location.";
  }

  if (
    !eventAddress ||
    eventAddress.length > 500
  ) {
    errors.eventAddress =
      "Enter the complete address.";
  }

  if (
    specialRequest.length >
    1_000
  ) {
    errors.specialRequest =
      "Special requests must be 1,000 characters or fewer.";
  }

  if (
    Object.keys(
      errors,
    ).length > 0
  ) {
    return {
      errors,
      schedule: null,
    };
  }

  return {
    errors,

    schedule: {
      eventType:
        eventType as CustomerPlanningEventType,

      eventDate,
      eventTime,
      eventLocation,
      eventAddress,

      ...(specialRequest
        ? {specialRequest}
        : {}),
    },
  };
}

function isCompleteEventSchedule(
  schedule:
    CustomerEventListSchedule | null,
): schedule is CompleteEventSchedule {
  return Boolean(
    schedule &&
      schedule.eventType &&
      /^([01]\d|2[0-3]):[0-5]\d$/u.test(
        schedule.eventTime,
      ) &&
      schedule.eventLocation &&
      schedule.eventAddress,
  );
}

function validateCompleteScheduleForSubmission(
  schedule:
    CompleteEventSchedule,
): string | null {
  if (
    schedule.eventDate <
    manilaDateValue()
  ) {
    return "The selected date is no longer valid. Update your order details.";
  }

  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/u.test(
      schedule.eventTime,
    )
  ) {
    return "Choose a valid requested time.";
  }

  return null;
}

function getSubmissionClientRequestId(
  draftKey: string,
  identity: {current: {draftKey: string; clientRequestId: string} | null},
): string {
  const existing =
    identity.current;

  if (
    existing &&
    existing.draftKey ===
      draftKey
  ) {
    return existing.clientRequestId;
  }

  const randomId =
    globalThis.crypto
      ?.randomUUID?.();

  if (!randomId) {
    throw new Error(
      "Secure booking initialization is unavailable. Refresh the page and try again.",
    );
  }

  const clientRequestId =
    `booking-${randomId}`;

  identity.current =
    {
      draftKey,
      clientRequestId,
    };

  return clientRequestId;
}

function formatRefundPercentage(
  basisPoints: number,
): string {
  return `${(
    basisPoints / 100
  ).toLocaleString(
    "en-PH",
    {
      maximumFractionDigits: 2,
    },
  )}%`;
}

import {getCustomerBookingPaymentAgreements, type BookingAgreementDisclosure} from "@/lib/customer/bookings/customer-booking-agreement";
import {
  customerFeastaCommissionEstimatePesos,
  formatPlatformCommissionRatePercent,
} from "@/lib/customer/bookings/customer-feasta-commission-estimate";
import {BookingPaymentAgreementReview} from "@/components/customer/bookings/booking-payment-agreement-review";

// Reset editable and pending UI state when the authenticated session changes.
export function CustomerEventListReview({
  platformCommissionRateBps,
}: {
  platformCommissionRateBps?: number;
} = {}) {
  const session = useCustomerEventListSession();
  return (
    <CustomerEventListReviewSession
      key={session.generation}
      platformCommissionRateBps={platformCommissionRateBps}
    />
  );
}

function SavedReviewDetails({value}: {value: unknown}) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return <ul className="ml-4 list-disc space-y-1">{value.map((item, index) => <li key={index}><SavedReviewDetails value={item} /></li>)}</ul>;
  if (typeof value === "object") return <dl className="mt-2 space-y-2 break-words">{Object.entries(value).map(([key, item]) => (
    <div key={key}><dt className="font-semibold">{key.replace(/([A-Z])/g, " $1").replace(/^./, letter => letter.toUpperCase())}</dt><dd className="text-feasta-text-secondary"><SavedReviewDetails value={item} /></dd></div>
  ))}</dl>;
  return <span>{typeof value === "boolean" ? value ? "Yes" : "No" : String(value)}</span>;
}
