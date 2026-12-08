"use client";

import {ArrowUpRight, Star} from "lucide-react";
import Link from "next/link";

import {DetailDrawer} from "@/components/data/detail-drawer";
import {
  DetailFieldItem,
  DetailFieldList,
} from "@/components/data/detail-field-list";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {filledRatingStarClassName} from "@/components/ui/rating-styles";
import {printAdminSheet} from "@/lib/admin/print-admin-sheet";
import type {
  FeeWithdrawalReportRow,
  ProviderPerformanceReportRow,
  ProviderSubscriptionReportRow,
  UsersDirectoryReportRow,
} from "@/lib/admin/reports/admin-report-modules-types";
import {cn} from "@/lib/utils";

export type SelectedReportRecordDetail =
  | {
      module: "fee_withdrawals";
      row: FeeWithdrawalReportRow;
      periodLabel: string;
      currentAvailableFormatted: string;
      serviceFeesAvailableFormatted: string;
      subscriptionsAvailableFormatted: string;
      walletSource: "all" | "service_fees" | "subscriptions";
    }
  | {
      module: "subscriptions";
      row: ProviderSubscriptionReportRow;
      periodLabel: string;
      availableToWithdrawFormatted: string;
    }
  | {
      module: "providers";
      row: ProviderPerformanceReportRow;
      periodLabel: string;
    }
  | {
      module: "users";
      row: UsersDirectoryReportRow;
    };

type ReportRecordDetailsDrawerProps = {
  record: SelectedReportRecordDetail | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "US";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function SummaryHighlight({
  label,
  value,
  numeric = false,
}: {
  label: string;
  value: string;
  numeric?: boolean;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "break-words text-sm font-bold text-foreground",
          numeric && "tabular-nums",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

export function ReportRecordDetailsDrawer({
  record,
  open,
  onOpenChange,
}: ReportRecordDetailsDrawerProps) {
  if (!record) {
    return null;
  }

  switch (record.module) {
    case "fee_withdrawals": {
      const {
        row,
        periodLabel,
        currentAvailableFormatted,
        serviceFeesAvailableFormatted,
        subscriptionsAvailableFormatted,
        walletSource,
      } = record;
      const paymentsHref =
        row.sourceLabel === "Provider subscriptions"
          ? "/admin/payments?tab=subscriptions"
          : "/admin/payments";
      const availableNowRows =
        walletSource === "all"
          ? [
              {
                label: "Available now · Service fees",
                value: serviceFeesAvailableFormatted,
                numeric: true,
              },
              {
                label: "Available now · Subscriptions",
                value: subscriptionsAvailableFormatted,
                numeric: true,
              },
            ]
          : [
              {
                label: "Available now",
                value: currentAvailableFormatted,
                numeric: true,
              },
            ];
      const handlePrintWithdrawal = () => {
        printAdminSheet({
          documentTitle: "Fee Withdrawal Record",
          recordTitle: row.accountName,
          fileTitle: `FEASTA - Withdrawal - ${row.reference}`,
          reference: row.reference,
          statuses: [{label: row.statusLabel, tone: "success"}],
          metrics: [
            {
              label: "Amount Withdrawn",
              value: row.amountFormatted,
              tone: "primary",
            },
            {label: "Method", value: row.methodLabel},
            {label: "Date Withdrawn", value: row.dateLabel},
            ...(walletSource === "all"
              ? [
                  {
                    label: "Available Now · Service Fees",
                    value: serviceFeesAvailableFormatted,
                  },
                  {
                    label: "Available Now · Subscriptions",
                    value: subscriptionsAvailableFormatted,
                  },
                ]
              : [
                  {
                    label: "Available Now",
                    value: currentAvailableFormatted,
                  },
                ]),
          ],
          sections: [
            {
              type: "key-value",
              title: "Withdrawal Details",
              columns: 2,
              rows: [
                {label: "Reference", value: row.reference, code: true},
                ...(row.sourceLabel
                  ? [{label: "Wallet", value: row.sourceLabel}]
                  : []),
                {label: "Account name", value: row.accountName},
                {label: "Destination", value: row.destination},
                {label: "Method", value: row.methodLabel},
                {label: "Date withdrawn", value: row.dateLabel, numeric: true},
                {label: "Report period", value: periodLabel},
                ...availableNowRows,
              ],
            },
          ],
          footerText: `FEASTA Administration Copy · Fee Withdrawal (${row.reference})`,
        });
      };

      return (
        <DetailDrawer
          open={open}
          onOpenChange={onOpenChange}
          allowFullView
          fullViewMaxWidth="narrow"
          printable
          printEyebrow="FEASTA · Admin Withdrawal Record"
          onPrint={handlePrintWithdrawal}
          backLabel="Back to Reports"
          title="Fee withdrawal details"
          description={`Review withdrawal ${row.reference} recorded for ${row.accountName}.`}
          footer={
            <>
              <Button asChild variant="secondary" size="compact">
                <Link href={paymentsHref}>
                  <span>Open in Payments</span>
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </>
          }
        >
          <div className="grid min-w-0 gap-5">
            <section
              data-print-card=""
              className="overflow-hidden rounded-2xl border border-border bg-card shadow-card"
              aria-labelledby="withdrawal-summary-heading"
            >
              <div className="border-b border-border/70 bg-primary-tint/35 px-5 py-5 sm:px-6">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      id="withdrawal-summary-heading"
                      className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      Amount withdrawn
                    </p>
                    <p className="mt-1.5 text-3xl font-black tracking-tight tabular-nums text-primary-strong">
                      {row.amountFormatted}
                    </p>
                  </div>
                  <Badge tone="success" shape="rounded" size="compact">
                    {row.statusLabel}
                  </Badge>
                </div>
              </div>

              <dl className="grid gap-4 border-b border-border/70 bg-muted/15 px-5 py-4 sm:px-6 @lg:grid-cols-3 print:grid-cols-3">
                <SummaryHighlight
                  label="Date withdrawn"
                  value={row.dateLabel}
                  numeric
                />
                <SummaryHighlight label="Method" value={row.methodLabel} />
                <SummaryHighlight
                  label="Account name"
                  value={row.accountName}
                />
              </dl>

              <div className="px-5 py-2 sm:px-6">
                <DetailFieldList layout="rows">
                  <DetailFieldItem
                    variant="row"
                    label="Reference"
                    value={row.reference}
                    code
                  />
                  {row.sourceLabel ? (
                    <DetailFieldItem
                      variant="row"
                      label="Wallet"
                      value={row.sourceLabel}
                    />
                  ) : null}
                  <DetailFieldItem
                    variant="row"
                    label="Destination"
                    value={row.destination}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Report period"
                    value={periodLabel}
                  />
                  {walletSource === "all" ? (
                    <>
                      <DetailFieldItem
                        variant="row"
                        label="Available now · Service fees"
                        value={serviceFeesAvailableFormatted}
                        numeric
                      />
                      <DetailFieldItem
                        variant="row"
                        label="Available now · Subscriptions"
                        value={subscriptionsAvailableFormatted}
                        numeric
                      />
                    </>
                  ) : (
                    <DetailFieldItem
                      variant="row"
                      label="Available now"
                      value={currentAvailableFormatted}
                      numeric
                    />
                  )}
                </DetailFieldList>
              </div>
            </section>
          </div>
        </DetailDrawer>
      );
    }

    case "subscriptions": {
      const {row, periodLabel, availableToWithdrawFormatted} = record;
      const badgeTone =
        row.statusLabel === "Paid"
          ? "success"
          : row.statusLabel === "Failed"
            ? "destructive"
            : row.statusLabel === "Pending"
              ? "warning"
              : "neutral";
      const handlePrintSubscriptionPayment = () => {
        printAdminSheet({
          documentTitle: "Subscription Payment Record",
          recordTitle: row.providerName,
          fileTitle: `FEASTA - Subscription Payment - ${row.reference}`,
          reference: row.reference,
          statuses: [
            {
              label: row.statusLabel,
              tone:
                row.statusLabel === "Paid"
                  ? "success"
                  : row.statusLabel === "Failed"
                    ? "danger"
                    : row.statusLabel === "Pending"
                      ? "warning"
                      : "neutral",
            },
            {label: row.rateLabel, tone: "default"},
          ],
          metrics: [
            {
              label: "Payment Amount",
              value: row.amountFormatted,
              tone: "primary",
            },
            {label: "Payment Date", value: row.dateLabel},
            {label: "Method", value: row.methodLabel},
            {label: "Wallet Sync", value: row.walletSyncLabel},
          ],
          sections: [
            {
              type: "key-value",
              title: "Subscription Payment Details",
              columns: 2,
              rows: [
                {label: "Provider", value: row.providerName},
                {label: "Reference", value: row.reference, code: true},
                {label: "Billing rate", value: row.rateLabel},
                {label: "Billing period", value: row.periodLabel},
                {label: "Method", value: row.methodLabel},
                {label: "Wallet sync", value: row.walletSyncLabel},
                {label: "Report period", value: periodLabel},
                {
                  label: "Available now",
                  value: availableToWithdrawFormatted,
                  numeric: true,
                },
              ],
            },
          ],
          footerText: `FEASTA Administration Copy · Subscription Payment (${row.reference})`,
        });
      };

      return (
        <DetailDrawer
          open={open}
          onOpenChange={onOpenChange}
          allowFullView
          fullViewMaxWidth="narrow"
          printable
          printEyebrow="FEASTA · Admin Subscription Payment"
          onPrint={handlePrintSubscriptionPayment}
          backLabel="Back to Reports"
          title="Subscription payment details"
          description={`Review provider subscription payment ${row.reference} for ${row.providerName}.`}
          footer={
            <>
              <Button asChild variant="secondary" size="compact">
                <Link href="/admin/payments?tab=subscriptions">
                  <span>Open in Subscriptions</span>
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </>
          }
        >
          <div className="grid min-w-0 gap-5">
            <section
              data-print-card=""
              className="overflow-hidden rounded-2xl border border-border bg-card shadow-card"
              aria-labelledby="subscription-payment-summary-heading"
            >
              <div className="border-b border-border/70 bg-primary-tint/35 px-5 py-5 sm:px-6">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      id="subscription-payment-summary-heading"
                      className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      Subscription payment · {row.rateLabel}
                    </p>
                    <p className="mt-1 break-words text-xl font-black tracking-tight text-foreground">
                      {row.providerName}
                    </p>
                    <p className="mt-1.5 text-3xl font-black tracking-tight tabular-nums text-primary-strong">
                      {row.amountFormatted}
                    </p>
                  </div>
                  <Badge tone={badgeTone} shape="rounded" size="compact">
                    {row.statusLabel}
                  </Badge>
                </div>
              </div>

              <dl className="grid gap-4 border-b border-border/70 bg-muted/15 px-5 py-4 sm:px-6 @lg:grid-cols-3 print:grid-cols-3">
                <SummaryHighlight label="Date" value={row.dateLabel} numeric />
                <SummaryHighlight label="Method" value={row.methodLabel} />
                <SummaryHighlight
                  label="Wallet sync"
                  value={row.walletSyncLabel}
                />
              </dl>

              <div className="px-5 py-2 sm:px-6">
                <DetailFieldList layout="rows">
                  <DetailFieldItem
                    variant="row"
                    label="Reference"
                    value={row.reference}
                    code
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Billing rate"
                    value={row.rateLabel}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Billing period"
                    value={row.periodLabel}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Report period"
                    value={periodLabel}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Available now"
                    value={availableToWithdrawFormatted}
                    numeric
                  />
                </DetailFieldList>
              </div>
            </section>
          </div>
        </DetailDrawer>
      );
    }

    case "providers": {
      const {row, periodLabel} = record;
      const handlePrintProviderPerformance = () => {
        printAdminSheet({
          documentTitle: "Provider Performance Record",
          recordTitle: row.providerName,
          fileTitle: `FEASTA - Provider Performance - ${row.providerName}`,
          metaLines: [`Rank #${row.rank} · ${row.serviceCategoryLabel}`],
          statuses: [
            {
              label: row.reviewCount > 0 ? `Rating ${row.ratingLabel}` : "No reviews",
              tone: "neutral",
            },
          ],
          metrics: [
            {
              label: "Gross Value",
              value: row.grossValueFormatted,
              tone: "primary",
            },
            {
              label: "Total Bookings",
              value: row.totalBookings.toLocaleString("en-PH"),
            },
            {
              label: "Completed Events",
              value: row.completedEvents.toLocaleString("en-PH"),
              tone: "success",
            },
            {
              label: "Acceptance Rate",
              value: row.acceptanceRateFormatted,
            },
          ],
          sections: [
            {
              type: "key-value",
              title: "Performance Breakdown",
              columns: 2,
              rows: [
                {label: "Provider", value: row.providerName},
                {label: "Service category", value: row.serviceCategoryLabel},
                {label: "Rank", value: `#${row.rank}`, numeric: true},
                {
                  label: "Total bookings",
                  value: row.totalBookings.toLocaleString("en-PH"),
                  numeric: true,
                },
                {
                  label: "Completed events",
                  value: row.completedEvents.toLocaleString("en-PH"),
                  numeric: true,
                },
                {
                  label: "Cancelled bookings",
                  value: row.cancelledBookings.toLocaleString("en-PH"),
                  numeric: true,
                },
                {
                  label: "Acceptance rate",
                  value: row.acceptanceRateFormatted,
                  numeric: true,
                },
                {label: "Rating", value: row.ratingLabel, numeric: true},
                {
                  label: "Gross value",
                  value: row.grossValueFormatted,
                  numeric: true,
                },
                {label: "Report period", value: periodLabel},
              ],
            },
          ],
          footerText: `FEASTA Administration Copy · Provider Performance (${row.providerName})`,
        });
      };

      return (
        <DetailDrawer
          open={open}
          onOpenChange={onOpenChange}
          allowFullView
          fullViewMaxWidth="narrow"
          printable
          printEyebrow="FEASTA · Admin Provider Performance"
          onPrint={handlePrintProviderPerformance}
          backLabel="Back to Reports"
          title="Provider performance details"
          description={`Review booking volume, rating, and gross value for ${row.providerName}.`}
          footer={
            <>
              <Button asChild variant="secondary" size="compact">
                <Link
                  href={`/admin/providers?q=${encodeURIComponent(row.providerName)}`}
                >
                  <span>Open in Providers</span>
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </>
          }
        >
          <div className="grid min-w-0 gap-5">
            <section
              data-print-card=""
              className="overflow-hidden rounded-2xl border border-border bg-card shadow-card"
              aria-labelledby="provider-performance-summary-heading"
            >
              <div className="border-b border-border/70 bg-primary-tint/35 px-5 py-5 sm:px-6">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      id="provider-performance-summary-heading"
                      className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      Rank #{row.rank} · {row.serviceCategoryLabel}
                    </p>
                    <p className="mt-1 break-words text-xl font-black tracking-tight text-foreground">
                      {row.providerName}
                    </p>
                    <p className="mt-1.5 text-3xl font-black tracking-tight tabular-nums text-primary-strong">
                      {row.grossValueFormatted}
                    </p>
                  </div>
                  <Badge tone="neutral" shape="rounded" size="compact">
                    {row.reviewCount > 0 ? (
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Star
                          aria-hidden="true"
                          className={cn("size-3.5", filledRatingStarClassName)}
                        />
                        {row.ratingLabel}
                      </span>
                    ) : (
                      "No reviews"
                    )}
                  </Badge>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-4 border-b border-border/70 bg-muted/15 px-5 py-4 sm:px-6 @xl:grid-cols-4 print:grid-cols-4">
                <div className="grid content-start gap-1">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Total bookings
                  </dt>
                  <dd className="text-xl font-black tabular-nums text-foreground">
                    {row.totalBookings.toLocaleString("en-PH")}
                  </dd>
                </div>
                <div className="grid content-start gap-1">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Completed events
                  </dt>
                  <dd className="text-xl font-black tabular-nums text-foreground">
                    {row.completedEvents.toLocaleString("en-PH")}
                  </dd>
                </div>
                <div className="grid content-start gap-1">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Cancelled bookings
                  </dt>
                  <dd className="text-xl font-black tabular-nums text-foreground">
                    {row.cancelledBookings.toLocaleString("en-PH")}
                  </dd>
                </div>
                <div className="grid content-start gap-1">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Acceptance rate
                  </dt>
                  <dd className="text-xl font-black tabular-nums text-primary-strong">
                    {row.acceptanceRateFormatted}
                  </dd>
                </div>
              </dl>

              <div className="px-5 py-2 sm:px-6">
                <DetailFieldList layout="rows">
                  <DetailFieldItem
                    variant="row"
                    label="Rating"
                    value={row.ratingLabel}
                    numeric
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Gross value"
                    value={row.grossValueFormatted}
                    numeric
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Service category"
                    value={row.serviceCategoryLabel}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Report period"
                    value={periodLabel}
                  />
                </DetailFieldList>
              </div>
            </section>
          </div>
        </DetailDrawer>
      );
    }

    case "users": {
      const {row} = record;
      const statusTone =
        row.status === "Active"
          ? "success"
          : row.status === "Blocked"
            ? "destructive"
            : "warning";

      const handlePrintUserReport = () => {
        printAdminSheet({
          documentTitle: "User Directory Record",
          recordTitle: row.fullName,
          fileTitle: `FEASTA - User - ${row.fullName}`,
          statuses: [
            {label: row.roleLabel, tone: "neutral"},
            {
              label: row.status,
              tone:
                row.status === "Active"
                  ? "success"
                  : row.status === "Blocked"
                    ? "danger"
                    : "warning",
            },
          ],
          metrics: [
            {label: "Role", value: row.roleLabel},
            {label: "Account Status", value: row.status},
            {
              label: "Bookings / requests",
              value: row.bookingsCount.toLocaleString("en-PH"),
            },
            {label: "Date Joined", value: row.dateJoinedLabel},
          ],
          sections: [
            {
              type: "key-value",
              title: "Registered Account Information",
              columns: 2,
              rows: [
                {label: "Full name", value: row.fullName},
                {label: "Email", value: row.email},
                {label: "Phone", value: row.phone, numeric: true},
                {label: "Municipality", value: row.municipality},
                {
                  label: "Bookings / requests",
                  value: row.bookingsCount.toLocaleString("en-PH"),
                  numeric: true,
                },
                {
                  label: "Date joined",
                  value: row.dateJoinedLabel,
                  numeric: true,
                },
              ],
            },
          ],
          footerText: `FEASTA Administration Copy · User Record (${row.fullName})`,
        });
      };

      return (
        <DetailDrawer
          open={open}
          onOpenChange={onOpenChange}
          allowFullView
          fullViewMaxWidth="narrow"
          printable
          printEyebrow="FEASTA · Admin User Record"
          onPrint={handlePrintUserReport}
          backLabel="Back to Reports"
          title="User details"
          description={`Review registered account information for ${row.fullName}.`}
          footer={
            <>
              <Button asChild variant="secondary" size="compact">
                <Link href="/admin/users">
                  <span>Open in Users</span>
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </>
          }
        >
          <div className="grid min-w-0 gap-5">
            <section
              data-print-card=""
              className="overflow-hidden rounded-2xl border border-border bg-card shadow-card"
              aria-labelledby="user-report-summary-heading"
            >
              <div className="border-b border-border/70 bg-primary-tint/35 px-5 py-5 sm:px-6">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      aria-hidden="true"
                      className="flex size-12 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-card text-sm font-bold text-primary-strong shadow-xs"
                    >
                      {getInitials(row.fullName)}
                    </div>
                    <div className="min-w-0">
                      <p
                        id="user-report-summary-heading"
                        className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                      >
                        {row.roleLabel} account
                      </p>
                      <p className="mt-1 break-words text-xl font-black tracking-tight text-foreground">
                        {row.fullName}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Badge tone="neutral" shape="rounded" size="compact">
                      {row.roleLabel}
                    </Badge>
                    <Badge tone={statusTone} shape="rounded" size="compact">
                      {row.status}
                    </Badge>
                  </div>
                </div>
              </div>

              <div className="px-5 py-2 sm:px-6">
                <DetailFieldList layout="rows">
                  <DetailFieldItem
                    variant="row"
                    label="Email"
                    value={row.email}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Phone"
                    value={row.phone}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Municipality"
                    value={row.municipality}
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Bookings / requests"
                    value={row.bookingsCount.toLocaleString("en-PH")}
                    numeric
                  />
                  <DetailFieldItem
                    variant="row"
                    label="Date joined"
                    value={row.dateJoinedLabel}
                    numeric
                  />
                </DetailFieldList>
              </div>
            </section>
          </div>
        </DetailDrawer>
      );
    }
  }
}
