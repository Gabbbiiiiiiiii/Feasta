"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS,
  MAX_PROVIDER_SUBSCRIPTION_PLANS,
  getCatalogPlans,
  slugifySubscriptionPlanId,
  validateSubscriptionPlanInput,
  type ProviderSubscriptionAnalyticsLevel,
  type ProviderSubscriptionPlan,
} from "@feasta/shared-types";
import {
  areMasterRecordNamesSimilar,
  validateMasterRecordName,
  validateMasterRecordSpelling,
  validateMasterRecordText,
} from "@/lib/validation/master-record-validation";
import {
  Archive,
  ArrowUpRight,
  CheckCircle2,
  Crown,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import {
  type ChangeEvent,
  type FormEvent,
  useMemo,
  useState,
  useTransition,
} from "react";

import {
  archiveAdminSubscriptionPlanAction,
  createAdminSubscriptionPlanAction,
  deleteAdminSubscriptionPlanAction,
  reactivateAdminSubscriptionPlanAction,
  updateAdminSubscriptionBillingDefaultsAction,
  updateAdminSubscriptionPlanAction,
} from "@/app/admin/file-maintenance/actions";
import {DataTable, type DataTableColumn} from "@/components/data/data-table";
import {Badge} from "@/components/ui/badge";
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
import {Select} from "@/components/ui/select";
import {Textarea} from "@/components/ui/textarea";
import type {
  AdminProviderSubscriptionCatalog,
  AdminSubscriptionPlanUsage,
} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";

function pesosFromCentavos(centavos: number): string {
  return (centavos / 100).toFixed(2).replace(/\.00$/u, "");
}

function formatPhp(centavos: number): string {
  const hasCentavos = centavos % 100 !== 0;
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: hasCentavos ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

/** Digits only — blocks letters and special characters while typing. */
function sanitizeWholeNumberInput(value: string): string {
  return value.replace(/\D/gu, "");
}

/**
 * Peso amount format: digits with at most one decimal point and up to 2
 * centavo places. Blocks letters/symbols; keeps a trailing "." while typing.
 */
function sanitizePesosInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/gu, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  const whole = cleaned.slice(0, firstDot);
  const fraction = cleaned.slice(firstDot + 1).replace(/\./gu, "").slice(0, 2);
  if (cleaned.endsWith(".") && fraction.length === 0) return `${whole}.`;
  return fraction.length > 0 ? `${whole}.${fraction}` : whole;
}

function centavosFromPesosInput(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/u.test(trimmed)) return null;
  const pesos = Number(trimmed);
  if (!Number.isFinite(pesos) || pesos < 0) return null;
  const centavos = Math.round(pesos * 100);
  return Number.isSafeInteger(centavos) ? centavos : null;
}

function parseWholeNumberInput(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/u.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

type PlanDraft = {
  name: string;
  tagline: string;
  description: string;
  pricePesos: string;
  introPricePesos: string;
  displayOrder: string;
  unlimitedPackages: boolean;
  maxPublishedPackages: string;
  maxPackageGalleryImages: string;
  discoveryBoostWeight: string;
  analyticsLevel: ProviderSubscriptionAnalyticsLevel;
  showVerifiedBadge: boolean;
  badgeLabel: string;
  isFeatured: boolean;
  internalReason: string;
};

type LifecycleModalState = {
  action: "archive" | "reactivate" | "delete";
  plan: ProviderSubscriptionPlan;
};

function createEmptyPaidDraft(nextDisplayOrder: number): PlanDraft {
  return {
    name: "",
    tagline: "",
    description: "",
    pricePesos: "",
    introPricePesos: "",
    displayOrder: String(Math.max(1, nextDisplayOrder)),
    unlimitedPackages: false,
    maxPublishedPackages: "",
    maxPackageGalleryImages: "20",
    discoveryBoostWeight: "150",
    analyticsLevel: "detailed",
    showVerifiedBadge: true,
    badgeLabel: "",
    isFeatured: false,
    internalReason: "",
  };
}

function draftFromPlan(plan: ProviderSubscriptionPlan): PlanDraft {
  return {
    name: plan.name,
    tagline: plan.tagline,
    description: plan.description ?? "",
    pricePesos: pesosFromCentavos(plan.priceInCentavos),
    introPricePesos:
      plan.introPriceInCentavos !== null
        ? pesosFromCentavos(plan.introPriceInCentavos)
        : "",
    displayOrder: String(plan.displayOrder),
    unlimitedPackages: plan.maxPublishedPackages === null,
    maxPublishedPackages:
      plan.maxPublishedPackages !== null
        ? String(plan.maxPublishedPackages)
        : "",
    maxPackageGalleryImages: String(plan.maxPackageGalleryImages),
    discoveryBoostWeight: String(plan.discoveryBoostWeight),
    analyticsLevel: plan.analyticsLevel,
    showVerifiedBadge: plan.showVerifiedBadge,
    badgeLabel: plan.badgeLabel ?? "",
    isFeatured: plan.isFeatured,
    internalReason: "",
  };
}

export function ProviderSubscriptionManagementClient({
  initialCatalog,
  initialPlanUsageById = {},
  embedded = false,
}: {
  initialCatalog: AdminProviderSubscriptionCatalog;
  initialPlanUsageById?: Record<string, AdminSubscriptionPlanUsage>;
  embedded?: boolean;
}) {
  const [saved, setSaved] = useState(initialCatalog);
  const [planUsageById, setPlanUsageById] = useState(initialPlanUsageById);
  const [billingDays, setBillingDays] = useState(
    String(initialCatalog.billingPeriodDays),
  );
  const [graceDays, setGraceDays] = useState(
    String(initialCatalog.gracePeriodDays),
  );
  const [billingReason, setBillingReason] = useState("");
  const [billingError, setBillingError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [isBillingPending, startBillingTransition] = useTransition();

  const [editorMode, setEditorMode] = useState<"create" | "edit" | null>(null);
  const [editingPlan, setEditingPlan] =
    useState<ProviderSubscriptionPlan | null>(null);
  const [draft, setDraft] = useState<PlanDraft>(() => createEmptyPaidDraft(2));
  const [editorError, setEditorError] = useState<string | null>(null);
  const [isPlanPending, startPlanTransition] = useTransition();

  const [lifecycleModal, setLifecycleModal] =
    useState<LifecycleModalState | null>(null);
  const [lifecycleReason, setLifecycleReason] = useState("");
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  const [isLifecyclePending, startLifecycleTransition] = useTransition();

  const plans = useMemo(() => getCatalogPlans(saved), [saved]);
  const activePaidPlansCount = useMemo(
    () =>
      plans.filter((plan) => plan.kind === "paid" && plan.status === "active")
        .length,
    [plans],
  );
  const canAddPlan =
    plans.length < MAX_PROVIDER_SUBSCRIPTION_PLANS &&
    activePaidPlansCount < MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS;

  const hasBillingChanges = useMemo(
    () =>
      Number(billingDays) !== saved.billingPeriodDays ||
      Number(graceDays) !== saved.gracePeriodDays,
    [billingDays, graceDays, saved.billingPeriodDays, saved.gracePeriodDays],
  );

  function syncCatalogState(
    nextCatalog: AdminProviderSubscriptionCatalog,
    nextUsage?: Record<string, AdminSubscriptionPlanUsage>,
  ) {
    setSaved(nextCatalog);
    if (nextUsage) {
      setPlanUsageById(nextUsage);
    }
    setBillingDays(String(nextCatalog.billingPeriodDays));
    setGraceDays(String(nextCatalog.gracePeriodDays));
  }

  function openCreateDialog() {
    const maxOrder = plans.reduce(
      (highest, plan) => Math.max(highest, plan.displayOrder),
      0,
    );
    setEditingPlan(null);
    setDraft(createEmptyPaidDraft(Math.max(1, maxOrder + 1)));
    setEditorError(null);
    setBannerSuccess(null);
    setEditorMode("create");
  }

  function openEditDialog(plan: ProviderSubscriptionPlan) {
    setEditingPlan(plan);
    setDraft(draftFromPlan(plan));
    setEditorError(null);
    setBannerSuccess(null);
    setEditorMode("edit");
  }

  function openLifecycleDialog(
    action: "archive" | "reactivate" | "delete",
    plan: ProviderSubscriptionPlan,
  ) {
    setLifecycleModal({action, plan});
    setLifecycleReason("");
    setLifecycleError(null);
    setBannerSuccess(null);
  }

  function onWholeNumberChange(setter: (value: string) => void) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setter(sanitizeWholeNumberInput(event.target.value));
      setBillingError(null);
      setBannerSuccess(null);
    };
  }

  function onBillingDefaultsSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBillingError(null);
    setBannerSuccess(null);

    const parsedBillingDays = parseWholeNumberInput(billingDays);
    const parsedGraceDays = parseWholeNumberInput(graceDays);
    if (parsedBillingDays === null || parsedGraceDays === null) {
      setBillingError("Billing period and grace period must be whole numbers.");
      return;
    }

    startBillingTransition(async () => {
      try {
        const result = await updateAdminSubscriptionBillingDefaultsAction({
          billingPeriodDays: parsedBillingDays,
          gracePeriodDays: parsedGraceDays,
          internalReason: billingReason,
        });
        syncCatalogState(result.catalog, result.planUsageById);
        setBillingReason("");
        setBannerSuccess(
          result.changed
            ? "Shared billing defaults saved. Active paid periods keep their frozen price until renewal."
            : "No billing default changes to save.",
        );
      } catch (err) {
        setBillingError(
          err instanceof Error
            ? err.message
            : "Could not save billing defaults.",
        );
      }
    });
  }

  function onPlanFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEditorError(null);

    const isFreeBase = editingPlan?.kind === "free_base";
    const priceInCentavos = isFreeBase
      ? 0
      : centavosFromPesosInput(draft.pricePesos);
    if (priceInCentavos === null) {
      setEditorError(
        "Monthly price must be a peso amount with up to 2 decimal places (example: 999 or 1499.50).",
      );
      return;
    }

    let introPriceInCentavos: number | null = null;
    if (!isFreeBase && draft.introPricePesos.trim().length > 0) {
      const parsedIntro = centavosFromPesosInput(draft.introPricePesos);
      if (parsedIntro === null) {
        setEditorError(
          "First-month intro price must be a peso amount with up to 2 decimal places, or left blank.",
        );
        return;
      }
      introPriceInCentavos = parsedIntro;
    }

    const displayOrder = isFreeBase
      ? 0
      : parseWholeNumberInput(draft.displayOrder);
    const maxPackageGalleryImages = parseWholeNumberInput(
      draft.maxPackageGalleryImages,
    );
    const discoveryBoostWeight = isFreeBase
      ? 0
      : parseWholeNumberInput(draft.discoveryBoostWeight);
    const maxPublishedPackages =
      !isFreeBase && draft.unlimitedPackages
        ? null
        : parseWholeNumberInput(draft.maxPublishedPackages);

    if (
      displayOrder === null ||
      maxPackageGalleryImages === null ||
      discoveryBoostWeight === null ||
      ((isFreeBase || !draft.unlimitedPackages) && maxPublishedPackages === null)
    ) {
      setEditorError(
        "Display order, limits, and discovery boost must be whole numbers.",
      );
      return;
    }

    const maxPublishedAddonServices = isFreeBase
      ? (editingPlan?.maxPublishedAddonServices ?? maxPublishedPackages ?? 5)
      : maxPublishedPackages;

    const reasonError = validateMasterRecordText(
      draft.internalReason,
      "Internal reason",
      500,
      {minLength: 8},
    );
    if (reasonError) {
      setEditorError(reasonError);
      return;
    }

    const generatedPlanId =
      editorMode === "edit" && editingPlan
        ? editingPlan.planId
        : slugifySubscriptionPlanId(draft.name.trim()) || "custom-plan";

    const payload = {
      planId: generatedPlanId,
      name: draft.name.trim().replace(/\s+/gu, " "),
      tagline: draft.tagline.trim().replace(/\s+/gu, " "),
      description: draft.description.trim() || null,
      kind: isFreeBase ? ("free_base" as const) : ("paid" as const),
      displayOrder,
      isFeatured: !isFreeBase && draft.isFeatured,
      priceInCentavos,
      introPriceInCentavos,
      maxPublishedPackages,
      maxPublishedAddonServices,
      maxPackageGalleryImages,
      discoveryBoostWeight,
      analyticsLevel: isFreeBase ? ("basic" as const) : draft.analyticsLevel,
      showVerifiedBadge: !isFreeBase && draft.showVerifiedBadge,
      badgeLabel:
        !isFreeBase && draft.showVerifiedBadge
          ? draft.badgeLabel.trim() || draft.name.trim()
          : null,
      customHighlights: editingPlan?.customHighlights ?? [],
      internalReason: draft.internalReason.trim(),
    };

    const planValidationError = validateSubscriptionPlanInput(
      payload,
      plans,
      editorMode === "create" ? "create" : "update",
    );
    if (planValidationError) {
      setEditorError(planValidationError);
      return;
    }

    const planNameSyntaxError = validateMasterRecordName(
      payload.name,
      "Plan name",
      2,
      40,
      {allowDigits: true, skipUnusualDoubles: true},
    );
    if (planNameSyntaxError) {
      setEditorError(planNameSyntaxError);
      return;
    }

    const similarPlan = plans.find(
      (plan) =>
        plan.planId !== (editorMode === "edit" ? editingPlan?.planId : undefined) &&
        areMasterRecordNamesSimilar(payload.name, plan.name),
    );
    if (similarPlan) {
      setEditorError(
        `A subscription plan with this or a very similar name ("${similarPlan.name}") already exists.`,
      );
      return;
    }

    const planSpellingError = validateMasterRecordSpelling(
      payload.name,
      "Plan name",
    );
    if (planSpellingError) {
      setEditorError(planSpellingError);
      return;
    }

    startPlanTransition(async () => {
      try {
        const result =
          editorMode === "create"
            ? await createAdminSubscriptionPlanAction(payload)
            : await updateAdminSubscriptionPlanAction(payload);
        syncCatalogState(result.catalog, result.planUsageById);
        setEditorMode(null);
        setEditingPlan(null);
        setBannerSuccess(
          editorMode === "create"
            ? `Created "${payload.name}" subscription plan. Providers can now view and subscribe to it.`
            : `Updated "${payload.name}" subscription plan.`,
        );
      } catch (err) {
        setEditorError(
          err instanceof Error
            ? err.message
            : "Could not save subscription plan.",
        );
      }
    });
  }

  function onConfirmLifecycleAction() {
    if (!lifecycleModal) return;
    setLifecycleError(null);
    const trimmedReason = lifecycleReason.trim();
    if (trimmedReason.length < 8) {
      setLifecycleError("Internal reason must be at least 8 characters.");
      return;
    }

    const {action, plan} = lifecycleModal;
    startLifecycleTransition(async () => {
      try {
        const result =
          action === "archive"
            ? await archiveAdminSubscriptionPlanAction({
              planId: plan.planId,
              internalReason: trimmedReason,
            })
            : action === "reactivate"
              ? await reactivateAdminSubscriptionPlanAction({
                planId: plan.planId,
                internalReason: trimmedReason,
              })
              : await deleteAdminSubscriptionPlanAction({
                planId: plan.planId,
                internalReason: trimmedReason,
              });
        syncCatalogState(result.catalog, result.planUsageById);
        setLifecycleModal(null);
        setLifecycleReason("");
        setBannerSuccess(
          action === "archive"
            ? `Archived "${plan.name}". New signups are hidden while existing subscribers keep their current limits until period end.`
            : action === "reactivate"
              ? `Reactivated "${plan.name}". Providers can subscribe to it again.`
              : `Deleted unused subscription plan "${plan.name}".`,
        );
      } catch (err) {
        setLifecycleError(
          err instanceof Error
            ? err.message
            : "Could not update subscription plan status.",
        );
      }
    });
  }

  const editingIsFreeBase = editingPlan?.kind === "free_base";

  function renderPlanStatusBadge(plan: ProviderSubscriptionPlan) {
    if (plan.kind === "free_base") {
      return (
        <Badge tone="neutral" size="compact">
          Base free
        </Badge>
      );
    }
    if (plan.status === "archived") {
      return (
        <Badge tone="warning" size="compact">
          Archived
        </Badge>
      );
    }
    return (
      <Badge tone="success" size="compact">
        Active
      </Badge>
    );
  }

  function renderPlanActions(plan: ProviderSubscriptionPlan) {
    const isFreeBase = plan.kind === "free_base";
    const isArchived = plan.status === "archived";
    const usage = planUsageById[plan.planId];
    const canDelete = !isFreeBase && (usage ? usage.canDelete : true);

    return (
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          size="compact"
          variant="secondary"
          disabled={isPlanPending}
          aria-label={`Edit ${plan.name}`}
          onClick={() => openEditDialog(plan)}
        >
          <Pencil aria-hidden="true" className="size-4" />
          Edit
        </Button>

        {!isFreeBase ? (
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                disabled={isPlanPending}
                aria-label={`More actions for ${plan.name}`}
                title={`More actions for ${plan.name}`}
              >
                <MoreHorizontal aria-hidden="true" className="size-5" />
              </Button>
            </DropdownMenu.Trigger>

            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                }}
                className="z-50 min-w-48 overflow-hidden rounded-lg border border-border bg-card p-1 shadow-lg"
              >
                {isArchived ? (
                  <DropdownMenu.Item
                    className="flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-foreground outline-none hover:bg-muted focus:bg-muted"
                    onSelect={() => {
                      window.setTimeout(() => {
                        openLifecycleDialog("reactivate", plan);
                      }, 0);
                    }}
                  >
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Reactivate
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item
                    className="flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-foreground outline-none hover:bg-muted focus:bg-muted"
                    onSelect={() => {
                      window.setTimeout(() => {
                        openLifecycleDialog("archive", plan);
                      }, 0);
                    }}
                  >
                    <Archive aria-hidden="true" className="size-4" />
                    Archive
                  </DropdownMenu.Item>
                )}

                <DropdownMenu.Separator className="my-1 h-px bg-border" />

                <DropdownMenu.Item
                  disabled={!canDelete}
                  className={
                    canDelete
                      ? "flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-destructive outline-none hover:bg-destructive/10 focus:bg-destructive/10"
                      : "flex cursor-not-allowed select-none flex-col items-start gap-0.5 rounded-md px-3 py-2 text-sm text-muted-foreground opacity-65 outline-none"
                  }
                  onSelect={(event) => {
                    if (!canDelete) {
                      event.preventDefault();
                      return;
                    }
                    window.setTimeout(() => {
                      openLifecycleDialog("delete", plan);
                    }, 0);
                  }}
                >
                  <span className="inline-flex items-center gap-2">
                    <Trash2 aria-hidden="true" className="size-4" />
                    <span>Delete</span>
                  </span>
                  {!canDelete ? (
                    <span className="pl-6 text-[11px] font-normal">
                      In use — archive instead
                    </span>
                  ) : null}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ) : null}
      </div>
    );
  }

  const planColumns: readonly DataTableColumn<ProviderSubscriptionPlan>[] = [
    {
      id: "plan",
      header: "Plan",
      cell: (plan) => {
        const isFreeBase = plan.kind === "free_base";
        const isArchived = plan.status === "archived";
        return (
          <div className="grid min-w-0 gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-foreground">{plan.name}</span>
              {plan.isFeatured && !isArchived ? (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-link/30 bg-primary-tint px-2 py-0.5 text-[11px] font-bold leading-tight text-link">
                  <Star aria-hidden="true" className="size-3 fill-current" />
                  Featured
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{plan.tagline}</p>
            <p className="text-[11px] text-muted-foreground/80">
              {isFreeBase
                ? "Default for registered & verified providers"
                : `Display order ${plan.displayOrder}`}
            </p>
          </div>
        );
      },
    },
    {
      id: "status",
      header: "Status",
      headerClassName: "whitespace-nowrap",
      cellClassName: "whitespace-nowrap",
      cell: (plan) => renderPlanStatusBadge(plan),
    },
    {
      id: "pricing",
      header: "Pricing",
      headerClassName: "whitespace-nowrap",
      cellClassName: "whitespace-nowrap tabular-nums",
      cell: (plan) => {
        const isFreeBase = plan.kind === "free_base";
        const hasIntro =
          !isFreeBase &&
          plan.introPriceInCentavos !== null &&
          plan.introPriceInCentavos < plan.priceInCentavos;
        return (
          <div className="grid gap-0.5">
            <p className="font-bold text-foreground">
              {formatPhp(plan.priceInCentavos)}
              <span className="text-xs font-medium text-muted-foreground">
                /{saved.billingPeriodDays}d
              </span>
            </p>
            {hasIntro && plan.introPriceInCentavos !== null ? (
              <p className="text-xs font-semibold text-link">
                Intro: {formatPhp(plan.introPriceInCentavos)}
              </p>
            ) : !isFreeBase ? (
              <p className="text-xs text-muted-foreground">No intro offer</p>
            ) : (
              <p className="text-xs text-muted-foreground">Free forever</p>
            )}
          </div>
        );
      },
    },
    {
      id: "limits",
      header: "Limits",
      headerClassName: "whitespace-nowrap",
      cellClassName: "whitespace-nowrap",
      cell: (plan) => (
        <div className="grid gap-0.5 text-xs">
          <p className="font-semibold text-foreground">
            {plan.maxPublishedPackages === null
              ? "Unlimited packages"
              : `Up to ${plan.maxPublishedPackages} packages`}
          </p>
          <p className="text-muted-foreground">
            Up to {plan.maxPackageGalleryImages} gallery photos
          </p>
        </div>
      ),
    },
    {
      id: "perks",
      header: "Discovery & Analytics",
      headerClassName: "whitespace-nowrap",
      cellClassName: "whitespace-nowrap",
      cell: (plan) => {
        const isFreeBase = plan.kind === "free_base";
        return (
          <div className="grid gap-0.5 text-xs">
            <p className="font-semibold text-foreground">
              {plan.discoveryBoostWeight > 0
                ? `Boost +${plan.discoveryBoostWeight}`
                : "Standard listing"}
            </p>
            <p className="text-muted-foreground">
              {!isFreeBase && plan.analyticsLevel === "detailed"
                ? "Detailed analytics"
                : "No analytics"}
            </p>
            {plan.showVerifiedBadge ? (
              <p className="text-[11px] font-medium text-link">
                {plan.badgeLabel ?? plan.name} badge
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "usage",
      header: "Usage",
      headerClassName: "whitespace-nowrap",
      cellClassName: "whitespace-nowrap tabular-nums",
      cell: (plan) => {
        const isFreeBase = plan.kind === "free_base";
        const usage = planUsageById[plan.planId];
        return (
          <div className="grid gap-0.5 text-xs">
            <p className="font-semibold text-foreground">
              {usage ? usage.activeSubscriberCount : 0} active
            </p>
            <p className="text-muted-foreground">
              {isFreeBase
                ? "Default verified tier"
                : `${usage ? usage.paymentCount : 0} payment${(usage?.paymentCount ?? 0) === 1 ? "" : "s"}`}
            </p>
          </div>
        );
      },
    },
  ];

  return (
    <section
      className={embedded ? "grid min-w-0 gap-5" : "grid gap-4"}
      aria-labelledby="provider-subscription-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary-strong">
            <Crown aria-hidden="true" className="size-5" />
          </span>
          <div>
            <h2
              id="provider-subscription-title"
              className="text-xl font-bold tracking-tight text-foreground"
            >
              Provider subscriptions
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Add, edit, archive, and organize provider subscription plans,
              publish caps, gallery limits, discovery boost, and shared billing
              rules. Catalog version {saved.catalogVersion}
              {saved.updatedAt
                ? ` · Last updated ${new Intl.DateTimeFormat("en-PH", {dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila"}).format(new Date(saved.updatedAt))}`
                : " · Using initial defaults until saved by an admin"}
              .
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="compact">
            <Link href="/admin/payments?tab=subscriptions">
              Subscription payments &amp; wallet
              <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
          </Button>
          <Button
            type="button"
            size="compact"
            disabled={!canAddPlan || isPlanPending}
            onClick={openCreateDialog}
          >
            <Plus aria-hidden="true" className="size-4" />
            Add plan
          </Button>
        </div>
      </div>

      {bannerSuccess ? (
        <p
          role="status"
          className="inline-flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-semibold text-success"
        >
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
          <span>{bannerSuccess}</span>
        </p>
      ) : null}

      {!canAddPlan ? (
        <p className="rounded-xl border border-border bg-secondary/40 px-4 py-2.5 text-xs text-muted-foreground">
          Maximum active paid plans ({MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS}) or
          total catalog plans ({MAX_PROVIDER_SUBSCRIPTION_PLANS}) reached.
          Archive or delete an unused plan before adding another.
        </p>
      ) : null}

      {/* Plans directory */}
      <DataTable
        caption="Provider subscription plans catalog"
        columns={planColumns}
        rows={plans}
        getRowId={(plan) => plan.planId}
        rowActions={(plan) => renderPlanActions(plan)}
        renderMobileRow={(plan) => {
          const isFreeBase = plan.kind === "free_base";
          const isArchived = plan.status === "archived";
          const usage = planUsageById[plan.planId];
          const hasIntro =
            !isFreeBase &&
            plan.introPriceInCentavos !== null &&
            plan.introPriceInCentavos < plan.priceInCentavos;

          return (
            <article className="grid gap-3 rounded-card border border-border bg-card p-4 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="grid min-w-0 gap-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-foreground">
                      {plan.name}
                    </span>
                    {plan.isFeatured && !isArchived ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-link/30 bg-primary-tint px-2 py-0.5 text-[11px] font-bold leading-tight text-link">
                        <Star aria-hidden="true" className="size-3 fill-current" />
                        Featured
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{plan.tagline}</p>
                  <p className="text-[11px] text-muted-foreground/80">
                    {isFreeBase
                      ? "Default for registered & verified providers"
                      : `Display order ${plan.displayOrder}`}
                  </p>
                </div>
                {renderPlanStatusBadge(plan)}
              </div>

              <dl className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3 text-xs">
                <div>
                  <dt className="text-muted-foreground">Pricing</dt>
                  <dd className="mt-0.5 font-bold tabular-nums text-foreground">
                    {formatPhp(plan.priceInCentavos)}/{saved.billingPeriodDays}d
                    {hasIntro && plan.introPriceInCentavos !== null ? (
                      <span className="block font-semibold text-link">
                        Intro: {formatPhp(plan.introPriceInCentavos)}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Limits</dt>
                  <dd className="mt-0.5 font-semibold text-foreground">
                    {plan.maxPublishedPackages === null
                      ? "Unlimited packages"
                      : `Up to ${plan.maxPublishedPackages} packages`}
                    <span className="block font-normal text-muted-foreground">
                      Up to {plan.maxPackageGalleryImages} gallery photos
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    Discovery &amp; Analytics
                  </dt>
                  <dd className="mt-0.5 font-semibold text-foreground">
                    {plan.discoveryBoostWeight > 0
                      ? `Boost +${plan.discoveryBoostWeight}`
                      : "Standard listing"}
                    <span className="block font-normal text-muted-foreground">
                      {!isFreeBase && plan.analyticsLevel === "detailed"
                        ? "Detailed analytics"
                        : "No analytics"}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Usage</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                    {usage ? usage.activeSubscriberCount : 0} active
                    <span className="block font-normal text-muted-foreground">
                      {isFreeBase
                        ? "Default verified tier"
                        : `${usage ? usage.paymentCount : 0} payment${(usage?.paymentCount ?? 0) === 1 ? "" : "s"}`}
                    </span>
                  </dd>
                </div>
              </dl>

              <div className="border-t border-border/70 pt-3">
                {renderPlanActions(plan)}
              </div>
            </article>
          );
        }}
      />

      {/* Shared billing defaults */}
      <form
        className={
          embedded
            ? "grid gap-4 rounded-xl border border-border/80 bg-secondary/25 p-4 sm:p-5"
            : "grid gap-4 rounded-card border border-border bg-card p-5"
        }
        onSubmit={onBillingDefaultsSubmit}
      >
        <fieldset className="grid content-start gap-3">
          <legend className="text-sm font-bold text-foreground">
            Shared billing defaults
          </legend>
          <p className="text-xs leading-5 text-muted-foreground">
            One billing cycle and grace period shared across every subscription
            plan. Active paid periods keep their frozen price until renewal.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-semibold">
              Billing period (days)
              <Input
                inputMode="numeric"
                autoComplete="off"
                value={billingDays}
                onChange={onWholeNumberChange(setBillingDays)}
                disabled={isBillingPending}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
              Grace period (days)
              <Input
                inputMode="numeric"
                autoComplete="off"
                value={graceDays}
                onChange={onWholeNumberChange(setGraceDays)}
                disabled={isBillingPending}
              />
            </label>
          </div>
        </fieldset>

        <label className="grid gap-1.5 text-sm font-semibold">
          Internal reason
          <Textarea
            value={billingReason}
            onChange={(e) => setBillingReason(e.target.value)}
            disabled={isBillingPending}
            rows={2}
            maxLength={500}
            placeholder="Why this billing default change is being made"
          />
        </label>

        {billingError ? (
          <p role="alert" className="text-sm font-semibold text-destructive">
            {billingError}
          </p>
        ) : null}

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={
              isBillingPending ||
              !hasBillingChanges ||
              billingReason.trim().length < 8
            }
          >
            {isBillingPending ? "Saving…" : "Save billing defaults"}
          </Button>
        </div>
      </form>

      {/* Add / Edit Plan Dialog */}
      <Dialog
        open={editorMode !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isPlanPending) {
            setEditorMode(null);
            setEditingPlan(null);
          }
        }}
      >
        <DialogContent className="gap-0 overflow-y-auto rounded-card border border-border bg-card p-0 shadow-modal sm:max-w-2xl">
          <form onSubmit={onPlanFormSubmit} className="grid">
            <div className="grid gap-4 px-6 pb-5 pt-6 sm:px-7">
              <DialogHeader className="gap-1 text-left">
                <DialogTitle className="text-xl font-extrabold tracking-tight text-foreground">
                  {editorMode === "create"
                    ? "Add subscription plan"
                    : `Edit ${editingPlan?.name ?? "subscription"} plan`}
                </DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  {editingIsFreeBase
                    ? "Configure the default free Basic tier limits that apply to every provider without an active paid plan."
                    : "Configure pricing, package limits, gallery cap, discovery boost, and analytics access. All active paid plans appear on the provider Subscription page and Dashboard spotlight."}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">
                  Plan name
                  <Input
                    value={draft.name}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        name: nextName,
                      }));
                      setEditorError(null);
                    }}
                    placeholder="e.g. Exclusive"
                    maxLength={40}
                    disabled={isPlanPending}
                    required
                  />
                  <span className="text-xs font-normal text-muted-foreground">
                    {draft.name.trim().length}/40 characters. Letters, numbers, and basic punctuation (&amp;, -, /, &apos;, (, ), ,, .) allowed.
                  </span>
                  {draft.name.trim().length > 0 ? (() => {
                    const liveErr =
                      validateMasterRecordName(draft.name, "Plan name", 2, 40, {
                        allowDigits: true,
                        skipUnusualDoubles: true,
                      }) ??
                      (() => {
                        const match = plans.find(
                          (plan) =>
                            plan.planId !== (editorMode === "edit" ? editingPlan?.planId : undefined) &&
                            areMasterRecordNamesSimilar(draft.name, plan.name),
                        );
                        return match
                          ? `A subscription plan with this or a very similar name ("${match.name}") already exists.`
                          : null;
                      })() ??
                      validateMasterRecordSpelling(draft.name, "Plan name");
                    return liveErr ? (
                      <span role="alert" className="text-xs font-medium text-destructive">
                        {liveErr}
                      </span>
                    ) : null;
                  })() : null}
                </label>

                <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">
                  Tagline
                  <Input
                    value={draft.tagline}
                    onChange={(event) => {
                      setDraft((prev) => ({...prev, tagline: event.target.value}));
                      setEditorError(null);
                    }}
                    placeholder="e.g. Priority marketplace spotlight"
                    maxLength={80}
                    disabled={isPlanPending}
                    required
                  />
                </label>

                <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">
                  Short description (optional)
                  <Input
                    value={draft.description}
                    onChange={(event) => {
                      setDraft((prev) => ({
                        ...prev,
                        description: event.target.value,
                      }));
                      setEditorError(null);
                    }}
                    placeholder="Shown under the tagline when no intro discount applies"
                    maxLength={180}
                    disabled={isPlanPending}
                  />
                </label>

                <label className="grid gap-1.5 text-sm font-semibold">
                  Monthly price (₱)
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={editingIsFreeBase ? "0" : "1999"}
                    value={draft.pricePesos}
                    onChange={(event) => {
                      setDraft((prev) => ({
                        ...prev,
                        pricePesos: sanitizePesosInput(event.target.value),
                      }));
                      setEditorError(null);
                    }}
                    onBlur={() => {
                      const c = centavosFromPesosInput(draft.pricePesos);
                      if (c !== null) {
                        setDraft((prev) => ({
                          ...prev,
                          pricePesos: pesosFromCentavos(c),
                        }));
                      }
                    }}
                    disabled={isPlanPending || editingIsFreeBase}
                    required
                  />
                </label>

                {!editingIsFreeBase ? (
                  <label className="grid gap-1.5 text-sm font-semibold">
                    First-month intro price (₱, optional)
                    <Input
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="Leave blank for no intro offer"
                      value={draft.introPricePesos}
                      onChange={(event) => {
                        setDraft((prev) => ({
                          ...prev,
                          introPricePesos: sanitizePesosInput(
                            event.target.value,
                          ),
                        }));
                        setEditorError(null);
                      }}
                      onBlur={() => {
                        if (draft.introPricePesos.trim().length === 0) return;
                        const c = centavosFromPesosInput(draft.introPricePesos);
                        if (c !== null) {
                          setDraft((prev) => ({
                            ...prev,
                            introPricePesos: pesosFromCentavos(c),
                          }));
                        }
                      }}
                      disabled={isPlanPending}
                    />
                  </label>
                ) : null}

                <div className="grid content-start gap-2">
                  {!editingIsFreeBase ? (
                    <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
                      <input
                        type="checkbox"
                        checked={draft.unlimitedPackages}
                        disabled={isPlanPending}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            unlimitedPackages: event.target.checked,
                          }))
                        }
                        className="size-4 rounded border-input accent-primary"
                      />
                      <span>Unlimited published packages</span>
                    </label>
                  ) : null}

                  {editingIsFreeBase || !draft.unlimitedPackages ? (
                    <label className="grid gap-1.5 text-sm font-semibold">
                      Published package limit
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={editingIsFreeBase ? "5" : "e.g. 20"}
                        value={draft.maxPublishedPackages}
                        onChange={(event) => {
                          setDraft((prev) => ({
                            ...prev,
                            maxPublishedPackages: sanitizeWholeNumberInput(
                              event.target.value,
                            ),
                          }));
                          setEditorError(null);
                        }}
                        disabled={isPlanPending}
                        required
                      />
                    </label>
                  ) : (
                    <p className="rounded-lg border border-border/70 bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                      No package limit — uncheck above to set a custom cap.
                    </p>
                  )}
                </div>

                <label className="grid content-start gap-1.5 text-sm font-semibold">
                  Gallery images per package
                  <Input
                    inputMode="numeric"
                    autoComplete="off"
                    value={draft.maxPackageGalleryImages}
                    onChange={(event) => {
                      setDraft((prev) => ({
                        ...prev,
                        maxPackageGalleryImages: sanitizeWholeNumberInput(
                          event.target.value,
                        ),
                      }));
                      setEditorError(null);
                    }}
                    disabled={isPlanPending}
                    required
                  />
                </label>

                {!editingIsFreeBase ? (
                  <>
                    <label className="grid gap-1.5 text-sm font-semibold">
                      Discovery boost weight
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        value={draft.discoveryBoostWeight}
                        onChange={(event) => {
                          setDraft((prev) => ({
                            ...prev,
                            discoveryBoostWeight: sanitizeWholeNumberInput(
                              event.target.value,
                            ),
                          }));
                          setEditorError(null);
                        }}
                        disabled={isPlanPending}
                        required
                      />
                    </label>

                    <label className="grid gap-1.5 text-sm font-semibold">
                      Analytics access
                      <Select
                        value={draft.analyticsLevel}
                        disabled={isPlanPending}
                        onChange={(event) =>
                          setDraft((prev) => ({
                            ...prev,
                            analyticsLevel: event.currentTarget
                              .value as ProviderSubscriptionAnalyticsLevel,
                          }))
                        }
                      >
                        <option value="basic">
                          No analytics (locked in Reports)
                        </option>
                        <option value="detailed">
                          Detailed analytics (unlocked in Reports)
                        </option>
                      </Select>
                    </label>

                    <label className="grid content-start gap-1.5 text-sm font-semibold">
                      Display order
                      <Input
                        inputMode="numeric"
                        autoComplete="off"
                        value={draft.displayOrder}
                        onChange={(event) => {
                          setDraft((prev) => ({
                            ...prev,
                            displayOrder: sanitizeWholeNumberInput(
                              event.target.value,
                            ),
                          }));
                          setEditorError(null);
                        }}
                        disabled={isPlanPending}
                        required
                      />
                      <span className="text-xs font-normal text-muted-foreground">
                        Smaller numbers appear first on the Subscription page
                        and Dashboard popup.
                      </span>
                    </label>

                    <div className="grid content-start gap-2 pt-1">
                      <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.showVerifiedBadge}
                          disabled={isPlanPending}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              showVerifiedBadge: event.target.checked,
                            }))
                          }
                          className="size-4 rounded border-input accent-primary"
                        />
                        <span>Show verified provider badge</span>
                      </label>

                      <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.isFeatured}
                          disabled={
                            isPlanPending || editingPlan?.status === "archived"
                          }
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              isFeatured: event.target.checked,
                            }))
                          }
                          className="size-4 rounded border-input accent-primary"
                        />
                        <span>Highlight as featured plan</span>
                      </label>
                    </div>

                    {draft.showVerifiedBadge ? (
                      <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">
                        Verified badge label (optional)
                        <Input
                          value={draft.badgeLabel}
                          onChange={(event) =>
                            setDraft((prev) => ({
                              ...prev,
                              badgeLabel: event.target.value,
                            }))
                          }
                          placeholder={draft.name || "e.g. Exclusive"}
                          maxLength={32}
                          disabled={isPlanPending}
                        />
                      </label>
                    ) : null}
                  </>
                ) : null}

                <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">
                  Plan change reason (audit log)
                  <Textarea
                    rows={2}
                    value={draft.internalReason}
                    onChange={(event) => {
                      setDraft((prev) => ({
                        ...prev,
                        internalReason: event.target.value,
                      }));
                      setEditorError(null);
                    }}
                    placeholder="Why this plan is being added or updated (8–500 characters)"
                    maxLength={500}
                    disabled={isPlanPending}
                    required
                  />
                </label>
              </div>

              {editorError ? (
                <p role="alert" className="text-sm font-semibold text-destructive">
                  {editorError}
                </p>
              ) : null}
            </div>

            <DialogFooter className="border-t border-border/75 bg-card px-6 py-4 sm:justify-between sm:px-7">
              <Button
                type="button"
                variant="ghost"
                disabled={isPlanPending}
                onClick={() => {
                  setEditorMode(null);
                  setEditingPlan(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isPlanPending || draft.internalReason.trim().length < 8}
              >
                {isPlanPending
                  ? "Saving…"
                  : editorMode === "create"
                    ? "Create plan"
                    : "Save plan changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Archive / Reactivate / Delete Confirmation Dialog */}
      <Dialog
        open={lifecycleModal !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isLifecyclePending) {
            setLifecycleModal(null);
          }
        }}
      >
        <DialogContent className="gap-0 overflow-hidden rounded-card border border-border bg-card p-0 shadow-modal sm:max-w-md">
          <div className="grid gap-4 px-6 pb-5 pt-6 sm:px-7">
            <DialogHeader className="gap-1.5 text-left">
              <DialogTitle className="text-xl font-extrabold tracking-tight text-foreground">
                {lifecycleModal?.action === "archive"
                  ? `Archive ${lifecycleModal.plan.name}?`
                  : lifecycleModal?.action === "reactivate"
                    ? `Reactivate ${lifecycleModal.plan.name}?`
                    : `Delete ${lifecycleModal?.plan.name}?`}
              </DialogTitle>
              <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
                {lifecycleModal?.action === "archive"
                  ? "Archiving hides this plan from new checkouts and the dashboard spotlight. Existing subscribers stay on their current plan limits until their period ends."
                  : lifecycleModal?.action === "reactivate"
                    ? "Reactivating makes this plan visible again on the provider Subscription page and dashboard spotlight."
                    : "This unused plan has no subscribers or payment records and will be permanently removed from the catalog."}
              </DialogDescription>
            </DialogHeader>

            <label className="grid gap-1.5 text-sm font-semibold">
              Audit reason
              <Textarea
                rows={2}
                value={lifecycleReason}
                onChange={(event) => {
                  setLifecycleReason(event.target.value);
                  setLifecycleError(null);
                }}
                placeholder="Explain why this plan status is changing (8–500 characters)"
                maxLength={500}
                disabled={isLifecyclePending}
              />
            </label>

            {lifecycleError ? (
              <p role="alert" className="text-sm font-semibold text-destructive">
                {lifecycleError}
              </p>
            ) : null}
          </div>

          <DialogFooter className="border-t border-border/75 bg-card px-6 py-4 sm:justify-between sm:px-7">
            <Button
              type="button"
              variant="ghost"
              disabled={isLifecyclePending}
              onClick={() => setLifecycleModal(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={
                lifecycleModal?.action === "delete" ? "destructive" : "primary"
              }
              disabled={
                isLifecyclePending || lifecycleReason.trim().length < 8
              }
              onClick={onConfirmLifecycleAction}
            >
              {isLifecyclePending
                ? "Updating…"
                : lifecycleModal?.action === "archive"
                  ? "Confirm archive"
                  : lifecycleModal?.action === "reactivate"
                    ? "Confirm reactivate"
                    : "Confirm delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
