"use client";

import {
  ArrowUpRight,
  Crown,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import {useCallback, useMemo, useRef, useState, useTransition} from "react";

import {
  loadAdminSubscriberDetailsAction,
  reconcileUncreditedSubscriptionPaymentsAction,
} from "@/app/admin/payments/actions";
import {
  AdminWalletWithdrawDialog,
  type AdminWalletWithdrawCopy,
} from "@/components/admin/payments/admin-wallet-withdraw-dialog";
import {
  paginateBoardRows,
} from "@/components/admin/payments/board-table-pagination";
import {
  formatPaymentTableDateParts,
  paymentReferenceLabel,
} from "@/components/admin/payments/payment-formatters";
import {ProviderSubscriptionDetailsDrawer} from "@/components/admin/payments/provider-subscription-details-drawer";
import {CursorPagination} from "@/components/data/cursor-pagination";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {SensitiveAmount} from "@/components/ui/sensitive-amount";
import {requestCompanySubscriptionWithdrawal} from "@/lib/admin/payments/admin-payment-client";
import type {
  AdminSubscriberDetails,
  AdminSubscriberRow,
  AdminSubscriptionsBoard,
} from "@/lib/admin/subscriptions/admin-subscription-types";
import {cn} from "@/lib/utils";

type SubSectionId = "subscribers" | "payments" | "withdrawals";

const SUBSCRIPTION_WITHDRAW_COPY: AdminWalletWithdrawCopy = {
  idPrefix: "subscription",
  title: "Withdraw provider subscription funds",
  successTitle: "Subscription withdrawal recorded",
  description:
    "Simulated cash-out from FEASTA's dedicated provider subscription wallet. Destination details are used once and stored only in masked form.",
  successDescription:
    "This was a simulated payout. Available provider subscription funds were deducted without affecting booking service fees.",
  emptyBalanceError:
    "There are no available provider subscription funds to withdraw.",
  exceedsBalanceError:
    "Withdrawal amount cannot exceed available provider subscription funds.",
  genericFailureError:
    "The subscription withdrawal could not be completed.",
  withdrawAllAriaLabel: "Withdraw all available provider subscription funds",
  customAmountAriaLabel:
    "Custom provider subscription withdrawal amount in pesos",
};

type ProviderSubscriptionsBoardProps = {
  board: AdminSubscriptionsBoard;
  loading: boolean;
  error?: string;
  embedded?: boolean;
  onRefresh: () => void;
};

function statusLabel(status: AdminSubscriberRow["effectiveStatus"]): string {
  switch (status) {
    case "active":
      return "Active";
    case "grace":
      return "Grace period";
    case "lapsed":
      return "Lapsed";
  }
}

function formatSubscriptionPaymentChannel(
  paymentMethod: string | null,
  gatewayMode: string,
): string {
  const method = paymentMethod?.trim().toLowerCase() ?? "";
  if (method === "gcash") return "GCash";
  if (method === "card") return "Card";
  if (method === "maya") return "Maya";
  if (gatewayMode === "sandbox_mock") return "Sandbox checkout";
  if (gatewayMode === "paymongo") return "PayMongo";
  return "Online checkout";
}

function paymentStatusBadge(status: string): {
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

function TableDateTime({value}: {value: string | null | undefined}) {
  if (!value) {
    return <span className="text-muted-foreground">—</span>;
  }

  const parts = formatPaymentTableDateParts(value);
  if (!parts) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <time dateTime={value} className="block whitespace-nowrap text-sm tabular-nums">
      <span className="block font-medium text-foreground">{parts.date}</span>
      <span className="block text-xs text-muted-foreground">{parts.time}</span>
    </time>
  );
}

export function ProviderSubscriptionsBoard({
  board,
  loading,
  error,
  embedded = false,
  onRefresh,
}: ProviderSubscriptionsBoardProps) {
  const [section, setSection] = useState<SubSectionId>("subscribers");
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  const [subscriberSearch, setSubscriberSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [subscriberPage, setSubscriberPage] = useState(0);

  const [paymentSearch, setPaymentSearch] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<string>("all");
  const [paymentPage, setPaymentPage] = useState(0);

  const [withdrawalPage, setWithdrawalPage] = useState(0);

  const [selectedSubscriber, setSelectedSubscriber] =
    useState<AdminSubscriberRow | null>(null);
  const [subscriberDetails, setSubscriberDetails] =
    useState<AdminSubscriberDetails | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | undefined>();
  const detailsRequestId = useRef(0);

  const [reconcileNotice, setReconcileNotice] = useState<string | null>(null);
  const [reconcileError, setReconcileError] = useState<string | null>(null);
  const [isReconciling, startReconciling] = useTransition();

  const loadSubscriberDetails = useCallback((providerId: string) => {
    const requestId = ++detailsRequestId.current;
    setDetailsLoading(true);
    setDetailsError(undefined);

    void loadAdminSubscriberDetailsAction(providerId)
      .then((result) => {
        if (detailsRequestId.current !== requestId) return;
        setSubscriberDetails(result);
        setSelectedSubscriber(result.subscriber);
      })
      .catch((loadError: unknown) => {
        if (detailsRequestId.current !== requestId) return;
        setDetailsError(
          loadError instanceof Error
            ? loadError.message
            : "Subscriber details could not be loaded.",
        );
      })
      .finally(() => {
        if (detailsRequestId.current === requestId) {
          setDetailsLoading(false);
        }
      });
  }, []);

  const openSubscriberDrawer = useCallback(
    (subscriber: AdminSubscriberRow) => {
      setSelectedSubscriber(subscriber);
      setSubscriberDetails(null);
      setDrawerOpen(true);
      loadSubscriberDetails(subscriber.providerId);
    },
    [loadSubscriberDetails],
  );

  const openSubscriberById = useCallback(
    (providerId: string) => {
      const existing =
        board.subscribers.find((row) => row.providerId === providerId) ?? null;
      setSelectedSubscriber(existing);
      setSubscriberDetails(null);
      setDrawerOpen(true);
      loadSubscriberDetails(providerId);
    },
    [board.subscribers, loadSubscriberDetails],
  );

  const handleDrawerOpenChange = useCallback((nextOpen: boolean) => {
    setDrawerOpen(nextOpen);
    if (!nextOpen) {
      detailsRequestId.current += 1;
      setDetailsLoading(false);
      setDetailsError(undefined);
      setSubscriberDetails(null);
      setSelectedSubscriber(null);
    }
  }, []);

  const handleReconcile = () => {
    setReconcileNotice(null);
    setReconcileError(null);
    startReconciling(async () => {
      try {
        const result = await reconcileUncreditedSubscriptionPaymentsAction();
        if (result.creditedCount > 0) {
          setReconcileNotice(
            `Synced ${result.creditedCount} historical paid checkout${result.creditedCount === 1 ? "" : "s"} (${result.formattedCreditedAmount}) into the subscription wallet.`,
          );
        } else {
          setReconcileNotice("All paid subscription checkouts are already synced.");
        }
        onRefresh();
      } catch (err) {
        setReconcileError(
          err instanceof Error
            ? err.message
            : "Could not sync uncredited subscription checkouts.",
        );
      }
    });
  };

  const filteredSubscribers = useMemo(() => {
    const query = subscriberSearch.trim().toLowerCase();
    return board.subscribers.filter((row) => {
      if (tierFilter !== "all" && row.effectiveTier !== tierFilter) {
        return false;
      }
      if (statusFilter !== "all" && row.effectiveStatus !== statusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        row.providerName.toLowerCase().includes(query) ||
        row.providerId.toLowerCase().includes(query) ||
        (row.providerEmail?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [board.subscribers, statusFilter, subscriberSearch, tierFilter]);

  const filteredPayments = useMemo(() => {
    const query = paymentSearch.trim().toLowerCase();
    return board.payments.filter((row) => {
      if (paymentStatusFilter !== "all" && row.status !== paymentStatusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        row.providerName.toLowerCase().includes(query) ||
        row.paymentId.toLowerCase().includes(query) ||
        row.providerId.toLowerCase().includes(query)
      );
    });
  }, [board.payments, paymentSearch, paymentStatusFilter]);

  const subscriberPagination = paginateBoardRows(
    filteredSubscribers,
    subscriberPage,
  );
  const paymentPagination = paginateBoardRows(filteredPayments, paymentPage);
  const withdrawalPagination = paginateBoardRows(
    board.withdrawals,
    withdrawalPage,
  );

  const busy = loading || isReconciling;

  return (
    <section
      className={cn(
        "min-w-0",
        embedded
          ? "grid gap-5"
          : "grid gap-5 rounded-card border border-border bg-card p-4 shadow-card sm:p-5",
      )}
      aria-labelledby="provider-subscriptions-board-heading"
      aria-busy={busy}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="provider-subscriptions-board-heading"
            className="text-lg font-black tracking-tight"
          >
            Provider subscriptions
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
            100% of provider Premium subscription revenue settles to FEASTA&apos;s
            dedicated subscription wallet (separate from booking service fees).
            Current admin catalog: Premium{" "}
            <strong className="font-semibold text-foreground">
              {board.catalog.formattedPremiumPrice}
            </strong>{" "}
            per {board.catalog.billingPeriodDays} day
            {board.catalog.billingPeriodDays === 1 ? "" : "s"}
            {board.catalog.premiumIntroPriceInCentavos <
            board.catalog.premiumPriceInCentavos
              ? ` (first-cycle intro ${board.catalog.formattedPremiumIntroPrice})`
              : ""}
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" size="compact">
            <Link href="/admin/file-maintenance">
              <SlidersHorizontal aria-hidden="true" className="size-4" />
              Manage plan settings
            </Link>
          </Button>
          <Button asChild variant="secondary" size="compact">
            <Link href="/admin/reports?tab=subscriptions">
              Subscription reports
              <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={busy}
            onClick={onRefresh}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn(
                "size-4",
                loading && "animate-spin motion-reduce:animate-none",
              )}
            />
            {loading ? "Refreshing..." : "Refresh"}
          </Button>
        </div>
      </div>

      {error ? (
        <div
          className="rounded-xl border border-destructive/30 bg-destructive-subtle p-4"
          role="alert"
        >
          <p className="font-bold text-destructive">
            Provider subscriptions workspace could not load
          </p>
          <p className="mt-1 text-sm text-destructive">{error}</p>
        </div>
      ) : null}

      {reconcileError ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-semibold text-destructive"
        >
          {reconcileError}
        </p>
      ) : null}

      {reconcileNotice ? (
        <p
          role="status"
          className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-semibold text-success"
        >
          {reconcileNotice}
        </p>
      ) : null}

      <div className="grid gap-3 rounded-xl border border-border bg-secondary/30 p-4">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold">
              FEASTA provider subscription wallet
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Isolated from booking service fees so customer booking refunds
              never affect subscription revenue.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {board.stats.uncreditedPaidCount > 0 ? (
              <Button
                type="button"
                size="compact"
                variant="secondary"
                disabled={busy}
                onClick={handleReconcile}
              >
                {isReconciling
                  ? "Syncing..."
                  : `Sync ${board.stats.uncreditedPaidCount} uncredited checkout${board.stats.uncreditedPaidCount === 1 ? "" : "s"}`}
              </Button>
            ) : null}
            <Button
              type="button"
              size="compact"
              variant="secondary"
              disabled={busy || board.wallet.availableBalanceInCentavos <= 0}
              onClick={() => setWithdrawOpen(true)}
            >
              Withdraw subscription funds
            </Button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-4">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Available:</span>
            <strong className="font-bold text-foreground">
              <SensitiveAmount
                label="subscription available balance"
                value={board.wallet.formattedAvailableBalance}
              />
            </strong>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Total collected:</span>
            <strong className="font-bold text-foreground">
              <SensitiveAmount
                label="subscription total collected"
                value={board.wallet.formattedTotalCollected}
              />
            </strong>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Withdrawn:</span>
            <strong className="font-bold text-foreground">
              <SensitiveAmount
                label="subscription withdrawn total"
                value={board.wallet.formattedWithdrawn}
              />
            </strong>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Active Premium:</span>
            <strong className="font-bold tabular-nums text-primary">
              {board.stats.activePremiumCount}
            </strong>
            {board.stats.graceCount > 0 ? (
              <span className="text-xs text-muted-foreground">
                (+{board.stats.graceCount} grace)
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div
        className="flex flex-wrap items-center gap-2"
        role="tablist"
        aria-label="Provider subscription sections"
      >
        {(
          [
            {
              id: "subscribers" as const,
              label: "Subscribers",
              count: board.subscribers.length,
            },
            {
              id: "payments" as const,
              label: "Subscription payments",
              count: board.payments.length,
            },
            {
              id: "withdrawals" as const,
              label: "Withdrawal history",
              count: board.withdrawals.length,
            },
          ] as const
        ).map((tab) => {
          const selected = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setSection(tab.id)}
              className={cn(
                "inline-flex min-h-9 items-center gap-2 rounded-pill border px-3.5 py-1.5 text-sm font-semibold transition-colors",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "rounded-pill px-2 py-0.5 text-xs font-bold tabular-nums",
                  selected
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-secondary text-muted-foreground",
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {section === "subscribers" ? (
        <div className="grid gap-3">
          <div className="grid gap-3 rounded-xl border border-border bg-secondary/25 p-3 sm:grid-cols-[minmax(0,1fr)_11rem_11rem]">
            <Input
              value={subscriberSearch}
              onChange={(event) => {
                setSubscriberSearch(event.target.value);
                setSubscriberPage(0);
              }}
              placeholder="Search provider name, email, or ID..."
              aria-label="Search subscribers"
            />
            <Select
              value={tierFilter}
              aria-label="Filter subscribers by tier"
              onChange={(event) => {
                setTierFilter(event.currentTarget.value);
                setSubscriberPage(0);
              }}
            >
              <option value="all">All tiers</option>
              {board.availableSubscriberTiers.map((tier) => (
                <option key={tier} value={tier}>
                  {tier === "premium" ? "Premium" : "Basic"}
                </option>
              ))}
            </Select>
            <Select
              value={statusFilter}
              aria-label="Filter subscribers by status"
              onChange={(event) => {
                setStatusFilter(event.currentTarget.value);
                setSubscriberPage(0);
              }}
            >
              <option value="all">All statuses</option>
              {board.availableSubscriberStatuses.map((status) => (
                <option key={status} value={status}>
                  {statusLabel(status)}
                </option>
              ))}
            </Select>
          </div>

          {filteredSubscribers.length === 0 ? (
            <p
              className="rounded-xl border border-dashed border-border bg-secondary/40 px-4 py-5 text-sm text-muted-foreground"
              role="status"
            >
              No provider subscription records match the current filters.
            </p>
          ) : (
            <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card">
              <table className="w-full min-w-[46rem] border-collapse text-left text-sm">
                <caption className="sr-only">Provider subscribers</caption>
                <thead className="border-b border-border bg-secondary text-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Provider
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Tier
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Period end
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Packages
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Total paid
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {subscriberPagination.pageRows.map((row) => (
                    <tr key={row.providerId} className="hover:bg-table-hover">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-foreground">
                          {row.providerName}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {row.providerEmail ?? row.providerId}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <Badge
                          tone={
                            row.effectiveTier === "premium"
                              ? "success"
                              : "neutral"
                          }
                          size="compact"
                        >
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            {row.effectiveTier === "premium" ? (
                              <Crown
                                aria-hidden="true"
                                className="size-3.5 shrink-0"
                              />
                            ) : null}
                            <span>
                              {row.effectiveTier === "premium"
                                ? "Premium"
                                : "Basic"}
                            </span>
                          </span>
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <Badge
                          tone={
                            row.effectiveTier === "premium" &&
                            row.effectiveStatus === "active"
                              ? "success"
                              : row.effectiveStatus === "grace"
                                ? "warning"
                                : "neutral"
                          }
                          size="compact"
                        >
                          {statusLabel(row.effectiveStatus)}
                        </Badge>
                        {row.cancelAtPeriodEnd ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Cancels at period end
                          </p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <TableDateTime value={row.currentPeriodEndAt} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-foreground">
                        {row.maxPublishedPackages === null
                          ? `${row.publishedPackageCount} / Unlimited`
                          : `${row.publishedPackageCount} / ${row.maxPublishedPackages}`}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-bold tabular-nums text-primary">
                        {row.formattedTotalPaid}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <Button
                          type="button"
                          size="compact"
                          variant="secondary"
                          onClick={() => openSubscriberDrawer(row)}
                          aria-label={`View ${row.providerName}`}
                        >
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-border px-4 py-3">
                <CursorPagination
                  previousCursor={subscriberPagination.previousCursor}
                  nextCursor={subscriberPagination.nextCursor}
                  onPrevious={setSubscriberPage}
                  onNext={setSubscriberPage}
                  pageLabel={subscriberPagination.pageLabel}
                  loading={loading}
                />
              </div>
            </div>
          )}
        </div>
      ) : null}

      {section === "payments" ? (
        <div className="grid gap-3">
          <div className="grid gap-3 rounded-xl border border-border bg-secondary/25 p-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <Input
              value={paymentSearch}
              onChange={(event) => {
                setPaymentSearch(event.target.value);
                setPaymentPage(0);
              }}
              placeholder="Search provider name or payment reference..."
              aria-label="Search subscription payments"
            />
            <Select
              value={paymentStatusFilter}
              aria-label="Filter subscription payments by status"
              onChange={(event) => {
                setPaymentStatusFilter(event.currentTarget.value);
                setPaymentPage(0);
              }}
            >
              <option value="all">All statuses</option>
              {board.availablePaymentStatuses.map((status) => (
                <option key={status} value={status}>
                  {paymentStatusBadge(status).label}
                </option>
              ))}
            </Select>
          </div>

          {filteredPayments.length === 0 ? (
            <p
              className="rounded-xl border border-dashed border-border bg-secondary/40 px-4 py-5 text-sm text-muted-foreground"
              role="status"
            >
              No provider subscription payments recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card">
              <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
                <caption className="sr-only">
                  Provider subscription payments
                </caption>
                <thead className="border-b border-border bg-secondary text-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Date
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Provider
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Rate
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Amount
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Reference
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {paymentPagination.pageRows.map((payment) => {
                    const badge = paymentStatusBadge(payment.status);
                    return (
                      <tr
                        key={payment.paymentId}
                        className="hover:bg-table-hover"
                      >
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <TableDateTime
                            value={payment.paidAt ?? payment.createdAt}
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-foreground">
                            {payment.providerName}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatSubscriptionPaymentChannel(
                              payment.paymentMethod,
                              payment.gatewayMode,
                            )}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <Badge tone="neutral" size="compact">
                            {payment.usingIntro ? "Intro rate" : "Regular rate"}
                          </Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-bold tabular-nums text-primary">
                          {payment.formattedAmount}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={badge.tone} size="compact">
                              {badge.label}
                            </Badge>
                            {payment.status === "paid" &&
                            !payment.creditedToWallet ? (
                              <Badge tone="warning" size="compact">
                                Needs sync
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-muted-foreground"
                          title={payment.paymentId}
                        >
                          {paymentReferenceLabel({paymentId: payment.paymentId})}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <Button
                            type="button"
                            size="compact"
                            variant="secondary"
                            onClick={() =>
                              openSubscriberById(payment.providerId)
                            }
                            aria-label={`View ${payment.providerName}`}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="border-t border-border px-4 py-3">
                <CursorPagination
                  previousCursor={paymentPagination.previousCursor}
                  nextCursor={paymentPagination.nextCursor}
                  onPrevious={setPaymentPage}
                  onNext={setPaymentPage}
                  pageLabel={paymentPagination.pageLabel}
                  loading={loading}
                />
              </div>
            </div>
          )}
        </div>
      ) : null}

      {section === "withdrawals" ? (
        <div className="grid gap-3">
          {board.withdrawals.length === 0 ? (
            <p
              className="rounded-xl border border-dashed border-border bg-secondary/40 px-4 py-5 text-sm text-muted-foreground"
              role="status"
            >
              No FEASTA provider subscription withdrawals recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto overscroll-x-contain rounded-xl border border-border bg-card">
              <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
                <caption className="sr-only">
                  FEASTA provider subscription withdrawal history
                </caption>
                <thead className="border-b border-border bg-secondary text-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Amount
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Destination
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Withdrawn
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-bold">
                      Reference
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {withdrawalPagination.pageRows.map((item) => (
                    <tr
                      key={item.withdrawalId}
                      className="hover:bg-table-hover"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 font-bold tabular-nums text-primary">
                        {item.formattedAmount}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-semibold">
                          {item.destinationType === "gcash"
                            ? "GCash"
                            : "Bank transfer"}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {item.accountName}
                        </p>
                        <p className="mt-0.5 break-all text-xs text-muted-foreground">
                          {item.destinationSummary}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <TableDateTime value={item.completedAt} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <Badge
                          tone="success"
                          shape="rounded"
                          size="compact"
                          className="border-success/25"
                        >
                          {item.status}
                        </Badge>
                      </td>
                      <td
                        className="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-muted-foreground"
                        title={item.withdrawalId}
                      >
                        {paymentReferenceLabel({paymentId: item.withdrawalId})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-border px-4 py-3">
                <CursorPagination
                  previousCursor={withdrawalPagination.previousCursor}
                  nextCursor={withdrawalPagination.nextCursor}
                  onPrevious={setWithdrawalPage}
                  onNext={setWithdrawalPage}
                  pageLabel={withdrawalPagination.pageLabel}
                  loading={loading}
                />
              </div>
            </div>
          )}
        </div>
      ) : null}

      <AdminWalletWithdrawDialog
        open={withdrawOpen}
        availableAmountInCentavos={board.wallet.availableBalanceInCentavos}
        copy={SUBSCRIPTION_WITHDRAW_COPY}
        onSubmitWithdrawal={(payload) =>
          requestCompanySubscriptionWithdrawal(payload)
        }
        onOpenChange={setWithdrawOpen}
        onCompleted={onRefresh}
      />

      <ProviderSubscriptionDetailsDrawer
        subscriber={selectedSubscriber}
        details={subscriberDetails}
        open={drawerOpen}
        loading={detailsLoading}
        error={detailsError}
        onOpenChange={handleDrawerOpenChange}
        onRetry={() => {
          if (selectedSubscriber) {
            loadSubscriberDetails(selectedSubscriber.providerId);
          }
        }}
        onMutated={async () => {
          onRefresh();
          if (selectedSubscriber) {
            loadSubscriberDetails(selectedSubscriber.providerId);
          }
        }}
      />
    </section>
  );
}
