"use client";

import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Crown,
  Image as ImageIcon,
  Infinity as InfinityIcon,
  Lock,
  Printer,
  TrendingUp,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import {useMemo, useRef, useState} from "react";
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

import {loadProviderAnalyticsReportAction} from "@/app/provider/reports/actions";
import {ChartContainer, SummaryCard} from "@/components/data";
import {ProviderReportDateFilterBar} from "@/components/provider/reports/provider-report-date-filter-bar";
import {ReportExportMenu} from "@/components/shared/report-export-menu";
import {Button} from "@/components/ui/button";
import {
  SensitiveAmount,
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {
  DEFAULT_PROVIDER_REPORT_DATE_FILTER,
  validateProviderDateFilter,
  type ProviderReportDateFilter,
} from "@/lib/provider/reports/provider-report-dates";
import {buildProviderAnalyticsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import {
  downloadProviderAnalyticsReportCsv,
  downloadProviderAnalyticsReportExcel,
} from "@/lib/provider/reports/provider-report-spreadsheet";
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

type ProviderPremiumAnalyticsPanelProps = {
  analytics: ProviderSubscriptionAnalytics;
  promo: ProviderPremiumPromo;
};

type TooltipEntry = {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string;
};

function EarningsTooltip({
  active,
  payload,
  label,
  amountsVisible = false,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
  label?: string;
  amountsVisible?: boolean;
}) {
  if (!active || !payload?.length) return null;
  const amount = Number(payload[0]?.value ?? 0);
  const formatted = formatPesoExact(amount);
  return (
    <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs shadow-card">
      <p className="font-semibold text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-black tabular-nums text-primary-strong">
        {amountsVisible ? formatted : maskSensitiveAmount(formatted)}
      </p>
      <p className="text-[11px] text-muted-foreground">Net provider earnings</p>
    </div>
  );
}

function BookingsTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  const requests = Number(
    payload.find((entry) => entry.dataKey === "Requests")?.value ?? 0,
  );
  const paid = Number(
    payload.find((entry) => entry.dataKey === "Paid / Confirmed")?.value ?? 0,
  );
  const completed = Number(
    payload.find((entry) => entry.dataKey === "Completed")?.value ?? 0,
  );
  const rate =
    requests > 0 ? `${((paid / requests) * 100).toFixed(1)}%` : "—";

  return (
    <div className="grid gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2.5 text-xs shadow-card">
      <p className="font-semibold text-foreground">{label}</p>
      <div className="grid gap-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Requests</span>
          <span className="font-bold tabular-nums text-foreground">
            {requests.toLocaleString("en-PH")}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Paid / Confirmed</span>
          <span className="font-bold tabular-nums text-primary">
            {paid.toLocaleString("en-PH")}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Completed</span>
          <span className="font-bold tabular-nums text-primary-strong">
            {completed.toLocaleString("en-PH")}
          </span>
        </div>
      </div>
      <p className="border-t border-border/70 pt-1 text-[11px] font-semibold text-muted-foreground">
        Monthly conversion: <span className="text-primary-strong">{rate}</span>
      </p>
    </div>
  );
}

export function ProviderPremiumAnalyticsPanel({
  analytics: initialAnalytics,
  promo,
}: ProviderPremiumAnalyticsPanelProps) {
  const [analytics, setAnalytics] = useState(initialAnalytics);
  const [draftFilters, setDraftFilters] = useState<ProviderReportDateFilter>(
    initialAnalytics.filters ?? DEFAULT_PROVIDER_REPORT_DATE_FILTER,
  );
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<
    "excel" | "pdf" | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [amountsVisible, setAmountsVisible] = useState(false);
  const requestIdRef = useRef(0);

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

  const earningsHighlights = useMemo(() => {
    if (earningsChartData.length === 0) return null;
    const peak = earningsChartData.reduce((best, item) =>
      item.amountInCentavos > best.amountInCentavos ? item : best,
    );
    const averageInCentavos = Math.round(
      earningsChartData.reduce((sum, item) => sum + item.amountInCentavos, 0) /
        earningsChartData.length,
    );
    return {
      peakLabel: peak.label,
      peakAmountInCentavos: peak.amountInCentavos,
      averageInCentavos,
      monthCount: earningsChartData.length,
    };
  }, [earningsChartData]);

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

  const funnelStages = useMemo(() => {
    const base = analytics.requestCount;
    const pct = (count: number) =>
      base > 0 ? Math.round((count / base) * 1000) / 10 : 0;

    return [
      {
        label: "Requests",
        count: analytics.requestCount,
        percent: base > 0 ? 100 : 0,
        barClassName: "bg-primary/25",
      },
      {
        label: "Accepted",
        count: analytics.acceptedCount,
        percent: pct(analytics.acceptedCount),
        barClassName: "bg-primary/50",
      },
      {
        label: "Paid / Confirmed",
        count: analytics.paidOrCompletedCount,
        percent: pct(analytics.paidOrCompletedCount),
        barClassName: "bg-primary",
      },
      {
        label: "Completed",
        count: analytics.completedCount,
        percent: pct(analytics.completedCount),
        barClassName: "bg-primary-strong",
      },
    ];
  }, [
    analytics.acceptedCount,
    analytics.completedCount,
    analytics.paidOrCompletedCount,
    analytics.requestCount,
  ]);

  const topPackageMaxRequests = useMemo(
    () =>
      analytics.topPackages.reduce(
        (max, pkg) => Math.max(max, pkg.requestCount),
        0,
      ),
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
              Plus expanded package capacity, {promo.premiumGalleryLimit}{" "}
              gallery photos &amp; discovery boost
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

  const activeFilters = analytics.filters ?? DEFAULT_PROVIDER_REPORT_DATE_FILTER;
  const activePeriodLabel =
    analytics.periodLabel ?? printableSpec?.periodLabel ?? "All time";

  const acceptanceRate =
    analytics.requestCount > 0
      ? Math.round((analytics.acceptedCount / analytics.requestCount) * 1000) /
        10
      : null;

  function syncUrl(nextFilters: ProviderReportDateFilter) {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "analytics");
    if (nextFilters.datePreset !== "all_time") {
      params.set("preset", nextFilters.datePreset);
    } else {
      params.delete("preset");
    }
    if (nextFilters.datePreset === "custom" && nextFilters.startDate) {
      params.set("startDate", nextFilters.startDate);
    } else {
      params.delete("startDate");
    }
    if (nextFilters.datePreset === "custom" && nextFilters.endDate) {
      params.set("endDate", nextFilters.endDate);
    } else {
      params.delete("endDate");
    }
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      query ? `${window.location.pathname}?${query}` : window.location.pathname,
    );
  }

  async function fetchAnalytics(nextFilters: ProviderReportDateFilter) {
    const dateError = validateProviderDateFilter(nextFilters);
    if (dateError) {
      setValidationError(dateError);
      return;
    }

    const requestId = ++requestIdRef.current;
    setValidationError(null);
    setLoadError(null);
    setActionError(null);
    setLoading(true);
    syncUrl(nextFilters);

    try {
      const result = await loadProviderAnalyticsReportAction(nextFilters);
      if (requestId !== requestIdRef.current) return;
      setAnalytics(result);
      setDraftFilters(result.filters ?? nextFilters);
    } catch {
      if (requestId !== requestIdRef.current) return;
      setLoadError("Analytics could not be loaded. Please try again.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }

  async function handleExportExcel() {
    if (!analytics.available) return;
    setActionError(null);
    setExportingFormat("excel");
    try {
      await downloadProviderAnalyticsReportExcel({
        analytics,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError(
        "The Excel report could not be generated. Please try again.",
      );
    } finally {
      setExportingFormat(null);
    }
  }

  function handleExportCsv() {
    if (!analytics.available) return;
    setActionError(null);
    try {
      downloadProviderAnalyticsReportCsv({
        analytics,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError(
        "The CSV report could not be generated. Please try again.",
      );
    }
  }

  async function handleExportPdf() {
    if (!printableSpec) return;
    setActionError(null);
    setExportingFormat("pdf");
    try {
      await downloadSubModuleReportPdf({
        ...printableSpec,
        generatedAt: new Date().toISOString(),
      });
    } catch {
      setActionError("The PDF report could not be generated. Please try again.");
    } finally {
      setExportingFormat(null);
    }
  }

  const exportingLabel =
    exportingFormat === "excel"
      ? "Exporting Excel..."
      : exportingFormat === "pdf"
        ? "Exporting PDF..."
        : null;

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
    <div className="grid min-w-0 gap-5">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-foreground">
            Performance Analytics
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Conversion funnel, monthly net earnings, and top-performing packages
            for{" "}
            <span className="font-semibold text-foreground">
              {activePeriodLabel}
            </span>
            .
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-2" data-print-hidden>
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={() => setAmountsVisible((current) => !current)}
          />
          <ReportExportMenu
            disabled={!printableSpec || loading}
            exportingLabel={exportingLabel}
            onExportExcel={() => {
              void handleExportExcel();
            }}
            onExportCsv={handleExportCsv}
            onExportPdf={() => {
              void handleExportPdf();
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={!printableSpec || loading}
            onClick={handlePrintValues}
          >
            <Printer aria-hidden="true" className="size-4" />
            Print
          </Button>
        </div>
      </div>

      <ProviderReportDateFilterBar
        value={draftFilters}
        onChange={setDraftFilters}
        onApply={() => void fetchAnalytics(draftFilters)}
        onReset={() => {
          setDraftFilters(DEFAULT_PROVIDER_REPORT_DATE_FILTER);
          void fetchAnalytics(DEFAULT_PROVIDER_REPORT_DATE_FILTER);
        }}
        loading={loading}
        hasActiveFilters={activeFilters.datePreset !== "all_time"}
        dateLabel="Analytics period"
        startDateLabel="From date"
        endDateLabel="To date"
        ariaLabel="Filter performance analytics"
      />

      {validationError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-semibold text-destructive"
        >
          {validationError}
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
        >
          <span>{loadError}</span>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            onClick={() => void fetchAnalytics(draftFilters)}
          >
            Try again
          </Button>
        </div>
      ) : null}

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
          supportingMetric={`Booking inquiries in ${activePeriodLabel}`}
          icon={<ClipboardCheck className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Accepted"
          value={analytics.acceptedCount.toLocaleString("en-PH")}
          supportingMetric={
            acceptanceRate !== null
              ? `${acceptanceRate}% acceptance rate`
              : "No request history in this period"
          }
          icon={<CheckCircle2 className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Paid / Completed"
          value={analytics.paidOrCompletedCount.toLocaleString("en-PH")}
          supportingMetric={
            analytics.conversionRate !== null
              ? `${analytics.conversionRate}% conversion · ${analytics.completedCount} completed`
              : "No conversions in this period"
          }
          icon={<TrendingUp className="size-5" aria-hidden="true" />}
        />
        <SummaryCard
          label="Net Earnings"
          value={
            <SensitiveAmount
              label="Net Earnings"
              value={formatPeso(analytics.totalEarningsInCentavos)}
              visible={amountsVisible}
              showToggle={false}
            />
          }
          supportingMetric={`Verified platform net earnings after refunds (${activePeriodLabel})`}
          icon={<Wallet className="size-5" aria-hidden="true" />}
        />
      </section>

      <div className="grid min-w-0 gap-6 xl:grid-cols-2">
        {/* Earnings Trend Area Chart */}
        <ChartContainer
          title="Earnings trend"
          description="Monthly net provider earnings recorded in the selected period (Asia/Manila)."
          empty={earningsChartData.length === 0}
          fallbackSummary={
            earningsChartData.length === 0
              ? "No monthly earnings data recorded for this period."
              : `Monthly earnings across ${earningsChartData.length} months total ${formatPesoExact(analytics.totalEarningsInCentavos)}.`
          }
          contentClassName="min-h-0"
        >
          {earningsHighlights ? (
            <dl className="mb-4 grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-secondary/40 px-3.5 py-2.5 text-xs">
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Peak month
                </dt>
                <dd className="mt-0.5 truncate font-bold tabular-nums text-primary-strong">
                  {amountsVisible
                    ? formatPesoExact(earningsHighlights.peakAmountInCentavos)
                    : maskSensitiveAmount("₱")}
                </dd>
                <p className="truncate text-[11px] text-muted-foreground">
                  {earningsHighlights.peakLabel}
                </p>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Monthly avg
                </dt>
                <dd className="mt-0.5 truncate font-bold tabular-nums text-foreground">
                  {amountsVisible
                    ? formatPesoExact(earningsHighlights.averageInCentavos)
                    : maskSensitiveAmount("₱")}
                </dd>
                <p className="text-[11px] text-muted-foreground">
                  {earningsHighlights.monthCount}{" "}
                  {earningsHighlights.monthCount === 1 ? "month" : "months"}
                </p>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Period total
                </dt>
                <dd className="mt-0.5 truncate font-bold tabular-nums text-foreground">
                  {amountsVisible
                    ? formatPesoExact(analytics.totalEarningsInCentavos)
                    : maskSensitiveAmount("₱")}
                </dd>
                <p className="truncate text-[11px] text-muted-foreground">
                  {activePeriodLabel}
                </p>
              </div>
            </dl>
          ) : null}

          <div className="h-[260px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={earningsChartData}
                margin={{top: 8, right: 12, bottom: 0, left: 0}}
              >
                <defs>
                  <linearGradient
                    id="feastaProviderEarningsFill"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="5%"
                      stopColor="var(--primary)"
                      stopOpacity={0.26}
                    />
                    <stop
                      offset="95%"
                      stopColor="var(--primary)"
                      stopOpacity={0.02}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="var(--border)"
                  strokeDasharray="3 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  tick={{fill: "var(--muted-foreground)", fontSize: 12}}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(value: number) =>
                    amountsVisible ? formatYAxisPeso(value) : "₱••••"
                  }
                  width={56}
                  tick={{fill: "var(--muted-foreground)", fontSize: 12}}
                />
                <Tooltip
                  cursor={{stroke: "var(--border)", strokeWidth: 1}}
                  content={<EarningsTooltip amountsVisible={amountsVisible} />}
                />
                <Area
                  type="monotone"
                  dataKey="amountInCentavos"
                  name="Net Earnings"
                  stroke="var(--primary)"
                  strokeWidth={2.5}
                  fill="url(#feastaProviderEarningsFill)"
                  activeDot={{
                    r: 5,
                    fill: "var(--primary)",
                    stroke: "var(--card)",
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </ChartContainer>

        {/* Conversion Funnel & Monthly Booking Volume */}
        <ChartContainer
          title="Booking funnel by month"
          description="Stage conversion across the selected period alongside monthly booking volume."
          empty={bookingsChartData.length === 0}
          fallbackSummary={
            bookingsChartData.length === 0
              ? "No booking trend history in this period."
              : `${analytics.requestCount} requests, ${analytics.acceptedCount} accepted, ${analytics.paidOrCompletedCount} paid or confirmed, and ${analytics.completedCount} completed.`
          }
          contentClassName="min-h-0"
        >
          {analytics.requestCount > 0 ? (
            <ol
              aria-label="Period conversion funnel"
              className="mb-4 grid grid-cols-2 gap-2.5 rounded-xl border border-border/70 bg-secondary/40 p-3 sm:grid-cols-4"
            >
              {funnelStages.map((stage) => (
                <li key={stage.label} className="grid min-w-0 gap-1">
                  <div className="flex items-baseline justify-between gap-1 text-[11px]">
                    <span className="truncate font-semibold text-muted-foreground">
                      {stage.label}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums text-primary-strong">
                      {stage.percent}%
                    </span>
                  </div>
                  <p className="text-base font-black tabular-nums text-foreground">
                    {stage.count.toLocaleString("en-PH")}
                  </p>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/60">
                    <div
                      className={`h-full rounded-full transition-all ${stage.barClassName}`}
                      style={{width: `${Math.max(stage.count > 0 ? 6 : 0, stage.percent)}%`}}
                    />
                  </div>
                </li>
              ))}
            </ol>
          ) : null}

          <div className="h-[220px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={bookingsChartData}
                margin={{top: 8, right: 12, bottom: 0, left: 0}}
                barGap={4}
              >
                <CartesianGrid
                  stroke="var(--border)"
                  strokeDasharray="3 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={10}
                  tick={{fill: "var(--muted-foreground)", fontSize: 12}}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                  tick={{fill: "var(--muted-foreground)", fontSize: 12}}
                />
                <Tooltip
                  cursor={{fill: "color-mix(in srgb, var(--primary) 6%, transparent)"}}
                  content={<BookingsTooltip />}
                />
                <Legend wrapperStyle={{fontSize: 12, paddingTop: 8}} />
                <Bar
                  dataKey="Requests"
                  fill="color-mix(in srgb, var(--primary) 28%, var(--card))"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={22}
                />
                <Bar
                  dataKey="Paid / Confirmed"
                  fill="var(--primary)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={22}
                />
                <Bar
                  dataKey="Completed"
                  fill="var(--primary-strong)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={22}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartContainer>
      </div>

      {/* Unified Top Packages Ranking with Proportional Conversion Bars */}
      <ChartContainer
        title="Top packages"
        description="Most requested packages ranked by inquiry volume, confirmed bookings, and conversion rate."
        empty={analytics.topPackages.length === 0}
        fallbackSummary={
          analytics.topPackages.length === 0
            ? "No package request history in this period."
            : `Top requested package is ${analytics.topPackages[0]?.name} with ${analytics.topPackages[0]?.requestCount} requests.`
        }
        contentClassName="min-h-0"
      >
        <div className="grid gap-3">
          {analytics.topPackages.map((row, index) => {
            const conversionPercent =
              row.requestCount > 0
                ? Math.round((row.paidCount / row.requestCount) * 1000) / 10
                : 0;
            const requestWidth =
              topPackageMaxRequests > 0
                ? Math.max(8, Math.round((row.requestCount / topPackageMaxRequests) * 100))
                : 0;
            const paidWidth =
              row.requestCount > 0
                ? Math.round((row.paidCount / row.requestCount) * 100)
                : 0;

            return (
              <div
                key={row.name}
                className="grid gap-2 rounded-xl border border-border/70 bg-secondary/25 px-4 py-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-tint text-xs font-extrabold tabular-nums text-primary-strong">
                    #{index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-foreground">
                      {row.name}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {row.requestCount.toLocaleString("en-PH")}{" "}
                      {row.requestCount === 1 ? "request" : "requests"} ·{" "}
                      {row.paidCount.toLocaleString("en-PH")} paid / completed
                    </p>
                  </div>
                </div>

                <div className="grid gap-1" aria-hidden="true">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-border/50">
                    <div
                      className="relative h-full overflow-hidden rounded-full bg-primary/25"
                      style={{width: `${requestWidth}%`}}
                    >
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{width: `${paidWidth}%`}}
                      />
                    </div>
                  </div>
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Paid share</span>
                    <span className="tabular-nums">
                      {row.paidCount}/{row.requestCount}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <span className="text-xs font-medium text-muted-foreground sm:hidden">
                    Conversion
                  </span>
                  <span className="inline-flex items-center rounded-full border border-link/25 bg-primary-tint px-2.5 py-0.5 text-xs font-bold tabular-nums text-primary-strong">
                    {conversionPercent.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </ChartContainer>
    </div>
  );
}
