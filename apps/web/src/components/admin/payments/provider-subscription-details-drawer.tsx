"use client";

import {Crown, Gift, ShieldAlert} from "lucide-react";
import {useState, useTransition} from "react";

import {
  grantAdminComplimentaryPremiumAction,
  revokeAdminPremiumSubscriptionAction,
} from "@/app/admin/payments/actions";
import {formatPaymentDate} from "@/components/admin/payments/payment-formatters";
import {DetailDrawer} from "@/components/data/detail-drawer";
import {
  DetailFieldItem,
  DetailFieldList,
} from "@/components/data/detail-field-list";
import {LoadingSkeleton} from "@/components/feedback/loading";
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
import {
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {Textarea} from "@/components/ui/textarea";
import {
  printAdminSheet,
  type PrintableAdminSection,
} from "@/lib/admin/print-admin-sheet";
import type {
  AdminSubscriberDetails,
  AdminSubscriberRow,
} from "@/lib/admin/subscriptions/admin-subscription-types";

type ProviderSubscriptionDetailsDrawerProps = {
  subscriber: AdminSubscriberRow | null;
  details: AdminSubscriberDetails | null;
  open: boolean;
  loading: boolean;
  error?: string;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
  onMutated: () => Promise<void> | void;
  amountsVisible?: boolean;
  onToggleAmountsVisible?: () => void;
};

function formatSubscriptionStatusLabel(status: AdminSubscriberRow["effectiveStatus"]): string {
  switch (status) {
    case "active":
      return "Active";
    case "grace":
      return "Grace period";
    case "lapsed":
      return "Lapsed";
  }
}

function statusBadgeTone(
  tier: AdminSubscriberRow["effectiveTier"],
  status: AdminSubscriberRow["effectiveStatus"],
): "success" | "warning" | "neutral" {
  if (tier === "premium" && status === "active") return "success";
  if (status === "grace") return "warning";
  return "neutral";
}

function formatPaymentStatusBadge(status: string): {
  label: string;
  tone: "success" | "warning" | "destructive" | "neutral";
} {
  switch (status) {
    case "paid":
      return {label: "Paid", tone: "success"};
    case "pending":
      return {label: "Pending", tone: "warning"};
    case "failed":
      return {label: "Failed", tone: "destructive"};
    case "expired":
      return {label: "Expired", tone: "neutral"};
    default:
      return {label: status, tone: "neutral"};
  }
}

function formatChannelLabel(
  paymentMethod: string | null,
  gatewayMode: string,
): string {
  const normalized = (paymentMethod ?? "").trim().toLowerCase();
  if (normalized === "gcash") return "GCash";
  if (normalized === "card") return "Card";
  if (normalized === "maya") return "Maya";
  if (gatewayMode === "sandbox_mock") return "Sandbox checkout";
  if (gatewayMode === "paymongo") return "PayMongo";
  return paymentMethod?.trim() || "Online checkout";
}

function formatPaymentPeriodRange(
  startAt: string | null,
  endAt: string | null,
): string {
  if (!startAt || !endAt) {
    return "—";
  }
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return "—";
  }
  const fmt = new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  });
  return `${fmt.format(start)} – ${fmt.format(end)}`;
}

function formatLimitUsage(count: number, max: number | null): string {
  return max === null ? `${count} / Unlimited` : `${count} / ${max}`;
}

export function ProviderSubscriptionDetailsDrawer({
  subscriber,
  details,
  open,
  loading,
  error,
  onOpenChange,
  onRetry,
  onMutated,
  amountsVisible = false,
  onToggleAmountsVisible,
}: ProviderSubscriptionDetailsDrawerProps) {
  const activeSubscriber = details?.subscriber ?? subscriber;
  const catalog = details?.catalog ?? null;
  const maskAmount = (value: string) =>
    amountsVisible ? value : maskSensitiveAmount(value);

  const [grantOpen, setGrantOpen] = useState(false);
  const [grantPlanId, setGrantPlanId] = useState("");
  const [grantDays, setGrantDays] = useState("");
  const [grantReason, setGrantReason] = useState("");
  const [grantError, setGrantError] = useState<string | null>(null);

  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [isMutating, startTransition] = useTransition();

  const activePaidPlanOptions = (catalog?.availablePlans ?? []).filter(
    (plan) => plan.kind === "paid" && plan.status === "active",
  );
  const defaultGrantPlan =
    activePaidPlanOptions.find((plan) => plan.isFeatured) ??
    activePaidPlanOptions[0] ??
    null;

  const openGrantDialog = () => {
    setGrantPlanId(defaultGrantPlan?.planId ?? "");
    setGrantDays(catalog ? String(catalog.billingPeriodDays) : "");
    setGrantReason("");
    setGrantError(null);
    setGrantOpen(true);
  };

  const openRevokeDialog = () => {
    setRevokeReason("");
    setRevokeError(null);
    setRevokeOpen(true);
  };

  const submitGrant = () => {
    if (!activeSubscriber) return;
    setGrantError(null);

    const parsedDays = Number(grantDays.trim());
    if (
      !Number.isSafeInteger(parsedDays) ||
      parsedDays < 1 ||
      parsedDays > 365
    ) {
      setGrantError("Enter a whole number of days between 1 and 365.");
      return;
    }

    const trimmedReason = grantReason.trim();
    if (trimmedReason.length < 8 || trimmedReason.length > 500) {
      setGrantError("Audit reason must be between 8 and 500 characters.");
      return;
    }

    const selectedPlanName =
      activePaidPlanOptions.find((plan) => plan.planId === grantPlanId)?.name ??
      "Premium";

    startTransition(async () => {
      try {
        await grantAdminComplimentaryPremiumAction({
          providerId: activeSubscriber.providerId,
          ...(grantPlanId ? {planId: grantPlanId} : {}),
          days: parsedDays,
          reason: trimmedReason,
        });
        setGrantOpen(false);
        setFeedback(
          `Granted ${parsedDays} complimentary ${selectedPlanName} day${parsedDays === 1 ? "" : "s"} with ₱0.00 treasury impact.`,
        );
        await onMutated();
      } catch (mutationError) {
        setGrantError(
          mutationError instanceof Error
            ? mutationError.message
            : `Could not grant complimentary ${selectedPlanName} days.`,
        );
      }
    });
  };

  const submitRevoke = () => {
    if (!activeSubscriber) return;
    setRevokeError(null);

    const trimmedReason = revokeReason.trim();
    if (trimmedReason.length < 8 || trimmedReason.length > 500) {
      setRevokeError("Audit reason must be between 8 and 500 characters.");
      return;
    }

    startTransition(async () => {
      try {
        await revokeAdminPremiumSubscriptionAction({
          providerId: activeSubscriber.providerId,
          reason: trimmedReason,
        });
        setRevokeOpen(false);
        setFeedback(
          "Revoked Premium access immediately. Collected subscription funds remain unchanged.",
        );
        await onMutated();
      } catch (mutationError) {
        setRevokeError(
          mutationError instanceof Error
            ? mutationError.message
            : "Could not revoke Premium access.",
        );
      }
    });
  };

  const handlePrintSubscriber = () => {
    if (!activeSubscriber) return;

    const tierLabel =
      activeSubscriber.planName ??
      (activeSubscriber.effectiveTier === "premium" ? "Premium" : "Basic");
    const statusLabel = formatSubscriptionStatusLabel(
      activeSubscriber.effectiveStatus,
    );

    const statusRows = [
      {label: "Effective tier", value: tierLabel},
      {label: "Effective status", value: statusLabel},
      {
        label: "Period start",
        value: activeSubscriber.currentPeriodStartAt
          ? formatPaymentDate(activeSubscriber.currentPeriodStartAt)
          : "—",
        numeric: true,
      },
      {
        label: "Period end",
        value: activeSubscriber.currentPeriodEndAt
          ? formatPaymentDate(activeSubscriber.currentPeriodEndAt)
          : "—",
        numeric: true,
      },
      {
        label: "Published packages",
        value: formatLimitUsage(
          activeSubscriber.publishedPackageCount,
          activeSubscriber.maxPublishedPackages,
        ),
        numeric: true,
      },
      {
        label: "Gallery image cap",
        value: `${activeSubscriber.maxPackageGalleryImages} images / package`,
        numeric: true,
      },
      {
        label: "Discovery boost",
        value: String(activeSubscriber.discoveryBoostWeight),
        numeric: true,
      },
      {
        label: "Intro rate used",
        value: activeSubscriber.introUsed ? "Yes" : "No",
      },
      {
        label: "Provider email",
        value: activeSubscriber.providerEmail ?? "Not provided",
      },
      {
        label: "Provider reference",
        value: activeSubscriber.providerId,
        code: true,
      },
    ];

    const sections: PrintableAdminSection[] = [];

    if (catalog) {
      sections.push({
        type: "two-col",
        left: {
          title: "Subscription Status & Limits",
          rows: statusRows,
        },
        right: {
          title: "Current Plan Terms",
          rows: [
            {
              label: "Billing cycle",
              value: `${catalog.billingPeriodDays} day${catalog.billingPeriodDays === 1 ? "" : "s"}`,
              numeric: true,
            },
            {
              label: "Premium regular rate",
              value: catalog.formattedPremiumPrice,
              numeric: true,
            },
            {
              label: "Premium intro rate",
              value: catalog.formattedPremiumIntroPrice,
              numeric: true,
            },
            {
              label: "Grace period",
              value: `${catalog.gracePeriodDays} day${catalog.gracePeriodDays === 1 ? "" : "s"}`,
              numeric: true,
            },
            {
              label: "Cancel at period end",
              value: activeSubscriber.cancelAtPeriodEnd ? "Yes" : "No",
            },
          ],
        },
      });
    } else {
      sections.push({
        type: "key-value",
        title: "Subscription Status & Limits",
        columns: 2,
        rows: statusRows,
      });
    }

    if (activeSubscriber.lastAdminOverrideAction) {
      const actionText =
        activeSubscriber.lastAdminOverrideAction === "complimentary_grant"
          ? "Complimentary Premium granted"
          : "Premium revoked by admin";
      const meta = activeSubscriber.lastAdminOverrideAt
        ? `${actionText} · ${formatPaymentDate(activeSubscriber.lastAdminOverrideAt)}`
        : actionText;
      sections.push({
        type: "note",
        title: "Latest Admin Support Override",
        meta,
        body:
          activeSubscriber.lastAdminOverrideReason ||
          "Recorded without additional remarks.",
      });
    }

    const paymentsList = details?.payments ?? [];
    sections.push({
      type: "table",
      title: `Provider Subscription Payments (${paymentsList.length.toLocaleString("en-PH")})`,
      columns: [
        {key: "date", header: "Date", nowrap: true},
        {key: "amount", header: "Amount", align: "right"},
        {key: "rate", header: "Rate"},
        {key: "channel", header: "Channel"},
        {key: "period", header: "Billing Period", nowrap: true},
        {key: "status", header: "Status"},
        {key: "reference", header: "Reference", code: true},
      ],
      rows: paymentsList.map((payment) => ({
        date:
          payment.paidAt ?? payment.createdAt
            ? formatPaymentDate(payment.paidAt ?? payment.createdAt ?? "")
            : "—",
        amount: payment.formattedAmount,
        rate: payment.usingIntro ? "Intro" : "Regular",
        channel: formatChannelLabel(payment.paymentMethod, payment.gatewayMode),
        period: formatPaymentPeriodRange(
          payment.periodStartAt,
          payment.periodEndAt,
        ),
        status: formatPaymentStatusBadge(payment.status).label,
        reference: payment.paymentId,
      })),
      emptyMessage:
        "No subscription checkout payments recorded for this provider.",
    });

    printAdminSheet({
      documentTitle: "Provider Subscription Record",
      recordTitle: activeSubscriber.providerName,
      fileTitle: `FEASTA - Subscription - ${activeSubscriber.providerName}`,
      reference: activeSubscriber.providerId,
      statuses: [
        {
          label: tierLabel,
          tone:
            activeSubscriber.effectiveTier === "premium" ? "success" : "neutral",
        },
        {
          label: statusLabel,
          tone:
            activeSubscriber.effectiveTier === "premium" &&
            activeSubscriber.effectiveStatus === "active"
              ? "success"
              : activeSubscriber.effectiveStatus === "grace"
                ? "warning"
                : "neutral",
        },
        ...(activeSubscriber.cancelAtPeriodEnd
          ? [{label: "Cancels at period end", tone: "warning" as const}]
          : []),
      ],
      metrics: [
        {
          label: "Total Paid",
          value: activeSubscriber.formattedTotalPaid,
          sublabel: `${activeSubscriber.paymentCount} completed payment${activeSubscriber.paymentCount === 1 ? "" : "s"}`,
          tone: "primary",
        },
        {
          label: "Effective Tier",
          value: tierLabel,
          tone:
            activeSubscriber.effectiveTier === "premium" ? "success" : "default",
        },
        {
          label: "Effective Status",
          value: statusLabel,
        },
        {
          label: "Period End",
          value: activeSubscriber.currentPeriodEndAt
            ? formatPaymentDate(activeSubscriber.currentPeriodEndAt)
            : "—",
        },
      ],
      sections,
      footerText: `FEASTA Administration Copy · Provider Subscription (${activeSubscriber.providerName})`,
    });
  };

  return (
    <>
      <DetailDrawer
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setFeedback(null);
          }
          onOpenChange(nextOpen);
        }}
        allowFullView
        printable={Boolean(activeSubscriber)}
        printEyebrow="FEASTA · Admin Subscription Record"
        onPrint={activeSubscriber ? handlePrintSubscriber : undefined}
        backLabel="Back to Provider Subscriptions"
        title={activeSubscriber?.providerName ?? "Subscriber details"}
        description={
          activeSubscriber
            ? `Provider ID: ${activeSubscriber.providerId}`
            : "Provider subscription entitlement and billing history"
        }
        headerMeta={
          activeSubscriber ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  activeSubscriber.effectiveTier === "premium"
                    ? "success"
                    : "neutral"
                }
                size="compact"
              >
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  {activeSubscriber.effectiveTier === "premium" ? (
                    <Crown aria-hidden="true" className="size-3.5 shrink-0" />
                  ) : null}
                  <span>
                    {activeSubscriber.planName ??
                      (activeSubscriber.effectiveTier === "premium"
                        ? "Premium"
                        : "Basic")}
                  </span>
                </span>
              </Badge>
              <Badge
                tone={statusBadgeTone(
                  activeSubscriber.effectiveTier,
                  activeSubscriber.effectiveStatus,
                )}
                size="compact"
              >
                {formatSubscriptionStatusLabel(activeSubscriber.effectiveStatus)}
              </Badge>
              {activeSubscriber.cancelAtPeriodEnd ? (
                <Badge tone="warning" size="compact">
                  Cancels at period end
                </Badge>
              ) : null}
            </div>
          ) : undefined
        }
        footerMeta={
          onToggleAmountsVisible ? (
            <SensitiveAmountsToggleButton
              visible={amountsVisible}
              onToggle={onToggleAmountsVisible}
            />
          ) : undefined
        }
        footer={
          <Button
            type="button"
            variant="secondary"
            size="compact"
            className="w-full sm:w-auto"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        }
      >
        <div className="grid min-w-0 gap-5">
          {feedback ? (
            <p
              role="status"
              data-print-hidden=""
              className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-semibold text-success print:hidden"
            >
              {feedback}
            </p>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="grid gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle p-4"
            >
              <p className="text-sm font-semibold text-destructive">{error}</p>
              <div>
                <Button
                  type="button"
                  size="compact"
                  variant="secondary"
                  onClick={onRetry}
                >
                  Retry
                </Button>
              </div>
            </div>
          ) : null}

          {loading && !activeSubscriber ? (
            <LoadingSkeleton
              className="h-32 w-full rounded-xl"
              label="Loading subscriber details"
            />
          ) : activeSubscriber ? (
            <>
              <div className="grid min-w-0 gap-5 @4xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] @4xl:items-start print:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] print:items-start">
                <section
                  data-print-card=""
                  className="overflow-hidden rounded-2xl border border-border bg-card shadow-card"
                  aria-labelledby="subscriber-status-heading"
                >
                  <div className="border-b border-border/70 bg-primary-tint/35 px-5 py-4 sm:px-6">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3
                          id="subscriber-status-heading"
                          className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                          Subscription status &amp; limits
                        </h3>
                        <p className="mt-1.5 text-2xl font-black tracking-tight tabular-nums text-primary-strong">
                          {maskAmount(activeSubscriber.formattedTotalPaid)}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {activeSubscriber.paymentCount} completed payment
                          {activeSubscriber.paymentCount === 1 ? "" : "s"}
                          {activeSubscriber.providerEmail
                            ? ` · ${activeSubscriber.providerEmail}`
                            : ""}
                        </p>
                      </div>
                    </div>
                  </div>

                  <dl className="grid gap-4 border-b border-border/70 bg-muted/15 px-5 py-3.5 sm:px-6 @lg:grid-cols-3 print:grid-cols-3">
                    <div className="grid content-start gap-1">
                      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Effective tier
                      </dt>
                      <dd className="text-sm font-bold text-foreground">
                        {activeSubscriber.planName ??
                          (activeSubscriber.effectiveTier === "premium"
                            ? "Premium"
                            : "Basic")}
                      </dd>
                    </div>
                    <div className="grid content-start gap-1">
                      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Effective status
                      </dt>
                      <dd className="text-sm font-bold text-foreground">
                        {formatSubscriptionStatusLabel(
                          activeSubscriber.effectiveStatus,
                        )}
                      </dd>
                    </div>
                    <div className="grid content-start gap-1">
                      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Period end
                      </dt>
                      <dd className="text-sm font-bold tabular-nums text-foreground">
                        {activeSubscriber.currentPeriodEndAt
                          ? formatPaymentDate(
                              activeSubscriber.currentPeriodEndAt,
                            )
                          : "—"}
                      </dd>
                    </div>
                  </dl>

                  <div className="px-5 py-2 sm:px-6">
                    <DetailFieldList layout="rows">
                      <DetailFieldItem
                        variant="row"
                        label="Period start"
                        value={
                          activeSubscriber.currentPeriodStartAt
                            ? formatPaymentDate(
                                activeSubscriber.currentPeriodStartAt,
                              )
                            : "—"
                        }
                        numeric
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Published packages"
                        value={formatLimitUsage(
                          activeSubscriber.publishedPackageCount,
                          activeSubscriber.maxPublishedPackages,
                        )}
                        numeric
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Gallery image cap"
                        value={`${activeSubscriber.maxPackageGalleryImages} images / package`}
                        numeric
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Discovery boost"
                        value={String(activeSubscriber.discoveryBoostWeight)}
                        numeric
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Intro rate used"
                        value={activeSubscriber.introUsed ? "Yes" : "No"}
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Total paid"
                        value={`${maskAmount(activeSubscriber.formattedTotalPaid)} (${activeSubscriber.paymentCount} payment${activeSubscriber.paymentCount === 1 ? "" : "s"})`}
                        numeric
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Provider reference"
                        value={activeSubscriber.providerId}
                        code
                      />
                    </DetailFieldList>
                  </div>
                </section>

                <div className="grid min-w-0 gap-5">
                  <section
                    data-print-hidden=""
                    className="grid gap-3 rounded-2xl border border-border bg-card p-5 shadow-card print:hidden"
                  >
                    <div>
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Admin support actions
                      </h3>
                      <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                        Every manual override writes an immutable audit log
                        entry, notifies the provider, and has ₱0.00 cash impact
                        on the subscription treasury wallet.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="compact"
                        variant="secondary"
                        disabled={isMutating}
                        onClick={openGrantDialog}
                      >
                        <Gift aria-hidden="true" className="size-4" />
                        Grant / extend complimentary Premium
                      </Button>

                      {activeSubscriber.premiumFeaturesActive ? (
                        <Button
                          type="button"
                          size="compact"
                          variant="destructive"
                          disabled={isMutating}
                          onClick={openRevokeDialog}
                        >
                          <ShieldAlert aria-hidden="true" className="size-4" />
                          Revoke Premium immediately
                        </Button>
                      ) : null}
                    </div>
                  </section>

                  {activeSubscriber.lastAdminOverrideAction ? (
                    <section
                      data-print-card=""
                      className="grid gap-2 rounded-2xl border border-border bg-card p-5 shadow-card"
                    >
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Latest admin support override
                      </h3>
                      <p className="text-sm text-foreground">
                        <strong>
                          {activeSubscriber.lastAdminOverrideAction ===
                          "complimentary_grant"
                            ? "Complimentary Premium granted"
                            : "Premium revoked by admin"}
                        </strong>
                        {activeSubscriber.lastAdminOverrideAt
                          ? ` · ${formatPaymentDate(activeSubscriber.lastAdminOverrideAt)}`
                          : ""}
                      </p>
                      {activeSubscriber.lastAdminOverrideReason ? (
                        <p className="text-sm text-muted-foreground">
                          Reason: {activeSubscriber.lastAdminOverrideReason}
                        </p>
                      ) : null}
                    </section>
                  ) : null}

                  {catalog ? (
                    <section
                      data-print-card=""
                      className="grid gap-2 rounded-2xl border border-border bg-card p-5 shadow-card"
                    >
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Current plan terms
                      </h3>
                      <DetailFieldList layout="rows">
                        <DetailFieldItem
                          variant="row"
                          label="Billing cycle"
                          value={`${catalog.billingPeriodDays} day${catalog.billingPeriodDays === 1 ? "" : "s"}`}
                          numeric
                        />
                        <DetailFieldItem
                          variant="row"
                          label="Premium regular rate"
                          value={catalog.formattedPremiumPrice}
                          numeric
                        />
                        <DetailFieldItem
                          variant="row"
                          label="Premium intro rate"
                          value={catalog.formattedPremiumIntroPrice}
                          numeric
                        />
                        <DetailFieldItem
                          variant="row"
                          label="Grace period"
                          value={`${catalog.gracePeriodDays} day${catalog.gracePeriodDays === 1 ? "" : "s"}`}
                          numeric
                        />
                      </DetailFieldList>
                    </section>
                  ) : null}
                </div>
              </div>

              <section
                data-print-card=""
                className="grid min-w-0 gap-3.5 rounded-2xl border border-border bg-card p-5 shadow-card"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Provider subscription payments
                  </h3>
                  <span className="rounded-pill bg-secondary px-2.5 py-0.5 text-xs font-bold tabular-nums text-muted-foreground">
                    {details?.payments.length ?? 0}
                  </span>
                </div>
                {loading ? (
                  <LoadingSkeleton
                    className="h-24 w-full rounded-xl"
                    label="Loading subscription payments"
                  />
                ) : !details || details.payments.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border bg-muted/15 px-4 py-4 text-center text-sm text-muted-foreground">
                    No subscription checkout payments recorded for this provider.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border/80">
                    <table className="w-full min-w-[34rem] border-collapse text-left text-xs">
                      <thead className="border-b border-border bg-muted/35 text-foreground">
                        <tr>
                          <th scope="col" className="px-3.5 py-2.5 font-bold">
                            Date
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 font-bold">
                            Amount
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 font-bold">
                            Channel
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 font-bold">
                            Billing period
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 font-bold">
                            Status
                          </th>
                          <th scope="col" className="px-3.5 py-2.5 font-bold">
                            Reference
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {details.payments.map((payment) => {
                          const badge = formatPaymentStatusBadge(payment.status);
                          return (
                            <tr key={payment.paymentId}>
                              <td className="whitespace-nowrap px-3.5 py-2.5 tabular-nums text-muted-foreground">
                                {payment.paidAt ?? payment.createdAt
                                  ? formatPaymentDate(
                                      payment.paidAt ?? payment.createdAt ?? "",
                                    )
                                  : "—"}
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 font-bold tabular-nums text-primary-strong">
                                {maskAmount(payment.formattedAmount)}
                                <span className="ml-1.5 font-normal text-muted-foreground">
                                  ({payment.usingIntro ? "Intro" : "Regular"})
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 text-foreground">
                                {formatChannelLabel(
                                  payment.paymentMethod,
                                  payment.gatewayMode,
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5 tabular-nums text-muted-foreground">
                                {formatPaymentPeriodRange(
                                  payment.periodStartAt,
                                  payment.periodEndAt,
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3.5 py-2.5">
                                <Badge tone={badge.tone} size="compact">
                                  {badge.label}
                                </Badge>
                              </td>
                              <td className="break-all px-3.5 py-2.5 font-mono text-muted-foreground">
                                {payment.paymentId}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          ) : null}
        </div>
      </DetailDrawer>

      <Dialog open={grantOpen} onOpenChange={setGrantOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Grant complimentary Premium days</DialogTitle>
            <DialogDescription>
              Extend or activate Premium access for{" "}
              <strong>{activeSubscriber?.providerName}</strong>. Active periods
              extend from their current end date so no paid time is lost.
            </DialogDescription>
          </DialogHeader>

          <div
            role="status"
            className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground"
          >
            Treasury impact: <strong>₱0.00</strong> — complimentary days never
            credit the subscription wallet or inflate revenue reports.
          </div>

          {grantError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {grantError}
            </p>
          ) : null}

          <div className="grid gap-4">
            {activePaidPlanOptions.length > 0 ? (
              <div className="grid gap-1.5">
                <label
                  htmlFor="admin-sub-grant-plan"
                  className="text-sm font-semibold"
                >
                  Subscription plan
                </label>
                <Select
                  id="admin-sub-grant-plan"
                  value={grantPlanId}
                  disabled={isMutating}
                  onChange={(event) => setGrantPlanId(event.currentTarget.value)}
                >
                  {activePaidPlanOptions.map((plan) => (
                    <option key={plan.planId} value={plan.planId}>
                      {plan.name} ({plan.formattedPrice})
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}

            <div className="grid gap-1.5">
              <label
                htmlFor="admin-sub-grant-days"
                className="text-sm font-semibold"
              >
                Complimentary days (1–365)
              </label>
              <Input
                id="admin-sub-grant-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                value={grantDays}
                disabled={isMutating}
                onChange={(event) => setGrantDays(event.target.value)}
                placeholder="Enter number of days"
              />
              {catalog ? (
                <p className="text-xs text-muted-foreground">
                  Current admin-configured billing cycle:{" "}
                  {catalog.billingPeriodDays} day
                  {catalog.billingPeriodDays === 1 ? "" : "s"}.
                </p>
              ) : null}
            </div>

            <div className="grid gap-1.5">
              <label
                htmlFor="admin-sub-grant-reason"
                className="text-sm font-semibold"
              >
                Audit reason (required)
              </label>
              <Textarea
                id="admin-sub-grant-reason"
                rows={3}
                value={grantReason}
                disabled={isMutating}
                onChange={(event) => setGrantReason(event.target.value)}
                placeholder="Document why complimentary Premium access is being granted (min 8 characters)"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={isMutating}
              onClick={() => setGrantOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isMutating}
              onClick={submitGrant}
            >
              {isMutating ? "Saving..." : "Confirm complimentary grant"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revokeOpen} onOpenChange={setRevokeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke Premium subscription immediately</DialogTitle>
            <DialogDescription>
              This immediately moves{" "}
              <strong>{activeSubscriber?.providerName}</strong> back to Basic
              plan limits and removes Premium badge &amp; discovery boost.
            </DialogDescription>
          </DialogHeader>

          <div
            role="status"
            className="rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-muted-foreground"
          >
            Already-collected subscription funds in FEASTA&apos;s subscription
            wallet are preserved unchanged. This action is logged in admin
            audit logs.
          </div>

          {revokeError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {revokeError}
            </p>
          ) : null}

          <div className="grid gap-1.5">
            <label
              htmlFor="admin-sub-revoke-reason"
              className="text-sm font-semibold"
            >
              Audit reason (required)
            </label>
            <Textarea
              id="admin-sub-revoke-reason"
              rows={3}
              value={revokeReason}
              disabled={isMutating}
              onChange={(event) => setRevokeReason(event.target.value)}
              placeholder="Document why Premium access is being revoked (min 8 characters)"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={isMutating}
              onClick={() => setRevokeOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isMutating}
              onClick={submitRevoke}
            >
              {isMutating ? "Revoking..." : "Revoke Premium now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
