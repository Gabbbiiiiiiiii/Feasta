import type {ProviderEarningsStatement} from "@/lib/provider/payments/provider-earnings-statement-types";
import {formatPaymentPurpose} from "@/lib/payments/payment-purpose";
import {formatEventTimeRange} from "@/lib/presentation/event-time";
import type {ProviderPayment} from "@/lib/provider/payments/provider-payment-types";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {StructuredReportSpec} from "@/lib/reports/structured-report-types";

import type {ProviderCompletedBookingsReportPayload} from "./provider-completed-bookings-report-types";
import type {ProviderPaymentsReportPayload} from "./provider-payments-report-types";
import type {ProviderReportArchiveExportMetadata} from "./provider-report-archive-types";

const PROVIDER_FOOTER_LABEL = "FEASTA Provider Report — Confidential";

function formatPesoFromCentavos(centavos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

function formatPeso(pesos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pesos)}`;
}

function formatInteger(value: number): string {
  return new Intl.NumberFormat("en-PH").format(value);
}

function formatLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return value
    .replace(/[_-]+/gu, " ")
    .replace(/\b\w/gu, (char) => char.toUpperCase());
}

function formatManilaDate(value: string | null): string {
  if (!value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(new Date(ms));
}

function formatManilaDateTime(value: string | null): string {
  if (!value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(new Date(ms));
}

function formatMonthKey(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/u.exec(monthKey);
  if (!match) return monthKey;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function paymentActivityDate(payment: ProviderPayment): string {
  if (payment.status === "paid" && payment.paidAt) return payment.paidAt;
  if (payment.status === "failed" && payment.failedAt) return payment.failedAt;
  if (payment.status === "expired" && payment.expiredAt) return payment.expiredAt;
  if (payment.status === "refunded" && payment.refundedAt) {
    return payment.refundedAt;
  }
  return payment.updatedAt ?? payment.createdAt;
}

function paymentStatusLabel(payment: ProviderPayment): string {
  if (payment.refundStatus === "completed") return "Refunded";
  if (payment.refundStatus === "requested" || payment.refundStatus === "processing") {
    return `Refund ${formatLabel(payment.refundStatus)}`;
  }
  return formatLabel(payment.status);
}

function applyArchiveMetadataToProviderSpec(
  spec: StructuredReportSpec,
  archiveMetadata?: ProviderReportArchiveExportMetadata,
): StructuredReportSpec {
  if (!archiveMetadata) return spec;
  const archivedDateLabel = (() => {
    const parsed = new Date(archiveMetadata.archivedAt);
    if (Number.isNaN(parsed.getTime())) return archiveMetadata.archivedAt;
    return new Intl.DateTimeFormat("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Manila",
    }).format(parsed);
  })();
  return {
    ...spec,
    fileSlug: `${spec.fileSlug}-archive-${archiveMetadata.archiveId.slice(0, 8)}`,
    title: `${spec.title} (Archived Snapshot)`,
    filterSummary: `${spec.filterSummary} | Archived: ${archivedDateLabel} | Retain until: ${archiveMetadata.retainUntilLabel}`,
    footerLabel: `FEASTA Provider Archived Payment Report (${archiveMetadata.archiveId}) - Retain until ${archiveMetadata.retainUntilLabel}`,
  };
}

export function buildProviderPaymentsReportSpec(
  payload: ProviderPaymentsReportPayload,
  archiveMetadata?: ProviderReportArchiveExportMetadata,
): StructuredReportSpec {
  const statusLabel =
    payload.filters.status === "all"
      ? "All statuses"
      : formatLabel(payload.filters.status);

  const baseSpec: StructuredReportSpec = {
    fileSlug: "feasta-provider-payments-report",
    title: "Provider Payments Report",
    subtitle:
      "Customer payment activity, provider earnings, refund reversals, and net earnings for the selected period.",
    periodLabel: payload.periodLabel,
    filterSummary: `Status: ${statusLabel} | ${formatInteger(payload.summary.paymentCount)} ${payload.summary.paymentCount === 1 ? "payment" : "payments"}`,
    generatedAt: payload.generatedAt,
    footerLabel: PROVIDER_FOOTER_LABEL,
    emptyMessage: "No customer payments match the selected period and status filter.",
    summary: [
      {
        label: "Payments",
        value: formatInteger(payload.summary.paymentCount),
      },
      {
        label: "Earned",
        value: formatPesoFromCentavos(payload.summary.providerEarnedInCentavos),
      },
      {
        label: "Refunded / Reversed",
        value: formatPesoFromCentavos(payload.summary.providerReversedInCentavos),
      },
      {
        label: "Net Earnings",
        value: formatPesoFromCentavos(payload.summary.providerNetInCentavos),
      },
    ],
    columns: [
      {key: "paymentId", header: "Payment Ref", weight: 1.1},
      {key: "customer", header: "Customer", weight: 1.3},
      {key: "eventService", header: "Event / Service", weight: 1.65},
      {key: "eventDate", header: "Event Date", weight: 0.95},
      {key: "paymentType", header: "Type", weight: 0.9},
      {key: "amount", header: "Customer Paid", weight: 1.0, align: "right"},
      {key: "earned", header: "Earned", weight: 0.95, align: "right"},
      {key: "reversed", header: "Reversed", weight: 0.9, align: "right"},
      {key: "net", header: "Net Earnings", weight: 0.95, align: "right"},
      {key: "status", header: "Status", weight: 0.85},
      {key: "activityDate", header: "Activity Date", weight: 1.15},
    ],
    rows: payload.rows.map((payment) => ({
      paymentId: payment.paymentId,
      customer: payment.customerDisplayName,
      eventService: `${formatLabel(payment.eventType)} — ${payment.serviceSummary}`,
      eventDate: formatManilaDate(payment.eventDate),
      paymentType: formatPaymentPurpose(payment),
      amount: formatPesoFromCentavos(payment.amountInCentavos),
      earned: formatPesoFromCentavos(payment.providerEarnedInCentavos),
      reversed: formatPesoFromCentavos(payment.providerReversedInCentavos),
      net: formatPesoFromCentavos(payment.providerNetAfterReversalsInCentavos),
      status: paymentStatusLabel(payment),
      activityDate: formatManilaDateTime(
        payment.activityDate ?? paymentActivityDate(payment),
      ),
    })),
  };

  return applyArchiveMetadataToProviderSpec(baseSpec, archiveMetadata);
}

export function buildProviderCompletedBookingsReportSpec(
  payload: ProviderCompletedBookingsReportPayload,
): StructuredReportSpec {
  return {
    fileSlug: "feasta-provider-completed-bookings-report",
    title: "Completed Bookings Report",
    subtitle:
      "Fulfilled event records and completed booking value (provider share of completed events only).",
    periodLabel: payload.periodLabel,
    filterSummary: `Status: Completed | ${formatInteger(payload.summary.completedCount)} ${payload.summary.completedCount === 1 ? "booking" : "bookings"}`,
    generatedAt: payload.generatedAt,
    footerLabel: PROVIDER_FOOTER_LABEL,
    emptyMessage: "No completed bookings match the selected date range.",
    summary: [
      {
        label: "Completed Bookings",
        value: formatInteger(payload.summary.completedCount),
      },
      {
        label: "Completed Booking Value",
        value: formatPeso(payload.summary.totalNetPesos),
      },
    ],
    columns: [
      {key: "customer", header: "Customer", weight: 1.35},
      {key: "eventType", header: "Event Type", weight: 1.0},
      {key: "packageName", header: "Package / Service", weight: 1.85},
      {key: "eventDate", header: "Event Date", weight: 1.3},
      {key: "guests", header: "Guests", weight: 0.75, align: "right"},
      {key: "providerNet", header: "Booking Value", weight: 1.15, align: "right"},
      {key: "completedAt", header: "Completed At", weight: 1.25},
    ],
    rows: payload.rows.map((booking) => {
      const timeLabel =
        formatEventTimeRange(booking.eventTime, booking.eventEndTime) ||
        booking.eventTime;
      return {
        customer: booking.customerDisplayName,
        eventType: formatLabel(booking.eventType),
        packageName: booking.packageName ?? booking.serviceSummary,
        eventDate: timeLabel
          ? `${formatManilaDate(booking.eventDate)} · ${timeLabel}`
          : formatManilaDate(booking.eventDate),
        guests: `${formatInteger(booking.guestCount)} pax`,
        providerNet: formatPeso(booking.providerNetAmount),
        completedAt: formatManilaDateTime(booking.completedAt),
      };
    }),
  };
}

export function buildProviderAnalyticsReportSpec(input: {
  analytics: ProviderSubscriptionAnalytics;
  generatedAt?: string;
}): StructuredReportSpec {
  const {analytics} = input;

  const months = Array.from(
    new Set([
      ...analytics.bookingsTrend.map((point) => point.month),
      ...analytics.earningsTrend.map((point) => point.month),
    ]),
  ).sort((left, right) => left.localeCompare(right));

  const bookingsByMonth = new Map(
    analytics.bookingsTrend.map((point) => [point.month, point]),
  );
  const earningsByMonth = new Map(
    analytics.earningsTrend.map((point) => [
      point.month,
      point.amountInCentavos,
    ]),
  );

  const periodLabel =
    analytics.periodLabel ??
    (months.length >= 2
      ? `${formatMonthKey(months[0])} – ${formatMonthKey(months[months.length - 1])}`
      : months.length === 1
        ? formatMonthKey(months[0])
        : "All time");

  const acceptanceRate =
    analytics.requestCount > 0
      ? `${(Math.round((analytics.acceptedCount / analytics.requestCount) * 1000) / 10).toFixed(1)}%`
      : "—";
  const conversionLabel =
    analytics.conversionRate !== null
      ? `${analytics.conversionRate.toFixed(1)}%`
      : "—";

  return {
    fileSlug: "feasta-provider-analytics-report",
    title: "Provider Performance & Analytics Report",
    subtitle:
      "Monthly booking funnel, net earnings trend, and top-performing packages.",
    periodLabel,
    filterSummary: "Tier: FEASTA Premium | Source: Verified bookings & earnings",
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    footerLabel: PROVIDER_FOOTER_LABEL,
    tableTitle: "Monthly Bookings & Earnings Trend",
    emptyMessage: "No monthly booking or earnings activity recorded yet.",
    summary: [
      {
        label: "Total Requests",
        value: formatInteger(analytics.requestCount),
      },
      {
        label: "Accepted",
        value: `${formatInteger(analytics.acceptedCount)} (${acceptanceRate})`,
      },
      {
        label: "Paid / Completed",
        value: `${formatInteger(analytics.paidOrCompletedCount)} (${conversionLabel})`,
      },
      {
        label: "Net Earnings",
        value: formatPesoFromCentavos(analytics.totalEarningsInCentavos),
      },
    ],
    columns: [
      {key: "month", header: "Month", weight: 1.3},
      {key: "requests", header: "Requests", weight: 0.9, align: "right"},
      {key: "paid", header: "Paid / Confirmed", weight: 1.1, align: "right"},
      {key: "completed", header: "Completed", weight: 0.9, align: "right"},
      {key: "earnings", header: "Net Earnings", weight: 1.4, align: "right"},
    ],
    rows: months.map((month) => {
      const bookingPoint = bookingsByMonth.get(month);
      const earningsCentavos = earningsByMonth.get(month) ?? 0;
      return {
        month: formatMonthKey(month),
        requests: formatInteger(bookingPoint?.requestCount ?? 0),
        paid: formatInteger(bookingPoint?.paidCount ?? 0),
        completed: formatInteger(bookingPoint?.completedCount ?? 0),
        earnings: formatPesoFromCentavos(earningsCentavos),
      };
    }),
    extraSections: [
      {
        title: "Top Packages",
        emptyMessage: "No package request history yet.",
        columns: [
          {key: "rank", header: "#", weight: 0.45, align: "right"},
          {key: "packageName", header: "Package", weight: 2.5},
          {key: "requests", header: "Requests", weight: 0.9, align: "right"},
          {key: "paid", header: "Paid / Completed", weight: 1.05, align: "right"},
          {
            key: "conversion",
            header: "Conversion Rate",
            weight: 1.0,
            align: "right",
          },
        ],
        rows: analytics.topPackages.map((pkg, index) => ({
          rank: String(index + 1),
          packageName: pkg.name,
          requests: formatInteger(pkg.requestCount),
          paid: formatInteger(pkg.paidCount),
          conversion:
            pkg.requestCount > 0
              ? `${(Math.round((pkg.paidCount / pkg.requestCount) * 1000) / 10).toFixed(1)}%`
              : "0.0%",
        })),
      },
    ],
  };
}

export function buildProviderEarningsStatementReportSpec(
  statement: ProviderEarningsStatement,
): StructuredReportSpec {
  const taxNoteParts: string[] = [];
  if (statement.totals.providerVatComponentInCentavos > 0) {
    taxNoteParts.push(
      `Provider VAT component: ${formatPesoFromCentavos(statement.totals.providerVatComponentInCentavos)}`,
    );
  }
  if (statement.totals.withholdingDeductedInCentavos > 0) {
    taxNoteParts.push(
      `Withholding deducted: ${formatPesoFromCentavos(statement.totals.withholdingDeductedInCentavos)}`,
    );
  }
  const filterSummary = [
    `Provider: ${statement.providerName}`,
    `${formatInteger(statement.rows.length)} earning ${statement.rows.length === 1 ? "record" : "records"}`,
    ...taxNoteParts,
  ].join(" | ");

  return {
    fileSlug: `feasta-provider-earnings-statement-${statement.period.month}`,
    title: "Provider Earnings Statement",
    subtitle: `${statement.providerName} — ${statement.period.label}`,
    periodLabel: statement.period.label,
    filterSummary,
    generatedAt: statement.generatedAt,
    footerLabel: `${PROVIDER_FOOTER_LABEL} | Not a statutory fiscal document`,
    emptyMessage:
      statement.period.month === "all"
        ? "No Provider earnings have been recorded yet."
        : "No Provider earnings were recorded for this statement month.",
    summary: [
      {
        label: "Original Provider Earnings",
        value: formatPesoFromCentavos(
          statement.totals.originalProviderEarningInCentavos,
        ),
      },
      {
        label: "Reversed by Refunds",
        value: formatPesoFromCentavos(
          statement.totals.providerEarningReversedInCentavos,
        ),
      },
      {
        label: "Net Provider Earnings",
        value: formatPesoFromCentavos(
          statement.totals.netProviderEarningInCentavos,
        ),
      },
      {
        label: "Total Paid Out",
        value: formatPesoFromCentavos(
          statement.totals.settlementPaidOutInCentavos,
        ),
      },
    ],
    columns: [
      {key: "date", header: "Date", weight: 1.35},
      {key: "source", header: "Source", weight: 1.25},
      {key: "status", header: "Status", weight: 0.9},
      {key: "original", header: "Original Earning", weight: 1.15, align: "right"},
      {key: "reversed", header: "Reversed", weight: 1.0, align: "right"},
      {key: "net", header: "Net Earning", weight: 1.15, align: "right"},
      {key: "paidOut", header: "Paid Out", weight: 1.15, align: "right"},
    ],
    rows: statement.rows.map((row) => ({
      date: formatManilaDateTime(row.createdAt),
      source:
        row.economicSource === "payment_default_reservation_compensation"
          ? "Reservation compensation"
          : "Service earnings",
      status: formatLabel(row.status),
      original: formatPesoFromCentavos(row.earningAmountInCentavos),
      reversed: formatPesoFromCentavos(row.reversedAmountInCentavos),
      net: formatPesoFromCentavos(row.netEarningAmountInCentavos),
      paidOut: formatPesoFromCentavos(
        row.settlement?.paidOutAmountInCentavos ?? 0,
      ),
    })),
  };
}
