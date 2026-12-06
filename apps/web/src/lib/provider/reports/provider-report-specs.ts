import type {ProviderBooking} from "@/lib/provider/bookings/provider-booking-types";
import type {ProviderEarningsStatement} from "@/lib/provider/payments/provider-earnings-statement-types";
import type {ProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-types";
import type {
  ProviderPayment,
  ProviderPaymentFilter,
  ProviderPaymentSummary,
} from "@/lib/provider/payments/provider-payment-types";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {StructuredReportSpec} from "@/lib/reports/structured-report-types";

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

function formatLabel(value: string): string {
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

function formatIsoDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return value;
  const date = new Date(`${value}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeZone: "Asia/Manila",
  }).format(date);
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

export function buildProviderPaymentsReportSpec(input: {
  payments: readonly ProviderPayment[];
  summary: ProviderPaymentSummary;
  finance: ProviderFinanceOverview;
  statusFilter: ProviderPaymentFilter;
  pageNumber: number;
  hasMore: boolean;
  generatedAt?: string;
}): StructuredReportSpec {
  const statusLabel =
    input.statusFilter === "all"
      ? "All statuses"
      : formatLabel(input.statusFilter);
  const scopeNote =
    input.hasMore || input.pageNumber > 1
      ? `Page ${input.pageNumber} (${formatInteger(input.payments.length)} records shown)`
      : `${formatInteger(input.payments.length)} payment records`;

  const paidOutInCentavos =
    input.finance.earningSummary.paidAmountInCentavos > 0
      ? input.finance.earningSummary.paidAmountInCentavos
      : input.finance.settlementSummary.paidOutAmountInCentavos;
  const pendingInCentavos = input.finance.earningSummary.pendingAmountInCentavos;
  const availableInCentavos =
    input.finance.earningSummary.availableAmountInCentavos;
  const totalNetEarningsInCentavos =
    pendingInCentavos + availableInCentavos + paidOutInCentavos;

  return {
    fileSlug: "feasta-provider-payments-report",
    title: "Provider Payments Report",
    subtitle:
      "Customer payment activity, reconciled net earnings, payouts, and refund reversals.",
    periodLabel: "Current payment records",
    filterSummary: `Status: ${statusLabel} | ${scopeNote}`,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    footerLabel: PROVIDER_FOOTER_LABEL,
    emptyMessage: "No customer payments match the selected status filter.",
    summary: [
      {
        label: "Total Net Earnings",
        value: formatPesoFromCentavos(totalNetEarningsInCentavos),
      },
      {
        label: "Available for Withdrawal",
        value: formatPesoFromCentavos(availableInCentavos),
      },
      {
        label: "Pending Release",
        value: formatPesoFromCentavos(pendingInCentavos),
      },
      {
        label: "Paid Out & Withdrawn",
        value: formatPesoFromCentavos(paidOutInCentavos),
      },
      {
        label: "Refund Reversals",
        value: formatPesoFromCentavos(
          input.finance.earningSummary.reversedAmountInCentavos,
        ),
      },
    ],
    columns: [
      {key: "customer", header: "Customer", weight: 1.4},
      {key: "eventService", header: "Event / Service", weight: 1.8},
      {key: "eventDate", header: "Event Date", weight: 1.05},
      {key: "paymentType", header: "Type", weight: 0.95},
      {key: "amount", header: "Customer Paid", weight: 1.15, align: "right"},
      {key: "providerNet", header: "Provider Net", weight: 1.15, align: "right"},
      {key: "status", header: "Status", weight: 0.95},
      {key: "activityDate", header: "Activity Date", weight: 1.35},
    ],
    rows: input.payments.map((payment) => ({
      customer: payment.customerDisplayName,
      eventService: `${formatLabel(payment.eventType)} — ${payment.serviceSummary}`,
      eventDate: formatManilaDate(payment.eventDate),
      paymentType: formatLabel(payment.paymentType),
      amount: formatPesoFromCentavos(payment.amountInCentavos),
      providerNet:
        payment.providerNetAmountInCentavos !== null
          ? formatPesoFromCentavos(payment.providerNetAmountInCentavos)
          : payment.formattedProviderNetAmount ?? "—",
      status: paymentStatusLabel(payment),
      activityDate: formatManilaDateTime(paymentActivityDate(payment)),
    })),
  };
}

export function buildProviderCompletedBookingsReportSpec(input: {
  bookings: readonly ProviderBooking[];
  dateFrom: string;
  dateTo: string;
  generatedAt?: string;
}): StructuredReportSpec {
  const periodLabel =
    input.dateFrom && input.dateTo
      ? `${formatIsoDate(input.dateFrom)} – ${formatIsoDate(input.dateTo)}`
      : input.dateFrom
        ? `From ${formatIsoDate(input.dateFrom)}`
        : input.dateTo
          ? `Through ${formatIsoDate(input.dateTo)}`
          : "All completed events";

  const totalGuests = input.bookings.reduce(
    (sum, booking) => sum + (booking.guestCount || 0),
    0,
  );
  const totalNetPesos = input.bookings.reduce(
    (sum, booking) => sum + (booking.providerNetAmount || 0),
    0,
  );

  return {
    fileSlug: "feasta-provider-completed-bookings-report",
    title: "Completed Bookings Report",
    subtitle:
      "Fulfilled customer event bookings with guest counts and provider net totals.",
    periodLabel,
    filterSummary: `Status: Completed | ${formatInteger(input.bookings.length)} records`,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    footerLabel: PROVIDER_FOOTER_LABEL,
    emptyMessage: "No completed bookings match the selected date range.",
    summary: [
      {
        label: "Completed Bookings",
        value: formatInteger(input.bookings.length),
      },
      {
        label: "Total Guests Served",
        value: `${formatInteger(totalGuests)} pax`,
      },
      {
        label: "Total Provider Net",
        value: formatPeso(totalNetPesos),
      },
    ],
    columns: [
      {key: "customer", header: "Customer", weight: 1.35},
      {key: "eventType", header: "Event Type", weight: 1.0},
      {key: "packageName", header: "Package / Service", weight: 1.85},
      {key: "eventDate", header: "Event Date", weight: 1.3},
      {key: "guests", header: "Guests", weight: 0.75, align: "right"},
      {key: "providerNet", header: "Provider Net", weight: 1.15, align: "right"},
      {key: "completedAt", header: "Completed At", weight: 1.25},
    ],
    rows: input.bookings.map((booking) => ({
      customer: booking.customerDisplayName,
      eventType: formatLabel(booking.eventType),
      packageName: booking.packageName ?? booking.serviceSummary,
      eventDate: booking.eventTime
        ? `${formatManilaDate(booking.eventDate)} · ${booking.eventTime}`
        : formatManilaDate(booking.eventDate),
      guests: `${formatInteger(booking.guestCount)} pax`,
      providerNet: formatPeso(booking.providerNetAmount),
      completedAt: formatManilaDateTime(booking.completedAt),
    })),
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
    months.length >= 2
      ? `${formatMonthKey(months[0])} – ${formatMonthKey(months[months.length - 1])}`
      : months.length === 1
        ? formatMonthKey(months[0])
        : "All available history";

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
