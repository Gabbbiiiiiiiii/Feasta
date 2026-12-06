import {PAYMENT_STATUSES} from "@feasta/shared-types";
import {
  BarChart3,
  CalendarCheck2,
  Crown,
  WalletCards,
} from "lucide-react";
import Link from "next/link";

import {ProviderPaymentsClient} from "@/app/provider/payments/provider-payments-client";
import {PageHeading} from "@/components/layout/page-heading";
import {ProviderCompletedBookingsReport} from "@/components/provider/reports/provider-completed-bookings-report";
import {ProviderPremiumAnalyticsPanel} from "@/components/provider/reports/provider-premium-analytics-panel";
import {getProviderBookingPage} from "@/lib/provider/bookings/provider-booking-service";
import {getProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-service";
import {getProviderPaymentPage} from "@/lib/provider/payments/provider-payment-service";
import type {ProviderPaymentFilter} from "@/lib/provider/payments/provider-payment-types";
import {getProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import {getProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";
import {cn} from "@/lib/utils";

type ProviderReportsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

type ReportTab = "payments" | "completed" | "analytics";

const PAYMENT_FILTERS: readonly ProviderPaymentFilter[] = [
  "all",
  ...PAYMENT_STATUSES,
];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseReportTab(raw: string | undefined): ReportTab {
  if (raw === "completed" || raw === "analytics") return raw;
  return "payments";
}

function parseIsoDateParam(raw: string | undefined): string | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/u.test(raw)) return null;
  const parsed = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(parsed) ? raw : null;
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

  const parsedFrom = parseIsoDateParam(firstParam(params.dateFrom));
  const parsedTo = parseIsoDateParam(firstParam(params.dateTo));
  const validRange = !parsedFrom || !parsedTo || parsedFrom <= parsedTo;
  const dateFrom = validRange ? parsedFrom : null;
  const dateTo = validRange ? parsedTo : null;

  let workspace: Awaited<ReturnType<typeof getProviderSubscriptionWorkspace>>;
  let tabContent: React.ReactNode;

  if (activeTab === "completed") {
    const [resolvedWorkspace, completedPage] = await Promise.all([
      getProviderSubscriptionWorkspace(),
      getProviderBookingPage({
        status: "completed",
        secondary: "completed",
        pageSize: 20,
        cursor: null,
        dateFrom,
        dateTo,
      }),
    ]);
    workspace = resolvedWorkspace;
    tabContent = (
      <ProviderCompletedBookingsReport
        initialPage={completedPage}
        initialDateFrom={dateFrom ?? ""}
        initialDateTo={dateTo ?? ""}
      />
    );
  } else if (activeTab === "analytics") {
    workspace = await getProviderSubscriptionWorkspace();
    const analytics = await getProviderSubscriptionAnalytics(workspace);
    tabContent = (
      <ProviderPremiumAnalyticsPanel
        analytics={analytics}
        promo={workspace.promo}
      />
    );
  } else {
    const initialFilters = {
      status: paymentStatus,
      pageSize: 10,
      cursor: null,
    } as const;
    const [resolvedWorkspace, initialPage, initialFinance] = await Promise.all([
      getProviderSubscriptionWorkspace(),
      getProviderPaymentPage(initialFilters),
      getProviderFinanceOverview(),
    ]);
    workspace = resolvedWorkspace;
    tabContent = (
      <ProviderPaymentsClient
        initialFilters={initialFilters}
        initialPage={initialPage}
        initialFinance={initialFinance}
        hideHeading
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
      showPremiumBadge: !workspace.premiumActive,
    },
  ];

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        title="Reports"
        description="Track customer payments, review completed bookings, monitor analytics, and export or print structured reports."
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
