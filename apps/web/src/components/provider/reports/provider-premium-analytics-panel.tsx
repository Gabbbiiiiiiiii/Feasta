"use client";

import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  FileDown,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Lock,
  Printer,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import {useMemo, useState} from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {ChartContainer, SummaryCard} from "@/components/data";
import {Button} from "@/components/ui/button";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {buildProviderAnalyticsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

function formatPeso(centavos: number): string {
  const hasCentavos = centavos % 100 !== 0;
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: hasCentavos ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

function formatPesoExact(centavos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

function formatYAxisPeso(centavos: number): string {
  const pesos = centavos / 100;
  if (pesos === 0) return "₱0";
  if (Math.abs(pesos) >= 1_000_000) return `₱${(pesos / 1_000_000).toFixed(1)}M`;
  if (Math.abs(pesos) >= 1_000) return `₱${Math.round(pesos / 1_000)}K`;
  return `₱${Math.round(pesos)}`;
}

function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/u.exec(monthKey);
  if (!match) return monthKey;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function truncateLabel(value: string, maxLength = 22): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

type ProviderPremiumAnalyticsPanelProps = {
  analytics: ProviderSubscriptionAnalytics;
  promo: ProviderPremiumPromo;
};

export function ProviderPremiumAnalyticsPanel({
  analytics,
  promo,
}: ProviderPremiumAnalyticsPanelProps) {
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const printableSpec = useMemo(
    () =>
      analytics.available
        ? buildProviderAnalyticsReportSpec({analytics})
        : null,
    [analytics],
  );

  const earningsChartData = useMemo(
    () =>
      analytics.earningsTrend.map((point) => ({
        month: point.month,
        label: formatMonthLabel(point.month),
        amountInCentavos: point.amountInCentavos,
      })),
    [analytics.earningsTrend],
  );

  const bookingsChartData = useMemo(
    () =>
      analytics.bookingsTrend.map((point) => ({
        month: point.month,
        label: formatMonthLabel(point.month),
        Requests: point.requestCount,
        "Paid / Confirmed": point.paidCount,
        Completed: point.completedCount,
      })),
    [analytics.bookingsTrend],
  );

  const topPackagesChartData = useMemo(
    () =>
      analytics.topPackages.map((pkg) => ({
        name: pkg.name,
        shortName: truncateLabel(pkg.name, 20),
        Requests: pkg.requestCount,
        "Paid / Completed": pkg.paidCount,
      })),
    [analytics.topPackages],
  );

  if (!analytics.available) {
    const hasIntroOffer =
      promo.usingIntroPrice &&
      promo.checkoutPriceInCentavos > 0 &&
      promo.checkoutPriceInCentavos < promo.regularPriceInCentavos;
    const discountPercent = hasIntroOffer
      ? Math.round(
          ((promo.regularPriceInCentavos - promo.checkoutPriceInCentavos) /
            promo.regularPriceInCentavos) *
            100,
        )
      : 0;

    return (
      <section
        className="mx-auto grid w-full max-w-3xl gap-6 rounded-card border border-primary/30 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--primary-tint)_45%,var(--card))_0%,color-mix(in_srgb,var(--primary-tint)_22%,var(--card))_100%)] p-6 shadow-card sm:p-8"
        aria-labelledby="locked-analytics-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Lock className="size-3.5 text-link" aria-hidden />
            Premium Analytics
          </span>
          {hasIntroOffer && discountPercent > 0 ? (
            <span className="inline-flex items-center rounded-full border border-link/30 bg-primary-tint/90 px-3 py-1 text-[0.6875rem] font-bold uppercase tracking-[0.04em] text-link">
              {discountPercent}% OFF FIRST MONTH
            </span>
          ) : null}
        </div>

        <div className="grid gap-2">
          <h2
            id="locked-analytics-heading"
            className="text-2xl font-extrabold tracking-tight text-foreground"
          >
            Unlock conversion &amp; earnings analytics
          </h2>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Upgrade to FEASTA Premium to view interactive monthly earnings
            charts, booking funnel conversion rates, and top-performing
            packages.
          </p>
        </div>

        <ul className="grid gap-3 text-sm text-foreground/90 sm:grid-cols-2">
          <li className="flex items-start gap-2.5">
            <TrendingUp
              className="mt-0.5 size-4 shrink-0 text-link"
              strokeWidth={1.75}
              aria-hidden
            />
            <span>Monthly earnings trend chart &amp; exact peso breakdown</span>
          </li>
          <li className="flex items-start gap-2.5">
            <BarChart3
              className="mt-0.5 size-4 shrink-0 text-link"
              strokeWidth={1.75}
              aria-hidden
            />
            <span>Request-to-paid conversion funnel &amp; monthly volume</span>
          </li>
          <li className="flex items-start gap-2.5">
            <InfinityIcon
              className="mt-0.5 size-4 shrink-0 text-link"
              strokeWidth={1.75}
              aria-hidden
            />
            <span>Top packages ranked by inquiries and confirmed bookings</span>
          </li>
          <li className="flex items-start gap-2.5">
            <ImageIcon
              className="mt-0.5 size-4 shrink-0 text-link"
              strokeWidth={1.75}
              aria-hidden
            />
            <span>
              Plus unlimited packages, {promo.premiumGalleryLimit} gallery
              photos &amp; discovery boost
            </span>
          </li>
        </ul>

        <div className="flex flex-wrap items-center gap-4 pt-1">
          <Button
            asChild
            className="h-11 min-h-11 rounded-full px-6 text-sm font-semibold"
          >
            <Link href="/provider/subscription">
              <Crown className="size-4" aria-hidden />
              {hasIntroOffer
                ? `Try first month for only ${formatPeso(promo.checkoutPriceInCentavos)}`
                : "Upgrade to Premium"}
            </Link>
          </Button>
          <p className="text-xs text-muted-foreground">
            {hasIntroOffer
              ? `${formatPeso(promo.checkoutPriceInCentavos)} first month, then ${formatPeso(promo.regularPriceInCentavos)}/mo · Cancel anytime`
              : `${formatPeso(promo.regularPriceInCentavos)}/mo · Cancel anytime`}
          </p>
        </div>
      </section>
    );
  }

  const acceptanceRate =
    analytics.requestCount > 0
      ? Math.round((analytics.acceptedCount / analytics.requestCount) * 1000) /
        10
      : null;

  async function handleExportPdf() {
    if (!printableSpec) return;
    setActionError(null);
    setIsExportingPdf(true);
    try {
      await downloadSubModuleReportPdf({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError("The PDF report could not be generated. Please try again.");
    } finally {
      setIsExportingPdf(false);
    }
  }

  function handlePrintValues() {
    if (!printableSpec) return;
    setActionError(null);
    try {
      printSubModuleReport({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError("Print preview could not be opened. Please try again.");
    }
  }

  return (
    <div className="grid min-w-0 gap-6">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-black tracking-tight text-foreground">
            Performance Analytics
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Conversion funnel, monthly net earnings, and top-performing packages.
          </p>
          {printableSpec ? (
            <p className="mt-1.5 text-xs font-semibold text-primary-strong">
              Period: {printableSpec.periodLabel}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap gap-2" data-print-hidden>
          <Button
            type="button"
            size="compact"
            disabled={!printableSpec || isExportingPdf}
            onClick={() => {
              void handleExportPdf();
            }}
          >
            <FileDown aria-hidden="true" className="size-4" />
            {isExportingPdf ? "Exporting PDF..." : "Export PDF"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={!printableSpec}
            onClick={handlePrintValues}
          >
            <Printer aria-hidden="true" className="size-4" />
            Print
          </Button>
        </div>
      </div>

      {actionError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-medium text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      <section
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Premium analytics KPIs"
      >
        <SummaryCard
          label="Total Requests"
          value={analytics.requestCount.toLocaleString("en-PH")}
          supportingMetric="All booking inquiries received"
          icon={<ClipboardCheck className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Accepted"
          value={analytics.acceptedCount.toLocaleString("en-PH")}
          supportingMetric={
            acceptanceRate !== null
              ? `${acceptanceRate}% acceptance rate`
              : "No request history yet"
          }
          icon={<CheckCircle2 className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Paid / Completed"
          value={analytics.paidOrCompletedCount.toLocaleString("en-PH")}
          supportingMetric={
            analytics.conversionRate !== null
              ? `${analytics.conversionRate}% conversion · ${analytics.completedCount} completed`
              : "No conversions yet"
          }
          icon={<TrendingUp className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Net Earnings"
          value={formatPeso(analytics.totalEarningsInCentavos)}
          supportingMetric="Trusted net earnings recorded"
          icon={<Wallet className="size-5" aria-hidden="true" />}
        />
      </section>

      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        {/* Earnings Trend Area Chart */}
        <ChartContainer
          title="Earnings trend"
          description="Monthly net provider earnings across your recent billing months (Asia/Manila)."
          empty={earningsChartData.length === 0}
          fallbackSummary={
            earningsChartData.length === 0
              ? "No monthly earnings data recorded yet."
              : `Monthly earnings across ${earningsChartData.length} months total ${formatPesoExact(analytics.totalEarningsInCentavos)}.`
          }
          contentClassName="min-h-0"
        >
          <div className="h-[260px] w-full min-w-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={earningsChartData}
                margin={{top: 10, right: 12, bottom: 0, left: 0}}
              >
                <defs>
                  <linearGradient
                    id="feastaProviderEarningsFill"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="5%" stopColor="#087159" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#087159" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#EDEFEF" strokeDasharray="3 4" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  tick={{fill: "#374151", fontSize: 12}}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={formatYAxisPeso}
                  width={56}
                  tick={{fill: "#374151", fontSize: 12}}
                />
                <Tooltip
                  cursor={{stroke: "#D9DEDC", strokeWidth: 1}}
                  formatter={(value) => [
                    formatPesoExact(Number(value)),
                    "Net Earnings",
                  ]}
                  contentStyle={{
                    padding: "10px 12px",
                    border: "1px solid #D9DEDC",
                    borderRadius: "12px",
                    backgroundColor: "#FFFFFF",
                    boxShadow: "0 10px 25px rgba(0, 53, 32, 0.08)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="amountInCentavos"
                  name="Net Earnings"
                  stroke="#087159"
                  strokeWidth={2.5}
                  fill="url(#feastaProviderEarningsFill)"
                  activeDot={{
                    r: 5,
                    fill: "#087159",
                    stroke: "#FFFFFF",
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          {earningsChartData.length > 0 ? (
            <div className="mt-4 border-t border-border/70 pt-3">
              <ul className="grid gap-1.5 text-xs sm:grid-cols-2">
                {earningsChartData.map((row) => (
                  <li
                    key={row.month}
                    className="flex items-center justify-between gap-2 rounded-lg bg-background/70 px-3 py-1.5"
                  >
                    <span className="font-medium text-muted-foreground">
                      {row.label}
                    </span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatPesoExact(row.amountInCentavos)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </ChartContainer>

        {/* Booking Volume & Conversion Bar Chart */}
        <ChartContainer
          title="Booking funnel by month"
          description="Monthly booking requests compared with paid/confirmed and completed events."
          empty={bookingsChartData.length === 0}
          fallbackSummary={
            bookingsChartData.length === 0
              ? "No booking trend history yet."
              : `${analytics.requestCount} total requests with ${analytics.paidOrCompletedCount} paid or completed.`
          }
          contentClassName="min-h-0"
        >
          <div className="h-[260px] w-full min-w-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={bookingsChartData}
                margin={{top: 10, right: 12, bottom: 0, left: 0}}
              >
                <CartesianGrid stroke="#EDEFEF" strokeDasharray="3 4" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  tick={{fill: "#374151", fontSize: 12}}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                  tick={{fill: "#374151", fontSize: 12}}
                />
                <Tooltip
                  cursor={{fill: "rgba(9, 59, 38, 0.05)"}}
                  contentStyle={{
                    padding: "10px 12px",
                    border: "1px solid #D9DEDC",
                    borderRadius: "12px",
                    backgroundColor: "#FFFFFF",
                    boxShadow: "0 10px 25px rgba(0, 53, 32, 0.08)",
                  }}
                />
                <Legend wrapperStyle={{fontSize: 12, paddingTop: 8}} />
                <Bar
                  dataKey="Requests"
                  fill="#B7D7CA"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                />
                <Bar
                  dataKey="Paid / Confirmed"
                  fill="#087159"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                />
                <Bar
                  dataKey="Completed"
                  fill="#093B26"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartContainer>
      </div>

      {/* Top Packages Chart + Exact Breakdown */}
      <ChartContainer
        title="Top packages"
        description="Most requested packages and how many converted into paid or completed bookings."
        empty={topPackagesChartData.length === 0}
        fallbackSummary={
          topPackagesChartData.length === 0
            ? "No package request history yet."
            : `Top requested package is ${topPackagesChartData[0]?.name} with ${topPackagesChartData[0]?.Requests} requests.`
        }
        contentClassName="min-h-0"
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)] lg:items-center">
          <div className="h-[260px] w-full min-w-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topPackagesChartData}
                layout="vertical"
                margin={{top: 4, right: 16, bottom: 4, left: 8}}
              >
                <CartesianGrid
                  stroke="#EDEFEF"
                  strokeDasharray="3 4"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{fill: "#374151", fontSize: 12}}
                />
                <YAxis
                  type="category"
                  dataKey="shortName"
                  axisLine={false}
                  tickLine={false}
                  width={130}
                  tick={{fill: "#123B30", fontSize: 12}}
                />
                <Tooltip
                  cursor={{fill: "rgba(9, 59, 38, 0.05)"}}
                  contentStyle={{
                    padding: "10px 12px",
                    border: "1px solid #D9DEDC",
                    borderRadius: "12px",
                    backgroundColor: "#FFFFFF",
                    boxShadow: "0 10px 25px rgba(0, 53, 32, 0.08)",
                  }}
                />
                <Legend wrapperStyle={{fontSize: 12, paddingTop: 8}} />
                <Bar
                  dataKey="Requests"
                  fill="#B7D7CA"
                  radius={[0, 6, 6, 0]}
                  barSize={14}
                />
                <Bar
                  dataKey="Paid / Completed"
                  fill="#093B26"
                  radius={[0, 6, 6, 0]}
                  barSize={14}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="pb-2 pr-3">Package</th>
                  <th className="pb-2 pr-3 text-right">Requests</th>
                  <th className="pb-2 text-right">Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {analytics.topPackages.map((row) => (
                  <tr key={row.name}>
                    <td className="max-w-[14rem] truncate py-2.5 pr-3 font-medium text-foreground">
                      {row.name}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-foreground">
                      {row.requestCount}
                    </td>
                    <td className="py-2.5 text-right font-semibold tabular-nums text-link">
                      {row.paidCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </ChartContainer>
    </div>
  );
}
