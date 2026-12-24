"use client";

import {
  computeOfferingDiscountCentavos,
  MAX_DISCOUNT_BOOKINGS_CAP,
  MAX_DISCOUNT_PERCENTAGE,
  MIN_DISCOUNT_PERCENTAGE,
  MIN_DISCOUNTED_SUBTOTAL_CENTAVOS,
  type ProviderDiscountType,
} from "@feasta/shared-types";
import {AlertCircle, Check, Info, Percent, Tag} from "lucide-react";
import {useId, useMemo, useState, type FormEvent} from "react";

import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {
  createProviderDiscount,
  updateProviderDiscount,
} from "@/lib/provider/discounts/provider-discount-client";
import type {
  ProviderDiscountableOffering,
  ProviderDiscountRecord,
} from "@/lib/provider/discounts/provider-discount-types";

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

/** Converts an ISO UTC string (or Date) to YYYY-MM-DDTHH:mm in Asia/Manila (UTC+8). */
export function toManilaDateTimeInputValue(dateOrIso: Date | string): string {
  const date = typeof dateOrIso === "string" ? new Date(dateOrIso) : dateOrIso;
  if (!Number.isFinite(date.getTime())) return "";
  const shifted = new Date(date.getTime() + MANILA_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return [
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`,
  ].join("T");
}

/** Parses YYYY-MM-DDTHH:mm entered in Asia/Manila (UTC+8) into an ISO UTC string. */
export function manilaDateTimeInputToIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(value.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm] = match.map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hh, mm) - MANILA_OFFSET_MS;
  if (!Number.isFinite(utcMs)) return null;
  return new Date(utcMs).toISOString();
}

export function offeringHasOtherActiveConflict(
  offering: ProviderDiscountableOffering,
  editingDiscountId: string | null,
  nowMs: number,
): {conflict: boolean; title: string | null} {
  const active = offering.activeDiscount;
  if (!active) return {conflict: false, title: null};
  if (editingDiscountId && active.discountId === editingDiscountId) {
    return {conflict: false, title: null};
  }
  const endsMs = Date.parse(active.endsAt);
  if (!Number.isFinite(endsMs) || endsMs < nowMs) {
    return {conflict: false, title: null};
  }
  if (active.maxBookings !== null && active.usedBookings >= active.maxBookings) {
    return {conflict: false, title: null};
  }
  return {conflict: true, title: active.title};
}

function safeCallableMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) {
    const cleaned = error.message
      .replace(/^FirebaseError:\s*/iu, "")
      .replace(/\s*\([^)]+\)\.?$/u, "")
      .trim();
    if (cleaned.length > 0 && cleaned.length <= 240) return cleaned;
  }
  return fallback;
}

export type ProviderDiscountFormMode = "create" | "edit" | "reactivate";

export function ProviderDiscountFormDialog({
  open,
  onOpenChange,
  editing,
  mode,
  reactivateReason,
  packages,
  addons,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ProviderDiscountRecord | null;
  mode?: ProviderDiscountFormMode;
  reactivateReason?: string | null;
  packages: readonly ProviderDiscountableOffering[];
  addons: readonly ProviderDiscountableOffering[];
  onSaved: (message: string) => void;
}) {
  const effectiveMode: ProviderDiscountFormMode =
    mode ?? (editing ? "edit" : "create");
  const isReactivating = effectiveMode === "reactivate" && Boolean(editing);

  const titleId = useId();
  const valueId = useId();
  const startsId = useId();
  const endsId = useId();
  const capId = useId();

  const [nowMs] = useState(() => Date.now());

  const [title, setTitle] = useState(() => editing?.title ?? "");
  const [discountType, setDiscountType] = useState<ProviderDiscountType>(
    () => editing?.discountType ?? "percentage",
  );
  const [percentageInput, setPercentageInput] = useState(() =>
    editing?.discountPercentage !== null && editing?.discountPercentage !== undefined
      ? String(editing.discountPercentage)
      : "10",
  );
  const [fixedPesoInput, setFixedPesoInput] = useState(() =>
    editing?.discountAmountInCentavos !== null &&
    editing?.discountAmountInCentavos !== undefined
      ? (editing.discountAmountInCentavos / 100).toFixed(
          editing.discountAmountInCentavos % 100 === 0 ? 0 : 2,
        )
      : "1000",
  );
  const [startsAtInput, setStartsAtInput] = useState(() =>
    editing ? toManilaDateTimeInputValue(editing.startsAt) : "",
  );
  const [endsAtInput, setEndsAtInput] = useState(() =>
    editing ? toManilaDateTimeInputValue(editing.endsAt) : "",
  );
  const [maxBookingsInput, setMaxBookingsInput] = useState(() =>
    editing?.maxBookings !== null && editing?.maxBookings !== undefined
      ? String(editing.maxBookings)
      : "",
  );
  const [selectedPackageIds, setSelectedPackageIds] = useState<string[]>(() => {
    if (!editing) return [];
    const eligibleIds = new Set(
      packages
        .filter(
          (pkg) => !offeringHasOtherActiveConflict(pkg, editing.id, nowMs).conflict,
        )
        .map((pkg) => pkg.id),
    );
    return editing.targetPackageIds.filter((id) => eligibleIds.has(id));
  });
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>(() => {
    if (!editing) return [];
    const eligibleIds = new Set(
      addons
        .filter(
          (addon) =>
            !offeringHasOtherActiveConflict(addon, editing.id, nowMs).conflict,
        )
        .map((addon) => addon.id),
    );
    return editing.targetAddonIds.filter((id) => eligibleIds.has(id));
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const editingId = editing?.id ?? null;

  const parsedPercentage = useMemo(() => {
    const n = Number(percentageInput.trim());
    return Number.isSafeInteger(n) &&
      n >= MIN_DISCOUNT_PERCENTAGE &&
      n <= MAX_DISCOUNT_PERCENTAGE
      ? n
      : null;
  }, [percentageInput]);

  const parsedFixedCentavos = useMemo(() => {
    const cleaned = fixedPesoInput.replace(/,/gu, "").trim();
    if (!cleaned || !/^\d+(?:\.\d{1,2})?$/u.test(cleaned)) return null;
    const cents = Math.round(Number(cleaned) * 100);
    return Number.isSafeInteger(cents) && cents >= 100 ? cents : null;
  }, [fixedPesoInput]);

  const parsedMaxBookings = useMemo(() => {
    const cleaned = maxBookingsInput.trim();
    if (!cleaned) return {valid: true, value: null as number | null};
    const n = Number(cleaned);
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > MAX_DISCOUNT_BOOKINGS_CAP
    ) {
      return {valid: false, value: null as number | null};
    }
    if (editing) {
      if (isReactivating && n <= editing.usedBookings) {
        return {valid: false, value: n};
      }
      if (n < editing.usedBookings) {
        return {valid: false, value: n};
      }
    }
    return {valid: true, value: n};
  }, [maxBookingsInput, editing, isReactivating]);

  const selectedOfferings = useMemo(() => {
    const pkgSet = new Set(selectedPackageIds);
    const addonSet = new Set(selectedAddonIds);
    return [
      ...packages.filter((p) => pkgSet.has(p.id)),
      ...addons.filter((a) => addonSet.has(a.id)),
    ];
  }, [packages, addons, selectedPackageIds, selectedAddonIds]);

  const fixedOverflowItems = useMemo(() => {
    if (discountType !== "fixed_amount" || parsedFixedCentavos === null) {
      return [];
    }
    return selectedOfferings.filter(
      (item) =>
        item.minSubtotalInCentavos - parsedFixedCentavos <
        MIN_DISCOUNTED_SUBTOTAL_CENTAVOS,
    );
  }, [discountType, parsedFixedCentavos, selectedOfferings]);

  const availablePackages = useMemo(
    () =>
      packages.filter(
        (pkg) => !offeringHasOtherActiveConflict(pkg, editingId, nowMs).conflict,
      ),
    [packages, editingId, nowMs],
  );
  const availableAddons = useMemo(
    () =>
      addons.filter(
        (addon) =>
          !offeringHasOtherActiveConflict(addon, editingId, nowMs).conflict,
      ),
    [addons, editingId, nowMs],
  );

  const validationError = useMemo(() => {
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > 80) {
      return "Enter a promo name between 3 and 80 characters.";
    }
    if (discountType === "percentage" && parsedPercentage === null) {
      return `Enter a whole percentage between ${MIN_DISCOUNT_PERCENTAGE}% and ${MAX_DISCOUNT_PERCENTAGE}%.`;
    }
    if (discountType === "fixed_amount" && parsedFixedCentavos === null) {
      return "Enter a valid fixed discount of at least ₱1.00.";
    }
    const startIso = manilaDateTimeInputToIso(startsAtInput);
    const endIso = manilaDateTimeInputToIso(endsAtInput);
    if (!startIso || !endIso) {
      return "Enter valid start and end dates (Manila time).";
    }
    if (Date.parse(endIso) <= Date.parse(startIso)) {
      return "End date and time must be later than the start date and time.";
    }
    if (Date.parse(endIso) <= nowMs) {
      return "End date and time must be in the future.";
    }
    if (!parsedMaxBookings.valid) {
      if (editing && parsedMaxBookings.value !== null) {
        if (isReactivating && parsedMaxBookings.value <= editing.usedBookings) {
          return `Maximum bookings must be greater than ${editing.usedBookings} already used, or left blank for unlimited, to activate this promo again.`;
        }
        if (parsedMaxBookings.value < editing.usedBookings) {
          return `Maximum bookings cannot be lower than ${editing.usedBookings} already used.`;
        }
      }
      return `Maximum bookings must be between 1 and ${MAX_DISCOUNT_BOOKINGS_CAP}, or left blank for unlimited.`;
    }
    if (selectedPackageIds.length + selectedAddonIds.length === 0) {
      return "Select at least one published package or event service.";
    }
    if (fixedOverflowItems.length > 0) {
      return `Fixed discount is too high for "${fixedOverflowItems[0].name}". Lower the fixed amount or switch to percentage off.`;
    }
    return null;
  }, [
    title,
    discountType,
    parsedPercentage,
    parsedFixedCentavos,
    startsAtInput,
    endsAtInput,
    parsedMaxBookings,
    editing,
    isReactivating,
    selectedPackageIds,
    selectedAddonIds,
    fixedOverflowItems,
    nowMs,
  ]);

  const togglePackage = (id: string) => {
    setSelectedPackageIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const totalAvailableCount =
    availablePackages.length + availableAddons.length;
  const allAvailableSelected =
    totalAvailableCount > 0 &&
    availablePackages.every((item) => selectedPackageIds.includes(item.id)) &&
    availableAddons.every((item) => selectedAddonIds.includes(item.id));
  const hasAnySelection =
    selectedPackageIds.length + selectedAddonIds.length > 0;

  const toggleSelectAllAvailable = () => {
    if (allAvailableSelected) {
      setSelectedPackageIds([]);
      setSelectedAddonIds([]);
    } else {
      setSelectedPackageIds(availablePackages.map((item) => item.id));
      setSelectedAddonIds(availableAddons.map((item) => item.id));
    }
  };

  const unselectAllOfferings = () => {
    setSelectedPackageIds([]);
    setSelectedAddonIds([]);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (validationError || submitting) return;

    const startsAt = manilaDateTimeInputToIso(startsAtInput);
    const endsAt = manilaDateTimeInputToIso(endsAtInput);
    if (!startsAt || !endsAt) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const payload = {
        title: title.trim(),
        discountType,
        discountPercentage:
          discountType === "percentage" ? parsedPercentage : null,
        discountAmountInCentavos:
          discountType === "fixed_amount" ? parsedFixedCentavos : null,
        startsAt,
        endsAt,
        maxBookings: parsedMaxBookings.value,
        targetPackageIds: selectedPackageIds,
        targetAddonIds: selectedAddonIds,
      };

      if (editing) {
        await updateProviderDiscount({
          discountId: editing.id,
          ...payload,
          ...(isReactivating ? {reactivate: true} : {}),
        });
        onSaved(
          isReactivating
            ? `Activated "${payload.title}" again.`
            : `Updated "${payload.title}".`,
        );
      } else {
        await createProviderDiscount(payload);
        onSaved(`Created "${payload.title}".`);
      }
      onOpenChange(false);
    } catch (error) {
      setSubmitError(
        safeCallableMessage(
          error,
          "Could not save this discount. Please check your entries and try again.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {isReactivating
              ? "Activate discount again"
              : editing
                ? "Edit discount promo"
                : "Create discount promo"}
          </DialogTitle>
          <DialogDescription>
            {isReactivating
              ? "Review the promo dates, booking limit, and offerings before making this discount active again. Existing bookings always keep the price they booked at."
              : "Discounts apply automatically during the promo dates based on when the customer submits their booking. Existing bookings always keep the price they booked at."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="grid gap-5 pt-2">
          {isReactivating && reactivateReason ? (
            <div
              role="note"
              className="flex items-start gap-2.5 rounded-xl border border-info/25 bg-info-subtle p-3 text-sm text-info"
            >
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{reactivateReason}</span>
            </div>
          ) : null}

          {submitError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/25 bg-destructive-subtle p-3 text-sm text-destructive"
            >
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          ) : null}

          <div className="grid gap-1.5">
            <label htmlFor={titleId} className="text-sm font-bold text-foreground">
              Promo name
            </label>
            <Input
              id={titleId}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Christmas Feast Promo or New Year Special"
              maxLength={80}
              required
            />
            <p className="text-xs text-muted-foreground">
              Shown to customers on discounted packages and services.
            </p>
          </div>

          <fieldset className="grid gap-2.5">
            <legend className="text-sm font-bold text-foreground">
              Discount type
            </legend>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label
                className={[
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                  discountType === "percentage"
                    ? "border-primary bg-primary-tint/50"
                    : "border-feasta-border-soft bg-white hover:border-primary/40",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="discountType"
                  value="percentage"
                  checked={discountType === "percentage"}
                  onChange={() => setDiscountType("percentage")}
                  className="mt-1 accent-primary"
                />
                <span className="grid gap-0.5">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                    <Percent aria-hidden="true" className="size-3.5 text-primary" />
                    Percentage off (%)
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Works across all guest counts and service tiers (1%–80%).
                  </span>
                </span>
              </label>

              <label
                className={[
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
                  discountType === "fixed_amount"
                    ? "border-primary bg-primary-tint/50"
                    : "border-feasta-border-soft bg-white hover:border-primary/40",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="discountType"
                  value="fixed_amount"
                  checked={discountType === "fixed_amount"}
                  onChange={() => setDiscountType("fixed_amount")}
                  className="mt-1 accent-primary"
                />
                <span className="grid gap-0.5">
                  <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
                    <Tag aria-hidden="true" className="size-3.5 text-primary" />
                    Fixed peso off (₱)
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Deducted once from the package or service total subtotal.
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label htmlFor={valueId} className="text-sm font-bold text-foreground">
                {discountType === "percentage"
                  ? "Discount percentage (%)"
                  : "Discount amount (PHP)"}
              </label>
              {discountType === "percentage" ? (
                <Input
                  id={valueId}
                  type="number"
                  min={MIN_DISCOUNT_PERCENTAGE}
                  max={MAX_DISCOUNT_PERCENTAGE}
                  step={1}
                  value={percentageInput}
                  onChange={(e) => setPercentageInput(e.target.value)}
                  required
                />
              ) : (
                <Input
                  id={valueId}
                  type="number"
                  min={1}
                  step="0.01"
                  value={fixedPesoInput}
                  onChange={(e) => setFixedPesoInput(e.target.value)}
                  required
                />
              )}
              <p className="text-xs text-muted-foreground">
                {discountType === "percentage"
                  ? "FEASTA service fee & deposit adjust automatically to the discounted price."
                  : "Applied once to the booking total (never multiplied per guest)."}
              </p>
            </div>

            <div className="grid gap-1.5">
              <label htmlFor={capId} className="text-sm font-bold text-foreground">
                Maximum bookings (optional)
              </label>
              <Input
                id={capId}
                type="number"
                min={
                  editing
                    ? Math.max(
                        1,
                        isReactivating
                          ? editing.usedBookings + 1
                          : editing.usedBookings,
                      )
                    : 1
                }
                max={MAX_DISCOUNT_BOOKINGS_CAP}
                step={1}
                value={maxBookingsInput}
                onChange={(e) => setMaxBookingsInput(e.target.value)}
                placeholder="Unlimited"
              />
              <p className="text-xs text-muted-foreground">
                Leave blank for unlimited bookings during the promo dates. Unpaid
                cancelled or rejected requests return their slot automatically.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label htmlFor={startsId} className="text-sm font-bold text-foreground">
                Starts (Manila time, UTC+8)
              </label>
              <Input
                id={startsId}
                type="datetime-local"
                value={startsAtInput}
                onChange={(e) => setStartsAtInput(e.target.value)}
                className={!startsAtInput ? "text-placeholder" : undefined}
                required
              />
              {!startsAtInput ? (
                <p className="text-xs text-muted-foreground">
                  Not set yet — select start date and time.
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <label htmlFor={endsId} className="text-sm font-bold text-foreground">
                Ends (Manila time, UTC+8)
              </label>
              <Input
                id={endsId}
                type="datetime-local"
                value={endsAtInput}
                onChange={(e) => setEndsAtInput(e.target.value)}
                className={!endsAtInput ? "text-placeholder" : undefined}
                required
              />
              {!endsAtInput ? (
                <p className="text-xs text-muted-foreground">
                  Not set yet — select end date and time.
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-feasta-border-soft bg-feasta-canvas/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-foreground">
                  Apply to published offerings
                </p>
                <p className="text-xs text-muted-foreground">
                  Each offering can belong to one active or scheduled promo at a time.
                </p>
              </div>
              {totalAvailableCount > 0 ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={toggleSelectAllAvailable}
                    className="text-xs font-bold text-primary-strong underline-offset-4 hover:underline"
                  >
                    {allAvailableSelected
                      ? "Unselect all"
                      : `Select all available (${totalAvailableCount})`}
                  </button>
                  {!allAvailableSelected && hasAnySelection ? (
                    <button
                      type="button"
                      onClick={unselectAllOfferings}
                      className="text-xs font-bold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      Unselect all
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {packages.length === 0 && addons.length === 0 ? (
              <p className="rounded-lg border border-dashed border-feasta-border-soft bg-white p-3 text-xs text-muted-foreground">
                Publish at least one catering package or fixed-price event service
                before creating a discount promo.
              </p>
            ) : (
              <div className="grid gap-4">
                {packages.length > 0 ? (
                  <div className="grid gap-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-feasta-text-secondary">
                      Catering packages ({packages.length})
                    </p>
                    <div className="grid gap-2">
                      {packages.map((pkg) => {
                        const conflict = offeringHasOtherActiveConflict(
                          pkg,
                          editingId,
                          nowMs,
                        );
                        const checked = selectedPackageIds.includes(pkg.id);
                        const preview =
                          checked &&
                          ((discountType === "percentage" &&
                            parsedPercentage !== null) ||
                            (discountType === "fixed_amount" &&
                              parsedFixedCentavos !== null))
                            ? computeOfferingDiscountCentavos({
                                originalSubtotalInCentavos:
                                  pkg.minSubtotalInCentavos,
                                discount: {
                                  discountType,
                                  discountPercentage: parsedPercentage,
                                  discountAmountInCentavos: parsedFixedCentavos,
                                },
                              })
                            : null;
                        const tooHigh =
                          checked &&
                          discountType === "fixed_amount" &&
                          parsedFixedCentavos !== null &&
                          pkg.minSubtotalInCentavos - parsedFixedCentavos <
                            MIN_DISCOUNTED_SUBTOTAL_CENTAVOS;

                        return (
                          <label
                            key={pkg.id}
                            className={[
                              "flex items-start gap-3 rounded-xl border bg-white p-3 text-sm transition-colors",
                              conflict.conflict
                                ? "cursor-not-allowed border-feasta-border-soft opacity-60"
                                : checked
                                  ? "cursor-pointer border-primary bg-primary-tint/25"
                                  : "cursor-pointer border-feasta-border-soft hover:border-primary/40",
                            ].join(" ")}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={conflict.conflict}
                              onChange={() => togglePackage(pkg.id)}
                              className="mt-1 accent-primary"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-foreground">
                                  {pkg.name}
                                </span>
                                {conflict.conflict ? (
                                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-feasta-text-secondary">
                                    In &ldquo;{conflict.title}&rdquo;
                                  </span>
                                ) : checked ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary-tint px-2 py-0.5 text-[11px] font-bold text-primary-strong">
                                    <Check aria-hidden="true" className="size-3" />
                                    Selected
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {pkg.pricingLabel}
                              </p>
                              {tooHigh ? (
                                <p className="mt-1 text-xs font-semibold text-destructive">
                                  Fixed discount exceeds minimum subtotal (
                                  {formatPhp(pkg.minSubtotalInCentavos)}).
                                </p>
                              ) : preview && preview.discountAmountInCentavos > 0 ? (
                                <p className="mt-1 text-xs font-semibold text-primary-strong">
                                  Min subtotal after promo:{" "}
                                  {formatPhp(preview.discountedSubtotalInCentavos)}{" "}
                                  (saves {formatPhp(preview.discountAmountInCentavos)})
                                </p>
                              ) : null}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {addons.length > 0 ? (
                  <div className="grid gap-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-feasta-text-secondary">
                      Event services &amp; media packages ({addons.length})
                    </p>
                    <div className="grid gap-2">
                      {addons.map((addon) => {
                        const conflict = offeringHasOtherActiveConflict(
                          addon,
                          editingId,
                          nowMs,
                        );
                        const checked = selectedAddonIds.includes(addon.id);
                        const preview =
                          checked &&
                          ((discountType === "percentage" &&
                            parsedPercentage !== null) ||
                            (discountType === "fixed_amount" &&
                              parsedFixedCentavos !== null))
                            ? computeOfferingDiscountCentavos({
                                originalSubtotalInCentavos:
                                  addon.minSubtotalInCentavos,
                                discount: {
                                  discountType,
                                  discountPercentage: parsedPercentage,
                                  discountAmountInCentavos: parsedFixedCentavos,
                                },
                              })
                            : null;
                        const tooHigh =
                          checked &&
                          discountType === "fixed_amount" &&
                          parsedFixedCentavos !== null &&
                          addon.minSubtotalInCentavos - parsedFixedCentavos <
                            MIN_DISCOUNTED_SUBTOTAL_CENTAVOS;

                        return (
                          <label
                            key={addon.id}
                            className={[
                              "flex items-start gap-3 rounded-xl border bg-white p-3 text-sm transition-colors",
                              conflict.conflict
                                ? "cursor-not-allowed border-feasta-border-soft opacity-60"
                                : checked
                                  ? "cursor-pointer border-primary bg-primary-tint/25"
                                  : "cursor-pointer border-feasta-border-soft hover:border-primary/40",
                            ].join(" ")}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={conflict.conflict}
                              onChange={() => toggleAddon(addon.id)}
                              className="mt-1 accent-primary"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-foreground">
                                  {addon.name}
                                </span>
                                {conflict.conflict ? (
                                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-feasta-text-secondary">
                                    In &ldquo;{conflict.title}&rdquo;
                                  </span>
                                ) : checked ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary-tint px-2 py-0.5 text-[11px] font-bold text-primary-strong">
                                    <Check aria-hidden="true" className="size-3" />
                                    Selected
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {addon.pricingLabel}
                              </p>
                              {tooHigh ? (
                                <p className="mt-1 text-xs font-semibold text-destructive">
                                  Fixed discount exceeds service price (
                                  {formatPhp(addon.minSubtotalInCentavos)}).
                                </p>
                              ) : preview && preview.discountAmountInCentavos > 0 ? (
                                <p className="mt-1 text-xs font-semibold text-primary-strong">
                                  After promo:{" "}
                                  {formatPhp(preview.discountedSubtotalInCentavos)}{" "}
                                  (saves {formatPhp(preview.discountAmountInCentavos)})
                                </p>
                              ) : null}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {validationError ? (
            <p className="text-xs font-medium text-muted-foreground">
              {validationError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={Boolean(validationError) || submitting}
              loading={submitting}
              loadingLabel={
                isReactivating
                  ? "Activating promo…"
                  : editing
                    ? "Saving changes…"
                    : "Creating promo…"
              }
            >
              {isReactivating
                ? "Activate discount"
                : editing
                  ? "Save changes"
                  : "Create discount"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
