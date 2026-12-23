"use client";

import {Eye, Search} from "lucide-react";
import {useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {refundCheckFeedback, refundInspectionFeedback, refundReviewFeedback, refundCheckFailedFeedback, RefundCheckNeedsReviewError, refundCheckScope, savedRefundPresentation, manualRefundStatusCheckAvailable, type RefundCheckFeedback} from "@/lib/admin/cancellations/admin-refund-check-presentation";

import {useAdminAutoRefresh} from "@/lib/admin/use-admin-auto-refresh";
import {adminBookingPaymentLabel, adminProviderRequestLabel} from "@/lib/admin/bookings/admin-booking-labels";
import {loadAdminCancellationQueueAction} from "@/app/admin/bookings/actions";
import {
  CursorPagination,
  DataTable,
  DetailDrawer,
  DetailFieldItem,
  DetailFieldList,
  type DataTableColumn,
} from "@/components/data";
import {feastaToast} from "@/components/feedback/toast";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {Textarea} from "@/components/ui/textarea";
import {formatPageLabel} from "@/lib/pagination";
import {cn} from "@/lib/utils";
import {
  approveCancellation,
  createCancellationActionKey,
  executeCancellationRefund,
  inspectCancellationRefund,
  rejectCancellation,
  reconcileCancellationRefund,
} from "@/lib/admin/cancellations/admin-cancellation-client";
import type {
  AdminCancellationQueue,
  AdminCancellationQueueItem,
} from "@/lib/admin/cancellations/admin-cancellation-types";
import {
  printAdminSheet,
  type PrintableAdminSection,
} from "@/lib/admin/print-admin-sheet";
import {
  describeCancellationCutoff,
  describeCancellationPolicyVersion,
} from "@/lib/provider/cancellation-cutoff-view";

type DecisionAction = "approve" | "reject" | "process" | "retry" | null;
type CancellationQueueFilter = "pending" | "resolved" | "all";

const CANCELLATIONS_PAGE_SIZE = 10;

export function countPendingCancellations(
  items: readonly AdminCancellationQueueItem[],
): number {
  return items.filter((item) => !isResolvedCancellation(item)).length;
}

export function CancellationManagementClient({
  initialQueue,
  onUpdated,
  onPendingCountChange,
  embedded = false,
  amountsVisible: controlledAmountsVisible,
  onToggleAmountsVisible,
}: {
  initialQueue: AdminCancellationQueue;
  onUpdated?: () => Promise<void>;
  onPendingCountChange?: (count: number) => void;
  embedded?: boolean;
  amountsVisible?: boolean;
  onToggleAmountsVisible?: () => void;
}) {
  const [queue, setQueue] = useState(initialQueue);
  const [localAmountsVisible, setLocalAmountsVisible] = useState(false);
  const isAmountsControlled = controlledAmountsVisible !== undefined;
  const amountsVisible = isAmountsControlled
    ? controlledAmountsVisible
    : localAmountsVisible;
  const handleToggleAmountsVisible = isAmountsControlled
    ? onToggleAmountsVisible
    : () => setLocalAmountsVisible((current) => !current);
  const [filter, setFilter] = useState<CancellationQueueFilter>(() =>
    initialQueue.items.some((item) => !isResolvedCancellation(item))
      ? "pending"
      : "all",
  );
  const [searchValue, setSearchValue] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [selected, setSelected] = useState<AdminCancellationQueueItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [action, setAction] = useState<DecisionAction>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [refundFeedback, setRefundFeedback] = useState<{scope: string; feedback: RefundCheckFeedback} | null>(null);
  const [checkingRefund, setCheckingRefund] = useState(false);
  const checkInFlight = useRef(false);
  const actionKeys = useRef(new Map<string, string>());

  const pendingCount = useMemo(
    () => countPendingCancellations(queue.items),
    [queue.items],
  );
  const resolvedCount = queue.items.length - pendingCount;

  useEffect(() => {
    onPendingCountChange?.(pendingCount);
  }, [onPendingCountChange, pendingCount]);

  const filteredItems = useMemo(() => {
    const query = searchValue.trim().toLocaleLowerCase("en-PH");
    return queue.items.filter((item) => {
      const resolved = isResolvedCancellation(item);
      if (filter === "pending" && resolved) return false;
      if (filter === "resolved" && !resolved) return false;
      if (!query) return true;
      return [
        item.bookingCode,
        item.providerName,
        item.customerName,
        item.customerEmail ?? "",
        cancellationLabel(item.cancellationStatus),
        refundStatusTitle(item),
      ]
        .join(" ")
        .toLocaleLowerCase("en-PH")
        .includes(query);
    });
  }, [filter, queue.items, searchValue]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredItems.length / CANCELLATIONS_PAGE_SIZE),
  );
  const safePageNumber = Math.min(pageNumber, totalPages);
  const visibleItems = useMemo(() => {
    const start = (safePageNumber - 1) * CANCELLATIONS_PAGE_SIZE;
    return filteredItems.slice(start, start + CANCELLATIONS_PAGE_SIZE);
  }, [filteredItems, safePageNumber]);

  useAdminAutoRefresh(async (isCurrent) => {
    const next = await loadAdminCancellationQueueAction();
    if (!isCurrent()) return;
    setQueue(next);
    setSelected(current => current ? next.items.find(item => item.cancellationRequestId === current.cancellationRequestId) ?? current : null);
  }, "cancellations", loading || checkingRefund);

  const columns = useMemo<readonly DataTableColumn<AdminCancellationQueueItem>[]>(() => [
    {
      id: "booking",
      header: "Booking",
      cell: (item) => (
        <span className="block font-semibold">{item.bookingCode}</span>
      ),
    },
    {
      id: "provider",
      header: "Provider",
      cell: (item) => (
        <span className="block max-w-[12rem] truncate font-medium" title={item.providerName}>
          {item.providerName}
        </span>
      ),
    },
    {id: "customer", header: "Customer", cell: (item) => item.customerName},
    {
      id: "status",
      header: "Cancellation",
      cell: (item) => (
        <div className="min-w-[8rem]">
          <StatusBadge
            status={item.cancellationStatus}
            label={tableCancellationLabel(item.cancellationStatus)}
          />
          {item.policyEvidenceStatus === "legacy" ? (
            <p className="mt-1 text-xs font-medium text-warning">
              Manual policy review
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "refund",
      header: "Refund",
      cell: (item) => <RefundSummary item={item} amountsVisible={amountsVisible} />,
    },
  ], [amountsVisible]);

  const refresh = async (keepSelectedId?: string, silent = false) => {
    if (!silent) {setLoading(true); setError(undefined);}
    try {
      const next = await loadAdminCancellationQueueAction();
      setQueue(next);
      if (keepSelectedId) {
        setSelected(current => next.items.find((item) => item.cancellationRequestId === keepSelectedId) ?? current);
      }
      return next;
    } catch (caught) {
      const message = errorMessage(caught, "Cancellation requests could not be loaded.");
      if (!silent) setError(message);
      throw caught;
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const openDetails = (item: AdminCancellationQueueItem) => {
    if (checkingRefund) return;
    setSelected(item);
    setRefundFeedback(null);
    setDrawerOpen(true);
  };

  const checkRefundStatus = async () => {
    if (!selected || loading || checkInFlight.current) return;
    const current = selected;
    const id = current.cancellationRequestId;
    checkInFlight.current = true;
    setCheckingRefund(true);
    setRefundFeedback(null);
    try {
      const result = current.cancellationStatus === "refund_processing" || current.cancellationStatus === "refund_completed"
        ? {validated: await reconcileCancellationRefund(id)}
        : {inspection: await inspectCancellationRefund(id)};
      let refreshed = current;
      try {
        const next = await refresh(id, true);
        refreshed = next.items.find(item => item.cancellationRequestId === id) ?? current;
        await onUpdated?.();
      } catch {
        feastaToast.error("Refund status was checked, but the latest details could not be loaded. The list will retry automatically.");
      }
      const feedback = result.validated
        ? refundCheckFeedback(result.validated, refreshed.refundAmountInCentavos)
        : refundInspectionFeedback(result.inspection!);
      setRefundFeedback({scope: refundCheckScope(refreshed), feedback});
    } catch (caught) {
      const feedback = caught instanceof RefundCheckNeedsReviewError ? refundReviewFeedback : refundCheckFailedFeedback;
      setRefundFeedback({scope: refundCheckScope(current), feedback});
      if (feedback.status === "failed") feastaToast.error(feedback.title);
    } finally {
      checkInFlight.current = false;
      setCheckingRefund(false);
    }
  };

  const runAction = async () => {
    if (!selected || !action || loading) return;
    const keyName = `${action}:${selected.cancellationRequestId}`;
    const idempotencyKey = actionKeys.current.get(keyName) ??
      createCancellationActionKey(action, selected.cancellationRequestId);
    actionKeys.current.set(keyName, idempotencyKey);
    setLoading(true);
    setError(undefined);
    try {
      if (action === "approve") {
        const result = await approveCancellation(selected.cancellationRequestId, idempotencyKey);
        feastaToast.success(result.cancellationStatus === "cancelled_no_refund"
          ? "Cancellation approved. No refund is due."
          : "Cancellation approved. The refund is ready for processing.");
      } else if (action === "reject") {
        await rejectCancellation(selected.cancellationRequestId, rejectionReason, idempotencyKey);
        feastaToast.success("Cancellation request rejected.");
      } else {
        const result = await executeCancellationRefund(selected.cancellationRequestId, idempotencyKey);
        feastaToast.success(result.status === "completed"
          ? "Refund completed."
          : "Refund submitted for processing.");
      }
      actionKeys.current.delete(keyName);
      setAction(null);
      setRejectionReason("");
      setRefundFeedback(null);
      await refresh(selected.cancellationRequestId);
      await onUpdated?.();
    } catch (caught) {
      const message = errorMessage(caught, "The cancellation action could not be completed.");
      setError(message);
      feastaToast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const normalizedReason = rejectionReason.trim().replace(/\s+/gu, " ");

  const filterOptions: ReadonlyArray<{
    id: CancellationQueueFilter;
    label: string;
    count: number;
  }> = [
    {id: "pending", label: "Needs review", count: pendingCount},
    {id: "resolved", label: "Resolved", count: resolvedCount},
    {id: "all", label: "All", count: queue.items.length},
  ];

  const emptyState = queue.items.length === 0
    ? {
        title: "No cancellations found",
        description: "Provider-service cancellation requests will appear here for Admin review.",
      }
    : filter === "pending" && !searchValue.trim()
      ? {
          title: "No cancellations need review",
          description: "All recorded cancellation requests have been resolved. Switch to Resolved or All to inspect past outcomes.",
        }
      : {
          title: "No matching cancellations",
          description: "Try a different filter or search term.",
        };

  return (
    <section className="grid min-w-0 gap-4" aria-labelledby="cancellation-queue-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="cancellation-queue-heading" className={embedded ? "text-xl font-bold" : "text-2xl font-black"}>Cancellations &amp; refunds</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Review pending decisions and view recorded cancellation and refund outcomes.
          </p>
        </div>
        {!isAmountsControlled ? (
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={() => setLocalAmountsVisible((current) => !current)}
          />
        ) : null}
      </div>

      {queue.items.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-secondary/35 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter cancellations"
          >
            {filterOptions.map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(option.id);
                    setPageNumber(1);
                  }}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-1.5 rounded-pill px-3.5 py-1.5 text-xs font-bold transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{option.label}</span>{" "}
                  <span
                    className={cn(
                      "tabular-nums",
                      active ? "text-primary-foreground/90" : "text-muted-foreground",
                    )}
                  >
                    ({option.count})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              aria-label="Search cancellations"
              placeholder="Search booking, customer, or provider"
              value={searchValue}
              onChange={(event) => {
                setSearchValue(event.target.value);
                setPageNumber(1);
              }}
              className="h-9 bg-card pl-9 text-sm"
            />
          </div>
        </div>
      ) : null}

      {queue.skippedMalformedCount > 0 ? (
        <p className="rounded-lg border border-warning bg-warning-subtle p-3 text-sm" role="status">
          {queue.skippedMalformedCount} malformed cancellation record(s) were withheld for safe review.
        </p>
      ) : null}

      <DataTable
        columns={columns}
        rows={visibleItems}
        getRowId={(item) => item.cancellationRequestId}
        caption="Provider-service cancellation queue"
        className="[&_table]:min-w-[60rem] [&_th]:px-3 [&_td]:px-3"
        loading={loading}
        error={error}
        onRetry={() => void refresh(selected?.cancellationRequestId)}
        emptyTitle={emptyState.title}
        emptyDescription={emptyState.description}
        rowActionsLabel="Details"
        rowActions={(item) => (
          <Button
            variant="ghost"
            size="compact"
            className="whitespace-nowrap"
            onClick={() => openDetails(item)}
            aria-label={isResolvedCancellation(item)
              ? `View details of cancellation for ${item.providerName}`
              : `Review cancellation for ${item.providerName}`}
          >
            <Eye aria-hidden="true" className="size-4" />
            {isResolvedCancellation(item) ? "View" : "Review"}
          </Button>
        )}
        renderMobileRow={(item) => (
          <article className="grid gap-3 rounded-card border border-border bg-card p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold">{item.providerName}</p>
                <p className="text-sm text-muted-foreground">{item.bookingCode}</p>
                {item.policyEvidenceStatus === "legacy" ? (
                  <p className="mt-1 text-xs font-medium text-warning">Manual policy review</p>
                ) : null}
              </div>
              <StatusBadge
                status={item.cancellationStatus}
                label={tableCancellationLabel(item.cancellationStatus)}
              />
            </div>
            <RefundSummary item={item} amountsVisible={amountsVisible} />
            <Button variant="secondary" size="compact" onClick={() => openDetails(item)}>
              {isResolvedCancellation(item) ? "View details" : "Review cancellation"}
            </Button>
          </article>
        )}
      />

      {filteredItems.length > 0 ? (
        <CursorPagination
          previousCursor={safePageNumber > 1 ? safePageNumber - 1 : null}
          nextCursor={safePageNumber < totalPages ? safePageNumber + 1 : null}
          onPrevious={(previousPage) => setPageNumber(previousPage)}
          onNext={(nextPage) => setPageNumber(nextPage)}
          pageLabel={formatPageLabel(safePageNumber, totalPages)}
          loading={loading}
        />
      ) : null}

      <CancellationDrawer
        item={selected}
        open={drawerOpen}
        busy={loading || checkingRefund}
        checkingRefund={checkingRefund}
        amountsVisible={amountsVisible}
        onToggleAmountsVisible={handleToggleAmountsVisible}
        feedback={selected && refundFeedback?.scope === refundCheckScope(selected) ? refundFeedback.feedback : null}
        onOpenChange={(open) => !loading && setDrawerOpen(open)}
        onCheckRefund={() => void checkRefundStatus()}
        onAction={setAction}
      />

      <ConfirmationDialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open && !loading) {
            setAction(null);
            setRejectionReason("");
          }
        }}
        title={actionTitle(action)}
        description={actionDescription(action, selected)}
        confirmLabel={actionLabel(action)}
        loadingLabel="Saving"
        loading={loading}
        destructive={action === "reject" || action === "process" || action === "retry"}
        confirmDisabled={action === "reject" && (normalizedReason.length < 5 || normalizedReason.length > 500)}
        onConfirm={runAction}
      >
        {action === "reject" ? (
          <label className="grid gap-2" htmlFor="cancellation-rejection-reason">
            <span className="text-sm font-bold">Rejection reason</span>
            <Textarea
              id="cancellation-rejection-reason"
              value={rejectionReason}
              minLength={5}
              maxLength={500}
              rows={5}
              disabled={loading}
              onChange={(event) => setRejectionReason(event.currentTarget.value)}
            />
            <span className="text-sm text-muted-foreground">5–500 characters. Your reason is saved in the activity history.</span>
          </label>
        ) : action === "approve" ? (
          <div className="rounded-lg border border-info/30 bg-info-subtle p-4 text-sm" role="note">
            The refund is calculated using the booking’s refund policy. If no refund is due, the cancellation will be completed without a refund.
          </div>
        ) : null}
      </ConfirmationDialog>
    </section>
  );
}

function CancellationDrawer({
  item,
  open,
  busy,
  checkingRefund,
  amountsVisible,
  onToggleAmountsVisible,
  feedback,
  onOpenChange,
  onCheckRefund,
  onAction,
}: {
  item: AdminCancellationQueueItem | null;
  open: boolean;
  busy: boolean;
  checkingRefund: boolean;
  amountsVisible: boolean;
  onToggleAmountsVisible?: () => void;
  feedback: RefundCheckFeedback | null;
  onOpenChange: (open: boolean) => void;
  onCheckRefund: () => void;
  onAction: (action: DecisionAction) => void;
}) {
  const footer = item ? (
    <div className="flex w-full flex-wrap justify-end gap-2">
      {item.canReject ? <Button variant="secondary" disabled={busy} onClick={() => onAction("reject")}>Reject cancellation</Button> : null}
      {item.canApprove ? <Button disabled={busy} onClick={() => onAction("approve")}>Approve cancellation</Button> : null}
      {item.canProcessRefund && item.cancellationStatus === "approved" ? <Button variant="destructive" disabled={busy} onClick={() => onAction("process")}>Process refund</Button> : null}
      {item.canRetryRefund && item.cancellationStatus === "refund_failed" ? <Button variant="destructive" disabled={busy} onClick={() => onAction("retry")}>Retry refund</Button> : null}
    </div>
  ) : undefined;

  const handlePrintCancellation = () => {
    if (!item) return;

    const statusLabel = cancellationLabel(item.cancellationStatus);
    const refundAmountLabel =
      item.refundAmountInCentavos === null
        ? "Available after approval"
        : formatCentavos(item.refundAmountInCentavos);
    const refundTitle = refundStatusTitle(item);
    const paymentLabel = item.paymentStatus
      ? adminBookingPaymentLabel(item.paymentStatus)
      : "Payment status unavailable";

    const sections: PrintableAdminSection[] = [
      {
        type: "two-col",
        left: {
          title: "Booking & Parties",
          rows: [
            {label: "Booking code", value: item.bookingCode, code: true},
            {label: "Provider", value: item.providerName},
            {label: "Customer", value: item.customerName},
            ...(item.customerEmail
              ? [{label: "Customer email", value: item.customerEmail}]
              : []),
            {
              label: "Provider service status",
              value: adminProviderRequestLabel(item.providerRequestStatus),
            },
          ],
        },
        right: {
          title: "Cancellation Details",
          rows: [
            {label: "Cancellation status", value: statusLabel},
            {
              label: "Refund policy",
              value:
                item.policyEvidenceStatus === "legacy"
                  ? "Manual review required"
                  : "Policy recorded",
            },
            {
              label: "Service status when cancelled",
              value: serviceStageLabel(item.frozenStage),
            },
            ...(item.cancellationCutoff
              ? [
                  {
                    label: "Cancellation policy version",
                    value: describeCancellationPolicyVersion(item.cancellationCutoff),
                  },
                  {
                    label: "Cancellation cutoff",
                    value: describeCancellationCutoff(item.cancellationCutoff),
                  },
                ]
              : []),
            {label: "Payment status", value: paymentLabel},
          ],
        },
      },
      {
        type: "summary-lines",
        title: "Refund Summary",
        lines: [
          {label: "Refund status", amount: refundTitle},
          {
            label: "Refund amount",
            amount: refundAmountLabel,
            highlight: true,
            dividerAbove: true,
          },
        ],
        notes: [
          ...(refundStatusMessage(item, feedback)
            ? [refundStatusMessage(item, feedback)!]
            : []),
          ...(item.policyEvidenceStatus === "legacy"
            ? [
                "Manual review required: refund policy is unavailable for this legacy request.",
              ]
            : []),
        ],
      },
      {
        type: "note",
        title: "Customer Cancellation Reason",
        body: item.customerReason,
      },
      ...(item.decisionReason
        ? [
            {
              type: "note" as const,
              title: "Admin Rejection Reason",
              body: item.decisionReason,
            },
          ]
        : []),
      {
        type: "key-value",
        title: "Support References",
        columns: 2,
        rows: [
          {
            label: "Cancellation reference",
            value: item.cancellationRequestId,
            code: true,
          },
          {
            label: "Provider service reference",
            value: item.providerRequestId,
            code: true,
          },
        ],
      },
    ];

    printAdminSheet({
      documentTitle: "Cancellation & Refund Record",
      recordTitle: `${item.bookingCode} · ${item.providerName}`,
      fileTitle: `FEASTA - Cancellation - ${item.bookingCode}`,
      reference: item.cancellationRequestId,
      statuses: [
        {
          label: statusLabel,
          tone:
            item.cancellationStatus === "refund_completed" ||
            item.cancellationStatus === "approved"
              ? "success"
              : item.cancellationStatus === "rejected" ||
                  item.cancellationStatus === "refund_failed"
                ? "danger"
                : "warning",
        },
      ],
      metrics: [
        {label: "Booking Code", value: item.bookingCode},
        {label: "Refund Amount", value: refundAmountLabel, tone: "primary"},
        {label: "Refund Status", value: refundTitle},
        {label: "Payment Status", value: paymentLabel},
      ],
      sections,
      footerText: `FEASTA Administration Copy · Cancellation (${item.bookingCode})`,
    });
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      allowFullView
      printable={Boolean(item)}
      printEyebrow="FEASTA · Admin Cancellation Record"
      onPrint={item ? handlePrintCancellation : undefined}
      backLabel="Back to Cancellations"
      title="Cancellation details"
      headerMeta={
        item ? (
          <>
            <StatusBadge
              status={item.cancellationStatus}
              label={cancellationLabel(item.cancellationStatus)}
            />
            {item.policyEvidenceStatus === "legacy" ? (
              <StatusBadge status="warning" label="Manual review required" />
            ) : null}
          </>
        ) : undefined
      }
      description="View the cancellation details and recorded refund outcome."
      footerMeta={
        onToggleAmountsVisible ? (
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={onToggleAmountsVisible}
          />
        ) : undefined
      }
      footer={footer}
    >
      {item ? (
        <div className="grid min-w-0 gap-5 @4xl:grid-cols-2 @4xl:items-start print:grid-cols-2 print:items-start">
          <div className="grid min-w-0 gap-5">
            <DetailsSection title="Booking">
              <DetailsGrid>
                <DetailField label="Booking code" value={item.bookingCode} code />
                <DetailField label="Provider" value={item.providerName} />
                <DetailField label="Customer" value={item.customerName} />
                <DetailField
                  label="Customer email"
                  value={item.customerEmail ?? "Not available"}
                />
                <DetailField
                  label="Provider service status"
                  value={adminProviderRequestLabel(item.providerRequestStatus)}
                  wide
                />
              </DetailsGrid>
            </DetailsSection>

            <DetailsSection title="Cancellation details">
              <DetailsGrid>
                <DetailField
                  label="Cancellation status"
                  value={cancellationLabel(item.cancellationStatus)}
                />
                <DetailField
                  label="Refund policy"
                  value={
                    item.policyEvidenceStatus === "legacy"
                      ? "Manual review required"
                      : "Policy recorded"
                  }
                />
                <DetailField
                  label="Service status when cancelled"
                  value={serviceStageLabel(item.frozenStage)}
                  wide
                />
                {item.cancellationCutoff ? (
                  <>
                    <DetailField
                      label="Cancellation policy version"
                      value={describeCancellationPolicyVersion(item.cancellationCutoff)}
                    />
                    <DetailField
                      label="Cancellation cutoff"
                      value={describeCancellationCutoff(item.cancellationCutoff)}
                    />
                  </>
                ) : null}
                <DetailField
                  label="Reason for cancellation"
                  value={item.customerReason}
                  wide
                  preserveWhitespace
                />
                {item.decisionReason ? (
                  <DetailField
                    label="Admin rejection reason"
                    value={item.decisionReason}
                    wide
                    preserveWhitespace
                  />
                ) : null}
              </DetailsGrid>
            </DetailsSection>
          </div>

          <div className="grid min-w-0 gap-5">
            {item.policyEvidenceStatus === "legacy" ? (
              <div
                className="rounded-2xl border border-warning bg-warning-subtle p-4"
                role="note"
              >
                <p className="font-bold text-warning">Manual review required</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  The refund policy is unavailable for this request. Automatic
                  approval is unavailable; review the booking before deciding.
                </p>
              </div>
            ) : null}

            <DetailsSection title="Refund summary">
              <DetailsGrid>
                <DetailField
                  label="Refund amount"
                  value={
                    item.refundAmountInCentavos === null
                      ? "Available after approval"
                      : amountsVisible
                        ? formatCentavos(item.refundAmountInCentavos)
                        : maskSensitiveAmount(
                            formatCentavos(item.refundAmountInCentavos),
                          )
                  }
                  numeric={item.refundAmountInCentavos !== null}
                />
                <DetailField label="Refund status" value={refundStatusTitle(item)} />
                <DetailField
                  label="Payment status"
                  value={
                    item.paymentStatus
                      ? adminBookingPaymentLabel(item.paymentStatus)
                      : "Payment status unavailable"
                  }
                  wide
                />
              </DetailsGrid>
              {refundStatusMessage(item, feedback) ? (
                <p className="border-t border-border/70 px-4 py-3 text-sm text-muted-foreground" role="status">
                  {refundStatusMessage(item, feedback)}
                </p>
              ) : null}
              {manualRefundStatusCheckAvailable(item) ? (
                <div data-print-hidden="" className="border-t border-border/70 px-4 py-3 print:hidden">
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={busy}
                    loading={checkingRefund}
                    loadingLabel="Checking refund status"
                    onClick={onCheckRefund}
                  >
                    Try status check again
                  </Button>
                </div>
              ) : null}
            </DetailsSection>

            <DetailsSection title="Support references">
              <DetailsGrid>
                <DetailField
                  label="Cancellation reference"
                  value={item.cancellationRequestId}
                  code
                  wide
                />
                <DetailField
                  label="Provider service reference"
                  value={item.providerRequestId}
                  code
                  wide
                />
              </DetailsGrid>
            </DetailsSection>
          </div>
        </div>
      ) : null}
    </DetailDrawer>
  );
}

function isResolvedCancellation(item: AdminCancellationQueueItem): boolean {
  return item.cancellationStatus === "refund_completed" ||
    item.cancellationStatus === "cancelled_no_refund" ||
    item.cancellationStatus === "rejected";
}
function cancellationLabel(status: string): string {
  const labels: Record<string, string> = {
    requested: "Cancellation requested",
    submitted: "Cancellation requested",
    awaiting_payment_resolution: "Waiting for payment result",
    under_review: "Under review",
    approved: "Cancellation approved",
    rejected: "Cancellation rejected",
    cancelled_no_refund: "Cancelled — no refund",
    refund_processing: "Cancelled",
    refund_completed: "Cancelled",
    refund_failed: "Cancelled",
  };
  return labels[status] ?? "Unknown cancellation status";
}

/** Table copy keeps refund outcomes in the Refund column. */
function tableCancellationLabel(status: string): string {
  if (status === "cancelled_no_refund") {
    return "Cancelled";
  }
  return cancellationLabel(status);
}

function RefundSummary({
  item,
  amountsVisible = false,
}: {
  item: AdminCancellationQueueItem;
  amountsVisible?: boolean;
}) {
  if (item.refundAmountInCentavos !== null) {
    const formattedRefund = formatCentavos(item.refundAmountInCentavos);
    return (
      <span className="block min-w-[7rem]">
        <span className="block font-semibold tabular-nums">
          {amountsVisible
            ? formattedRefund
            : maskSensitiveAmount(formattedRefund)}
        </span>
        <span className="text-xs text-muted-foreground">
          {refundStatusTitle(item)}
        </span>
      </span>
    );
  }
  return <span className="text-muted-foreground">{refundStatusTitle(item)}</span>;
}

function refundStatusTitle(item: AdminCancellationQueueItem): string {
  return savedRefundPresentation(item)?.title ?? (item.refundAmountInCentavos === null ? calculationLabel(item) : refundLabel(item.refundProgress));
}

function refundStatusMessage(item: AdminCancellationQueueItem, feedback: RefundCheckFeedback | null): string {
  if (feedback?.status === "failed") return feedback.title;
  return savedRefundPresentation(item)?.message ?? "";
}

function DetailsSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section data-print-card="" className="min-w-0">
      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      <div className="mt-2 overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        {children}
      </div>
    </section>
  );
}

function DetailsGrid({children}: {children: ReactNode}) {
  return (
    <DetailFieldList layout="rows" className="rounded-none border-0 px-4 py-1.5 shadow-none">
      {children}
    </DetailFieldList>
  );
}

function DetailField({
  label,
  value,
  code = false,
  numeric = false,
  wide = false,
  preserveWhitespace = false,
}: {
  label: string;
  value: ReactNode;
  code?: boolean;
  numeric?: boolean;
  wide?: boolean;
  preserveWhitespace?: boolean;
}) {
  return (
    <DetailFieldItem
      variant="row"
      label={label}
      value={value}
      code={code}
      numeric={numeric}
      wide={wide}
      preserveWhitespace={preserveWhitespace}
    />
  );
}

function actionTitle(action: DecisionAction): string {
  if (action === "approve") return "Approve this cancellation request?";
  if (action === "reject") return "Reject this cancellation request?";
  if (action === "retry") return "Retry this refund?";
  return "Process this refund?";
}

function actionLabel(action: DecisionAction): string {
  if (action === "approve") return "Approve cancellation";
  if (action === "reject") return "Reject cancellation";
  if (action === "retry") return "Retry refund";
  return "Process refund";
}

function actionDescription(action: DecisionAction, item: AdminCancellationQueueItem | null): string {
  const service = item?.providerName ?? "this Provider service";
  if (action === "approve") return `Approve cancellation of ${service}. This cancels only this provider’s service.`;
  if (action === "reject") return `Reject the request to cancel ${service}. The provider’s service remains booked.`;
  return `${action === "retry" ? "Retry" : "Process"} the saved refund for ${service}. The saved refund amount will be used.`;
}

function calculationLabel(item: AdminCancellationQueueItem): string {
  if (item.calculationStatus === "manual_review_required") return "Manual review required";
  if (item.calculationStatus === "nothing_refundable") return "No refundable amount";
  if (item.calculationStatus === "calculated") return "Refund ready for processing";
  return "Available after approval";
}

function refundLabel(status: AdminCancellationQueueItem["refundProgress"]): string {
  const labels: Record<AdminCancellationQueueItem["refundProgress"], string> = {
    none: "No refund",
    manual_review: "Manual review required",
    approved: "Approved — ready to process",
    processing: "Refund pending",
    failed_retry_pending: "Refund failed",
    failed_reconciliation_required: "Refund needs review",
    partial_completed: "Refund confirmed",
    full_completed: "Refund confirmed",
  };
  return labels[status];
}

function serviceStageLabel(stage: AdminCancellationQueueItem["frozenStage"]): string {
  if (stage === "preparation_not_started") return "Preparation had not started";
  if (stage === "preparation_started") return "Preparation had started";
  if (stage === "service_started") return "Service had started";
  return "Not recorded";
}

function formatCentavos(value: number): string {
  return new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"}).format(value / 100);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}
