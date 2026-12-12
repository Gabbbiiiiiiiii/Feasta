"use client";

import {
  deriveProviderDiscountDisplayStatus,
  formatOfferingDiscountBadge,
  MIN_DISCOUNTED_SUBTOTAL_CENTAVOS,
  type ProviderDiscountDisplayStatus,
} from "@feasta/shared-types";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Pause,
  Percent,
  Play,
  Plus,
  RotateCcw,
  Search,
  Square,
  Tag,
  Trash2,
} from "lucide-react";
import {useRouter} from "next/navigation";
import {useMemo, useState} from "react";

import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {
  deleteProviderDiscount,
  setProviderDiscountStatus,
} from "@/lib/provider/discounts/provider-discount-client";
import type {
  ProviderDiscountableOffering,
  ProviderDiscountRecord,
  ProviderDiscountsWorkspace,
} from "@/lib/provider/discounts/provider-discount-types";

import {
  offeringHasOtherActiveConflict,
  ProviderDiscountFormDialog,
  type ProviderDiscountFormMode,
} from "./provider-discount-form-dialog";

type FilterTab = "all" | "active" | "scheduled" | "paused" | "ended";

type DiscountConfirmAction =
  | {kind: "delete"; discount: ProviderDiscountRecord}
  | {kind: "end"; discount: ProviderDiscountRecord};

const STATUS_META: Record<
  ProviderDiscountDisplayStatus,
  {label: string; className: string}
> = {
  active: {
    label: "Active",
    className: "border-primary/25 bg-primary-tint text-primary-strong",
  },
  scheduled: {
    label: "Scheduled",
    className: "border-info/25 bg-info-subtle text-info",
  },
  paused: {
    label: "Paused",
    className: "border-warning/30 bg-warning-subtle text-warning-foreground",
  },
  limit_reached: {
    label: "Limit reached",
    className: "border-border bg-secondary text-feasta-text-secondary",
  },
  expired: {
    label: "Expired",
    className: "border-border bg-secondary text-feasta-text-secondary",
  },
  ended: {
    label: "Ended",
    className: "border-border bg-secondary text-feasta-text-secondary",
  },
};

function formatManilaDateTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function safeErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) {
    const cleaned = error.message
      .replace(/^FirebaseError:\s*/iu, "")
      .replace(/\s*\([^)]+\)\.?$/u, "")
      .trim();
    if (cleaned.length > 0 && cleaned.length <= 240) return cleaned;
  }
  return fallback;
}

function evaluateDirectReactivation(
  discount: ProviderDiscountRecord,
  packages: readonly ProviderDiscountableOffering[],
  addons: readonly ProviderDiscountableOffering[],
  nowMs: number,
): {canDirectReactivate: true} | {canDirectReactivate: false; reason: string} {
  const endsAtMs = Date.parse(discount.endsAt);
  const isExpired = !Number.isFinite(endsAtMs) || endsAtMs <= nowMs;
  const isLimitReached =
    discount.maxBookings !== null &&
    discount.usedBookings >= discount.maxBookings;

  if (isExpired && isLimitReached) {
    return {
      canDirectReactivate: false,
      reason:
        "This discount has expired and reached its booking limit. Set a new future end date and raise the maximum bookings (or leave it unlimited) to activate it again.",
    };
  }
  if (isExpired) {
    return {
      canDirectReactivate: false,
      reason:
        "This discount's end date has already passed. Set a new future end date to activate it again.",
    };
  }
  if (isLimitReached) {
    return {
      canDirectReactivate: false,
      reason: `This discount reached its ${discount.maxBookings}-booking limit (${discount.usedBookings} used). Increase the maximum bookings above ${discount.usedBookings} or leave it blank for unlimited to activate it again.`,
    };
  }

  const packageById = new Map(packages.map((item) => [item.id, item]));
  const addonById = new Map(addons.map((item) => [item.id, item]));
  const assignedPublished: ProviderDiscountableOffering[] = [
    ...discount.targetPackageIds
      .map((id) => packageById.get(id))
      .filter((item): item is ProviderDiscountableOffering => Boolean(item)),
    ...discount.targetAddonIds
      .map((id) => addonById.get(id))
      .filter((item): item is ProviderDiscountableOffering => Boolean(item)),
  ];

  if (assignedPublished.length === 0) {
    return {
      canDirectReactivate: false,
      reason:
        "None of this discount's previous offerings are currently published. Select at least one published offering to activate it again.",
    };
  }

  for (const offering of assignedPublished) {
    const conflict = offeringHasOtherActiveConflict(offering, discount.id, nowMs);
    if (conflict.conflict) {
      return {
        canDirectReactivate: false,
        reason: `"${offering.name}" now belongs to "${conflict.title ?? "another promo"}". Choose available offerings to activate this discount again.`,
      };
    }
  }

  if (
    discount.discountType === "fixed_amount" &&
    discount.discountAmountInCentavos !== null
  ) {
    const overflow = assignedPublished.find(
      (offering) =>
        offering.minSubtotalInCentavos - discount.discountAmountInCentavos! <
        MIN_DISCOUNTED_SUBTOTAL_CENTAVOS,
    );
    if (overflow) {
      return {
        canDirectReactivate: false,
        reason: `This fixed discount is now too high for "${overflow.name}". Lower the discount amount, switch to percentage off, or update the selected offerings.`,
      };
    }
  }

  if (discount.status !== "ended") {
    return {
      canDirectReactivate: false,
      reason: "Review this discount's settings before activating it again.",
    };
  }

  return {canDirectReactivate: true};
}

export function ProviderDiscountsClient({
  workspace,
}: {
  workspace: ProviderDiscountsWorkspace;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] =
    useState<ProviderDiscountFormMode>("create");
  const [reactivateReason, setReactivateReason] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProviderDiscountRecord | null>(null);
  const [confirmAction, setConfirmAction] =
    useState<DiscountConfirmAction | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const [nowMs] = useState(() => Date.now());

  const offeringNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const pkg of workspace.packages) map.set(`package:${pkg.id}`, pkg.name);
    for (const addon of workspace.addons) map.set(`addon:${addon.id}`, addon.name);
    return map;
  }, [workspace.packages, workspace.addons]);

  const enriched = useMemo(
    () =>
      workspace.discounts.map((discount) => ({
        discount,
        displayStatus: deriveProviderDiscountDisplayStatus(discount, nowMs),
      })),
    [workspace.discounts, nowMs],
  );

  const stats = useMemo(() => {
    let active = 0;
    let scheduled = 0;
    let totalBookings = 0;
    for (const item of enriched) {
      if (item.displayStatus === "active") active += 1;
      if (item.displayStatus === "scheduled") scheduled += 1;
      totalBookings += item.discount.usedBookings;
    }
    return {active, scheduled, totalBookings};
  }, [enriched]);

  const filtered = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return enriched.filter(({discount, displayStatus}) => {
      if (filter === "active" && displayStatus !== "active") return false;
      if (filter === "scheduled" && displayStatus !== "scheduled") return false;
      if (filter === "paused" && displayStatus !== "paused") return false;
      if (
        filter === "ended" &&
        displayStatus !== "ended" &&
        displayStatus !== "expired" &&
        displayStatus !== "limit_reached"
      ) {
        return false;
      }
      if (needle && !discount.title.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [enriched, filter, searchQuery]);

  const handleStatusAction = async (
    discount: ProviderDiscountRecord,
    action: "pause" | "resume" | "reactivate",
  ) => {
    if (busyId) return;
    setBusyId(discount.id);
    setFeedback(null);
    try {
      await setProviderDiscountStatus({discountId: discount.id, action});
      const text =
        action === "pause"
          ? `Paused "${discount.title}".`
          : action === "resume"
            ? `Resumed "${discount.title}".`
            : `Activated "${discount.title}" again.`;
      setFeedback({kind: "success", text});
      router.refresh();
    } catch (error) {
      setFeedback({
        kind: "error",
        text: safeErrorMessage(error, "Could not update this discount status."),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleActivateAgain = (discount: ProviderDiscountRecord) => {
    if (busyId) return;
    const check = evaluateDirectReactivation(
      discount,
      workspace.packages,
      workspace.addons,
      nowMs,
    );
    if (check.canDirectReactivate) {
      void handleStatusAction(discount, "reactivate");
      return;
    }
    setEditing(discount);
    setDialogMode("reactivate");
    setReactivateReason(check.reason);
    setDialogOpen(true);
  };

  const requestEndConfirmation = (discount: ProviderDiscountRecord) => {
    if (busyId) return;
    setConfirmError(null);
    setConfirmAction({kind: "end", discount});
  };

  const requestDeleteConfirmation = (discount: ProviderDiscountRecord) => {
    if (busyId) return;
    setConfirmError(null);
    setConfirmAction({kind: "delete", discount});
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction || busyId) return;
    const {kind, discount} = confirmAction;
    setBusyId(discount.id);
    setConfirmError(null);
    setFeedback(null);
    try {
      if (kind === "delete") {
        await deleteProviderDiscount(discount.id);
        setConfirmAction(null);
        if (editing?.id === discount.id) {
          setEditing(null);
          setDialogOpen(false);
        }
        setFeedback({kind: "success", text: `Deleted "${discount.title}".`});
      } else {
        await setProviderDiscountStatus({
          discountId: discount.id,
          action: "end",
        });
        setConfirmAction(null);
        setFeedback({kind: "success", text: `Ended "${discount.title}".`});
      }
      router.refresh();
    } catch (error) {
      setConfirmError(
        safeErrorMessage(
          error,
          kind === "delete"
            ? "Could not delete this discount."
            : "Could not end this discount.",
        ),
      );
    } finally {
      setBusyId(null);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setDialogMode("create");
    setReactivateReason(null);
    setDialogOpen(true);
  };

  const openEdit = (discount: ProviderDiscountRecord) => {
    setEditing(discount);
    setDialogMode("edit");
    setReactivateReason(null);
    setDialogOpen(true);
  };

  const totalEligibleOfferings =
    workspace.packages.length + workspace.addons.length;

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Discounts
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Run seasonal or holiday promos across your published packages and
            event services. Prices update automatically on customer pages and
            revert as soon as a promo ends.
          </p>
        </div>

        <Button
          type="button"
          onClick={openCreate}
          disabled={totalEligibleOfferings === 0}
        >
          <Plus aria-hidden="true" className="size-4" />
          New discount
        </Button>
      </header>

      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={[
            "flex items-start gap-2.5 rounded-xl border p-3.5 text-sm font-medium",
            feedback.kind === "error"
              ? "border-destructive/25 bg-destructive-subtle text-destructive"
              : "border-primary/25 bg-primary-tint/50 text-primary-strong",
          ].join(" ")}
        >
          {feedback.kind === "error" ? (
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          ) : (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      <section
        aria-label="Discount overview"
        className="grid gap-4 sm:grid-cols-3"
      >
        <div className="rounded-2xl border border-feasta-border-soft bg-white p-4 shadow-[0_4px_16px_rgb(0_75_59/0.03)]">
          <p className="text-xs font-bold uppercase tracking-wide text-feasta-text-secondary">
            Active promos
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-primary-strong">
            {stats.active}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Currently live for customers
          </p>
        </div>

        <div className="rounded-2xl border border-feasta-border-soft bg-white p-4 shadow-[0_4px_16px_rgb(0_75_59/0.03)]">
          <p className="text-xs font-bold uppercase tracking-wide text-feasta-text-secondary">
            Scheduled promos
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-foreground">
            {stats.scheduled}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Queued to start automatically
          </p>
        </div>

        <div className="rounded-2xl border border-feasta-border-soft bg-white p-4 shadow-[0_4px_16px_rgb(0_75_59/0.03)]">
          <p className="text-xs font-bold uppercase tracking-wide text-feasta-text-secondary">
            Promo bookings
          </p>
          <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-foreground">
            {stats.totalBookings}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Active bookings using your promos
          </p>
        </div>
      </section>

      <section className="grid gap-4 rounded-2xl border border-feasta-border-soft bg-white p-4 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter discounts by status"
            className="inline-flex flex-wrap gap-1 rounded-xl border border-feasta-border-soft bg-feasta-canvas p-1"
          >
            {(
              [
                ["all", "All"],
                ["active", "Active"],
                ["scheduled", "Scheduled"],
                ["paused", "Paused"],
                ["ended", "Ended"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={[
                  "rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
                  filter === key
                    ? "bg-primary text-primary-foreground"
                    : "text-feasta-text-secondary hover:bg-secondary hover:text-primary-strong",
                ].join(" ")}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search promo name…"
              aria-label="Search discounts by promo name"
              className="pl-9"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-feasta-border-soft bg-feasta-canvas/50 px-6 py-10 text-center">
            <span className="grid size-11 place-items-center rounded-2xl bg-primary-tint text-primary-strong">
              <Percent aria-hidden="true" className="size-5" />
            </span>
            <p className="text-base font-bold text-foreground">
              {workspace.discounts.length === 0
                ? "No discount promos yet"
                : "No discounts match this filter"}
            </p>
            <p className="max-w-md text-sm text-muted-foreground">
              {workspace.discounts.length === 0
                ? totalEligibleOfferings === 0
                  ? "Publish a catering package or fixed-price event service first, then come back here to launch seasonal discounts."
                  : "Create a holiday or seasonal promo (like Christmas 10% OFF) and choose which offerings to include."
                : "Try another status tab or clear your search."}
            </p>
            {workspace.discounts.length === 0 && totalEligibleOfferings > 0 ? (
              <Button type="button" className="mt-2" onClick={openCreate}>
                <Plus aria-hidden="true" className="size-4" />
                Create your first discount
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-3">
            {filtered.map(({discount, displayStatus}) => {
              const meta = STATUS_META[displayStatus];
              const badgeLabel = formatOfferingDiscountBadge(discount);
              const isBusy = busyId === discount.id;
              const isEnded = discount.status === "ended";
              const isExpired = displayStatus === "expired";
              const isLimitReached = displayStatus === "limit_reached";
              const isPastEnd = Date.parse(discount.endsAt) <= nowMs;
              const canReactivate = isEnded || isExpired || isLimitReached;
              const canEdit = !isEnded && !isExpired && !isLimitReached;
              const canPause =
                discount.status === "active" && !isExpired && !isLimitReached;
              const canResume =
                discount.status === "paused" &&
                Date.parse(discount.endsAt) > nowMs &&
                (discount.maxBookings === null ||
                  discount.usedBookings < discount.maxBookings);
              const canEnd = !isEnded && !isExpired;
              const canDelete =
                discount.usedBookings === 0 ||
                isEnded ||
                isExpired ||
                isPastEnd;
              const targetNames = [
                ...discount.targetPackageIds.map(
                  (id) => offeringNames.get(`package:${id}`) ?? "Package",
                ),
                ...discount.targetAddonIds.map(
                  (id) => offeringNames.get(`addon:${id}`) ?? "Event service",
                ),
              ];

              return (
                <article
                  key={discount.id}
                  className="grid gap-3 rounded-xl border border-feasta-border-soft bg-white p-4 transition-colors hover:border-primary/25"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="grid gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-extrabold text-foreground">
                          {discount.title}
                        </h2>
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-extrabold text-primary-foreground">
                          <Tag aria-hidden="true" className="size-3" />
                          {badgeLabel}
                        </span>
                        <span
                          className={[
                            "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold",
                            meta.className,
                          ].join(" ")}
                        >
                          {meta.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarClock aria-hidden="true" className="size-3.5" />
                          {formatManilaDateTime(discount.startsAt)} –{" "}
                          {formatManilaDateTime(discount.endsAt)} (Manila)
                        </span>
                        <span className="font-semibold text-foreground">
                          {discount.maxBookings !== null
                            ? `${discount.usedBookings} / ${discount.maxBookings} bookings used`
                            : `${discount.usedBookings} booking${discount.usedBookings === 1 ? "" : "s"} · Unlimited`}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canReactivate ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="compact"
                          disabled={isBusy}
                          onClick={() => handleActivateAgain(discount)}
                        >
                          <RotateCcw aria-hidden="true" className="size-3.5" />
                          Activate again
                        </Button>
                      ) : null}

                      {canEdit ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="compact"
                          disabled={isBusy}
                          onClick={() => openEdit(discount)}
                        >
                          <Edit3 aria-hidden="true" className="size-3.5" />
                          Edit
                        </Button>
                      ) : null}

                      {canPause ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="compact"
                          disabled={isBusy}
                          onClick={() => handleStatusAction(discount, "pause")}
                        >
                          <Pause aria-hidden="true" className="size-3.5" />
                          Pause
                        </Button>
                      ) : null}

                      {canResume ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="compact"
                          disabled={isBusy}
                          onClick={() => handleStatusAction(discount, "resume")}
                        >
                          <Play aria-hidden="true" className="size-3.5" />
                          Resume
                        </Button>
                      ) : null}

                      {canEnd ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="compact"
                          disabled={isBusy}
                          onClick={() => requestEndConfirmation(discount)}
                        >
                          <Square aria-hidden="true" className="size-3.5" />
                          End
                        </Button>
                      ) : null}

                      {canDelete ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="compact"
                          disabled={isBusy}
                          className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                          onClick={() => requestDeleteConfirmation(discount)}
                        >
                          <Trash2 aria-hidden="true" className="size-3.5" />
                          Delete
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
                    <span className="text-xs font-semibold text-feasta-text-secondary">
                      Applies to:
                    </span>
                    {targetNames.length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        No currently published offerings
                      </span>
                    ) : (
                      targetNames.map((name, idx) => (
                        <span
                          key={`${discount.id}-${idx}`}
                          className="rounded-md border border-feasta-border-soft bg-feasta-canvas px-2 py-0.5 text-xs font-medium text-foreground"
                        >
                          {name}
                        </span>
                      ))
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ProviderDiscountFormDialog
        key={`${dialogOpen ? "open" : "closed"}-${dialogMode}-${editing?.id ?? "new"}`}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={editing}
        mode={dialogMode}
        reactivateReason={reactivateReason}
        packages={workspace.packages}
        addons={workspace.addons}
        onSaved={(message) => {
          setFeedback({kind: "success", text: message});
          router.refresh();
        }}
      />

      <ConfirmationDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open && !busyId) {
            setConfirmAction(null);
            setConfirmError(null);
          }
        }}
        title={
          confirmAction?.kind === "delete"
            ? "Delete discount?"
            : "End discount?"
        }
        description={
          confirmAction?.kind === "delete"
            ? confirmAction.discount.usedBookings > 0
              ? `"${confirmAction.discount.title}" has ended and will be permanently removed from your discounts list. The ${confirmAction.discount.usedBookings} existing booking${confirmAction.discount.usedBookings === 1 ? "" : "s"} that used this promo will keep ${confirmAction.discount.usedBookings === 1 ? "its" : "their"} locked discounted price. This cannot be undone.`
              : `"${confirmAction.discount.title}" has no bookings yet and will be permanently removed. This cannot be undone.`
            : confirmAction?.kind === "end"
              ? `"${confirmAction.discount.title}" will stop applying to new bookings and prices will return to regular rates. Existing bookings keep their locked discounted price. You can activate it again or delete it later from the Ended tab.`
              : "Confirm this discount action."
        }
        confirmLabel={
          confirmAction?.kind === "delete" ? "Delete discount" : "End discount"
        }
        loadingLabel={confirmAction?.kind === "delete" ? "Deleting" : "Ending"}
        destructive
        loading={
          confirmAction !== null && busyId === confirmAction.discount.id
        }
        error={confirmError}
        onConfirm={executeConfirmedAction}
      />
    </div>
  );
}
