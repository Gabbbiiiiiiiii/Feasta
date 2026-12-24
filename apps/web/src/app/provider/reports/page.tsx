import {PAYMENT_STATUSES} from "@feasta/shared-types";
import {
  Archive,
  BarChart3,
  CalendarCheck2,
  Crown,
  WalletCards,
} from "lucide-react";
import Link from "next/link";

import {PageHeading} from "@/components/layout/page-heading";
import {ProviderCompletedBookingsReport} from "@/components/provider/reports/provider-completed-bookings-report";
import {ProviderPaymentsReport} from "@/components/provider/reports/provider-payments-report";
import {ProviderPremiumAnalyticsPanel} from "@/components/provider/reports/provider-premium-analytics-panel";
import {ProviderReportArchivesPanel} from "@/components/provider/reports/provider-report-archives-panel";
import {getPlatformDefaultReportRetentionYears} from "@/lib/admin/settings/admin-report-retention-policy-service";
import type {ProviderPaymentFilter} from "@/lib/provider/payments/provider-payment-types";
import {getProviderCompletedBookingsReport} from "@/lib/provider/reports/provider-completed-bookings-report-service";
import {getProviderPaymentsReport} from "@/lib/provider/reports/provider-payments-report-service";
import {listProviderReportArchives} from "@/lib/provider/reports/provider-report-archive-service";
import {parseProviderDateFilterFromParams} from "@/lib/provider/reports/provider-report-dates";
import {getProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import {getProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";
import {cn} from "@/lib/utils";

type ProviderReportsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type ReportTab = "payments" | "completed" | "analytics" | "archives";

const PAYMENT_FILTERS: readonly ProviderPaymentFilter[] = [
  "all",
  ...PAYMENT_STATUSES,
];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseReportTab(raw: string | undefined): ReportTab {
  if (raw === "completed" || raw === "analytics" || raw === "archives") {
    return raw;
  }
  return "payments";
}

export default async function ProviderReportsPage({
  searchParams,
}: ProviderReportsPageProps) {
  const params = await searchParams;
  const activeTab = parseReportTab(firstParam(params.tab));
  const requestedStatus = firstParam(params.status);
  const paymentStatus: ProviderPaymentFilter = PAYMENT_FILTERS.includes(
    requestedStatus as ProviderPaymentFilter,
  )
    ? (requestedStatus as ProviderPaymentFilter)
    : "all";

  const initialDateFilter = parseProviderDateFilterFromParams({
    preset: firstParam(params.preset),
    startDate: firstParam(params.startDate),
    endDate: firstParam(params.endDate),
    dateFrom: firstParam(params.dateFrom),
    dateTo: firstParam(params.dateTo),
  });

  let workspace: Awaited<ReturnType<typeof getProviderSubscriptionWorkspace>>;
  let tabContent: React.ReactNode;

  if (activeTab === "completed") {
    const [resolvedWorkspace, completedReport] = await Promise.all([
      getProviderSubscriptionWorkspace(),
      getProviderCompletedBookingsReport(initialDateFilter),
    ]);
    workspace = resolvedWorkspace;
    tabContent = (
      <ProviderCompletedBookingsReport initialPayload={completedReport} />
    );
  } else if (activeTab === "analytics") {
    workspace = await getProviderSubscriptionWorkspace();
    const analytics = await getProviderSubscriptionAnalytics(
      workspace,
      initialDateFilter,
    );
    tabContent = (
      <ProviderPremiumAnalyticsPanel
        analytics={analytics}
        promo={workspace.promo}
      />
    );
  } else if (activeTab === "archives") {
    const [resolvedWorkspace, initialArchives] = await Promise.all([
      getProviderSubscriptionWorkspace(),
      listProviderReportArchives(),
    ]);
    workspace = resolvedWorkspace;
    tabContent = (
      <ProviderReportArchivesPanel initialPayload={initialArchives} />
    );
  } else {
    const [resolvedWorkspace, initialPaymentsReport, defaultRetentionYears] =
      await Promise.all([
        getProviderSubscriptionWorkspace(),
        getProviderPaymentsReport({
          ...initialDateFilter,
          status: paymentStatus,
        }),
        getPlatformDefaultReportRetentionYears(),
      ]);
    workspace = resolvedWorkspace;
    tabContent = (
      <ProviderPaymentsReport
        initialPayload={initialPaymentsReport}
        initialDefaultRetentionYears={defaultRetentionYears}
      />
    );
  }

  const tabs: ReadonlyArray<{
    id: ReportTab;
    label: string;
    href: string;
    icon: typeof WalletCards;
    showPremiumBadge?: boolean;
  }> = [
    {
      id: "payments",
      label: "Payments",
      href: "/provider/reports?tab=payments",
      icon: WalletCards,
    },
    {
      id: "completed",
      label: "Completed Bookings",
      href: "/provider/reports?tab=completed",
      icon: CalendarCheck2,
    },
    {
      id: "analytics",
      label: "Analytics",
      href: "/provider/reports?tab=analytics",
      icon: BarChart3,
      showPremiumBadge: workspace.features.analyticsLevel !== "detailed",
    },
    {
      id: "archives",
      label: "Archives",
      href: "/provider/reports?tab=archives",
      icon: Archive,
    },
  ];

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        title="Reports"
        description="Track customer payments, review completed bookings, monitor analytics, export to Excel, CSV, or PDF, print, and archive payment report snapshots."
      />

      <nav
        aria-label="Report sections"
        data-print-hidden
        className="inline-flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-card border border-border/80 bg-card p-1.5 shadow-xs sm:w-fit"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-primary-tint/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.showPremiumBadge ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold tracking-wide",
                    active
                      ? "bg-primary-foreground/15 text-primary-foreground"
                      : "border border-link/30 bg-primary-tint text-link",
                  )}
                >
                  <Crown className="size-3 shrink-0" aria-hidden="true" />
                  Premium
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>

      <div className="min-w-0">{tabContent}</div>
    </div>
  );
}
