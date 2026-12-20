import type {Cell, Row, Worksheet} from "exceljs";

import {
  escapeSpreadsheetCsvCell,
  safeExcelText,
  type SpreadsheetCellValue,
  type SpreadsheetColumnKind,
  type SpreadsheetColumnSpec,
  type SpreadsheetSummaryItem,
} from "@/lib/admin/reports/admin-report-spreadsheet";
import {formatPaymentPurpose} from "@/lib/payments/payment-purpose";
import {formatEventTimeRange} from "@/lib/presentation/event-time";
import type {ProviderPayment} from "@/lib/provider/payments/provider-payment-types";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";

import type {ProviderCompletedBookingsReportPayload} from "./provider-completed-bookings-report-types";
import type {ProviderPaymentsReportPayload} from "./provider-payments-report-types";
import type {ProviderReportArchiveExportMetadata} from "./provider-report-archive-types";

const EXCEL_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CSV_MIME_TYPE = "text/csv;charset=utf-8";
const MANILA_TIME_ZONE = "Asia/Manila";

// FEASTA Emerald brand palette (matching admin-report-spreadsheet.ts and admin-report-pdf.ts).
const EMERALD = "FF087159";
const EMERALD_DARK = "FF044234";
const EMERALD_TINT = "FFEDF7F4";
const SURFACE_SUBTLE = "FFF7F9F8";
const BORDER_COLOR = "FFD6DEDB";
const INK_PRIMARY = "FF1C2421";
const INK_MUTED = "FF61706B";

type ProviderSpreadsheetColumnSpec = SpreadsheetColumnSpec & {
  totalOverride?: number;
};

export type ProviderSpreadsheetSectionSpec = {
  title: string;
  emptyMessage?: string;
  columns: ProviderSpreadsheetColumnSpec[];
  rows: Array<Record<string, SpreadsheetCellValue>>;
};

export type ProviderReportSpreadsheetSpec = {
  sheetName: string;
  fileSlug: string;
  title: string;
  subtitle: string;
  periodLabel: string;
  filterSummary: string;
  generatedAt: string;
  tableHeading?: string;
  emptyMessage?: string;
  archiveMetadata?: ProviderReportArchiveExportMetadata;
  summary: SpreadsheetSummaryItem[];
  columns: ProviderSpreadsheetColumnSpec[];
  rows: Array<Record<string, SpreadsheetCellValue>>;
  extraSections?: readonly ProviderSpreadsheetSectionSpec[];
};

export type ProviderReportExcelExport = {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
};

export type ProviderReportCsvExport = {
  content: string;
  fileName: string;
  mimeType: "text/csv;charset=utf-8";
};

function centavosToPesos(centavos: number): number {
  return Math.round(centavos) / 100;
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
    timeZone: MANILA_TIME_ZONE,
  }).format(new Date(ms));
}

function formatManilaDateTime(value: string | null): string {
  if (!value) return "—";
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return value;
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: MANILA_TIME_ZONE,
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
  if (payment.status === "expired" && payment.expiredAt) {
    return payment.expiredAt;
  }
  if (payment.status === "refunded" && payment.refundedAt) {
    return payment.refundedAt;
  }
  return payment.updatedAt ?? payment.createdAt;
}

function paymentStatusLabel(payment: ProviderPayment): string {
  if (payment.refundStatus === "completed") return "Refunded";
  if (
    payment.refundStatus === "requested" ||
    payment.refundStatus === "processing"
  ) {
    return `Refund ${formatLabel(payment.refundStatus)}`;
  }
  return formatLabel(payment.status);
}

export function buildProviderPaymentsSpreadsheetSpec(
  payload: ProviderPaymentsReportPayload,
  archiveMetadata?: ProviderReportArchiveExportMetadata,
): ProviderReportSpreadsheetSpec {
  const statusLabel =
    payload.filters.status === "all"
      ? "All statuses"
      : formatLabel(payload.filters.status);
  const archiveSlugSuffix = archiveMetadata
    ? `-archive-${archiveMetadata.archiveId.slice(0, 8)}`
    : "";

  return {
    sheetName: "Payments Report",
    fileSlug: `feasta-provider-payments-report${archiveSlugSuffix}`,
    title: archiveMetadata
      ? `${archiveMetadata.title} (Archived)`
      : "Provider Payments Report",
    subtitle:
      "Customer payment activity, provider earnings, refund reversals, and net earnings for the selected period.",
    periodLabel: payload.periodLabel,
    filterSummary: `Status: ${statusLabel} | ${new Intl.NumberFormat("en-PH").format(payload.summary.paymentCount)} ${payload.summary.paymentCount === 1 ? "payment" : "payments"}`,
    generatedAt: payload.generatedAt,
    tableHeading: "Payment records",
    emptyMessage:
      "No customer payments match the selected period and status filter.",
    archiveMetadata,
    summary: [
      {
        label: "Payments",
        value: payload.summary.paymentCount,
        kind: "integer",
      },
      {
        label: "Earned",
        value: centavosToPesos(payload.summary.providerEarnedInCentavos),
        kind: "currency",
      },
      {
        label: "Refunded / Reversed",
        value: centavosToPesos(payload.summary.providerReversedInCentavos),
        kind: "currency",
      },
      {
        label: "Net Earnings",
        value: centavosToPesos(payload.summary.providerNetInCentavos),
        kind: "currency",
      },
    ],
    columns: [
      {key: "activityDate", header: "Activity Date", kind: "text", width: 22},
      {key: "paymentId", header: "Payment ID", kind: "text", width: 28},
      {key: "customer", header: "Customer", kind: "text", width: 24},
      {key: "eventService", header: "Event / Service", kind: "text", width: 32},
      {key: "eventDate", header: "Event Date", kind: "text", width: 16},
      {key: "paymentType", header: "Type", kind: "text", width: 20},
      {
        key: "customerPaid",
        header: "Customer Paid",
        csvHeader: "Customer Paid (PHP)",
        kind: "currency",
        width: 18,
        sumInTotal: true,
        totalOverride: centavosToPesos(payload.summary.grossCustomerPaidInCentavos),
      },
      {
        key: "earned",
        header: "Earned",
        csvHeader: "Earned (PHP)",
        kind: "currency",
        width: 18,
        sumInTotal: true,
      },
      {
        key: "reversed",
        header: "Reversed",
        csvHeader: "Reversed (PHP)",
        kind: "currency",
        width: 18,
        sumInTotal: true,
      },
      {
        key: "netEarnings",
        header: "Net Earnings",
        csvHeader: "Net Earnings (PHP)",
        kind: "currency",
        width: 18,
        sumInTotal: true,
      },
      {key: "status", header: "Status", kind: "text", width: 18},
    ],
    rows: payload.rows.map((payment) => ({
      activityDate: formatManilaDateTime(
        payment.activityDate ?? paymentActivityDate(payment),
      ),
      paymentId: payment.paymentId,
      customer: payment.customerDisplayName,
      eventService: `${formatLabel(payment.eventType)} — ${payment.serviceSummary}`,
      eventDate: formatManilaDate(payment.eventDate),
      paymentType: formatPaymentPurpose(payment),
      customerPaid: centavosToPesos(payment.amountInCentavos),
      earned: centavosToPesos(payment.providerEarnedInCentavos),
      reversed: centavosToPesos(payment.providerReversedInCentavos),
      netEarnings: centavosToPesos(payment.providerNetAfterReversalsInCentavos),
      status: paymentStatusLabel(payment),
    })),
  };
}

export function buildProviderCompletedBookingsSpreadsheetSpec(
  payload: ProviderCompletedBookingsReportPayload,
): ProviderReportSpreadsheetSpec {
  return {
    sheetName: "Completed Bookings",
    fileSlug: "feasta-provider-completed-bookings-report",
    title: "Completed Bookings Report",
    subtitle:
      "Fulfilled event records and completed booking value (provider share of completed events only).",
    periodLabel: payload.periodLabel,
    filterSummary: `Status: Completed | ${new Intl.NumberFormat("en-PH").format(payload.summary.completedCount)} ${payload.summary.completedCount === 1 ? "booking" : "bookings"}`,
    generatedAt: payload.generatedAt,
    tableHeading: "Completed booking records",
    emptyMessage: "No completed bookings match the selected date range.",
    summary: [
      {
        label: "Completed Bookings",
        value: payload.summary.completedCount,
        kind: "integer",
      },
      {
        label: "Completed Booking Value",
        value: Math.round(payload.summary.totalNetPesos * 100) / 100,
        kind: "currency",
      },
    ],
    columns: [
      {key: "customer", header: "Customer", kind: "text", width: 24},
      {key: "eventType", header: "Event Type", kind: "text", width: 18},
      {
        key: "packageName",
        header: "Package / Service",
        kind: "text",
        width: 30,
      },
      {key: "eventDate", header: "Event Date", kind: "text", width: 24},
      {
        key: "guests",
        header: "Guests",
        kind: "integer",
        width: 12,
        sumInTotal: true,
      },
      {
        key: "bookingValue",
        header: "Booking Value",
        csvHeader: "Booking Value (PHP)",
        kind: "currency",
        width: 18,
        sumInTotal: true,
      },
      {key: "completedAt", header: "Completed At", kind: "text", width: 22},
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
        guests: booking.guestCount,
        bookingValue: Math.round(booking.providerNetAmount * 100) / 100,
        completedAt: formatManilaDateTime(booking.completedAt),
      };
    }),
  };
}

export function buildProviderAnalyticsSpreadsheetSpec(input: {
  analytics: ProviderSubscriptionAnalytics;
  generatedAt?: string;
}): ProviderReportSpreadsheetSpec {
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

  return {
    sheetName: "Performance Analytics",
    fileSlug: "feasta-provider-analytics-report",
    title: "Provider Performance & Analytics Report",
    subtitle:
      "Monthly booking funnel, net earnings trend, and top-performing packages.",
    periodLabel,
    filterSummary: "Tier: FEASTA Premium | Source: Verified bookings & earnings",
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    tableHeading: "Monthly Bookings & Earnings Trend",
    emptyMessage: "No monthly booking or earnings activity recorded yet.",
    summary: [
      {
        label: "Total Requests",
        value: analytics.requestCount,
        kind: "integer",
      },
      {
        label: "Accepted",
        value: analytics.acceptedCount,
        kind: "integer",
      },
      {
        label: "Paid / Completed",
        value: analytics.paidOrCompletedCount,
        kind: "integer",
      },
      {
        label: "Completed",
        value: analytics.completedCount,
        kind: "integer",
      },
      ...(analytics.conversionRate !== null
        ? [
            {
              label: "Conversion Rate",
              value: analytics.conversionRate / 100,
              kind: "percent" as const,
            },
          ]
        : []),
      {
        label: "Net Earnings",
        value: centavosToPesos(analytics.totalEarningsInCentavos),
        kind: "currency",
      },
    ],
    columns: [
      {key: "month", header: "Month", kind: "text", width: 20},
      {
        key: "requests",
        header: "Requests",
        kind: "integer",
        width: 14,
        sumInTotal: true,
      },
      {
        key: "paid",
        header: "Paid / Confirmed",
        kind: "integer",
        width: 18,
        sumInTotal: true,
      },
      {
        key: "completed",
        header: "Completed",
        kind: "integer",
        width: 14,
        sumInTotal: true,
      },
      {
        key: "earnings",
        header: "Net Earnings",
        csvHeader: "Net Earnings (PHP)",
        kind: "currency",
        width: 18,
        sumInTotal: true,
      },
    ],
    rows: months.map((month) => {
      const bookingPoint = bookingsByMonth.get(month);
      const earningsCentavos = earningsByMonth.get(month) ?? 0;
      return {
        month: formatMonthKey(month),
        requests: bookingPoint?.requestCount ?? 0,
        paid: bookingPoint?.paidCount ?? 0,
        completed: bookingPoint?.completedCount ?? 0,
        earnings: centavosToPesos(earningsCentavos),
      };
    }),
    extraSections: [
      {
        title: "Top Packages",
        emptyMessage: "No package request history yet.",
        columns: [
          {key: "rank", header: "Rank", kind: "integer", width: 10},
          {key: "packageName", header: "Package", kind: "text", width: 32},
          {
            key: "requests",
            header: "Requests",
            kind: "integer",
            width: 14,
            sumInTotal: true,
          },
          {
            key: "paid",
            header: "Paid / Completed",
            kind: "integer",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "conversion",
            header: "Conversion Rate",
            csvHeader: "Conversion Rate (%)",
            kind: "percent",
            width: 18,
          },
        ],
        rows: analytics.topPackages.map((pkg, index) => ({
          rank: index + 1,
          packageName: pkg.name,
          requests: pkg.requestCount,
          paid: pkg.paidCount,
          conversion:
            pkg.requestCount > 0 ? pkg.paidCount / pkg.requestCount : 0,
        })),
      },
    ],
  };
}

export async function createProviderReportExcel(
  spec: ProviderReportSpreadsheetSpec,
): Promise<ProviderReportExcelExport> {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "FEASTA Provider Portal";
  const generatedDate = new Date(spec.generatedAt);
  if (!Number.isNaN(generatedDate.getTime())) {
    workbook.created = generatedDate;
    workbook.modified = generatedDate;
  }
  workbook.title = spec.title;
  workbook.subject = `${spec.title} - ${spec.periodLabel}`;

  const sheet = workbook.addWorksheet(sanitizeSheetName(spec.sheetName));
  const maxSectionCols = Math.max(
    2,
    spec.columns.length,
    ...(spec.extraSections ?? []).map((section) => section.columns.length),
  );

  sheet.properties.defaultRowHeight = 20;
  sheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  for (let colIdx = 0; colIdx < maxSectionCols; colIdx += 1) {
    const baseWidth = spec.columns[colIdx]?.width ?? 16;
    const extraMax = Math.max(
      0,
      ...(spec.extraSections ?? []).map(
        (section) => section.columns[colIdx]?.width ?? 0,
      ),
    );
    sheet.getColumn(colIdx + 1).width = Math.max(baseWidth, extraMax);
  }

  // Title & subtitle
  const titleRow = sheet.addRow([safeExcelText(spec.title.toUpperCase())]);
  sheet.mergeCells(titleRow.number, 1, titleRow.number, maxSectionCols);
  titleRow.height = 30;
  titleRow.getCell(1).font = {bold: true, color: {argb: "FFFFFFFF"}, size: 15};
  titleRow.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: {argb: EMERALD_DARK},
  };
  titleRow.getCell(1).alignment = {vertical: "middle", indent: 1};

  const subtitleRow = sheet.addRow([safeExcelText(spec.subtitle)]);
  sheet.mergeCells(subtitleRow.number, 1, subtitleRow.number, maxSectionCols);
  subtitleRow.getCell(1).font = {
    italic: true,
    color: {argb: INK_MUTED},
    size: 10,
  };

  sheet.addRow([]);

  // Metadata section
  addSectionHeading(sheet, "Report metadata", maxSectionCols);
  addMetaRow(sheet, "Reporting period", spec.periodLabel);
  addMetaRow(sheet, "Filters", spec.filterSummary);
  addMetaRow(
    sheet,
    "Generated at (Asia/Manila)",
    formatManilaDateTime(spec.generatedAt),
  );
  addMetaRow(sheet, "Currency", "PHP");

  if (spec.archiveMetadata) {
    addMetaRow(sheet, "Archive ID", spec.archiveMetadata.archiveId);
    addMetaRow(
      sheet,
      "Archived on (Asia/Manila)",
      formatManilaDateTime(spec.archiveMetadata.archivedAt),
    );
    addMetaRow(sheet, "Archived by", spec.archiveMetadata.archivedByEmail);
    addMetaRow(
      sheet,
      "Retain until (Eligible for deletion)",
      spec.archiveMetadata.retainUntilLabel,
    );
    addMetaRow(
      sheet,
      "Retention status",
      spec.archiveMetadata.retentionStatusLabel,
    );
    if (spec.archiveMetadata.notes?.trim()) {
      addMetaRow(sheet, "Archive notes", spec.archiveMetadata.notes.trim());
    }
  }

  sheet.addRow([]);

  // Summary section
  addSectionHeading(sheet, "Summary", maxSectionCols);
  for (const item of spec.summary) {
    const row = sheet.addRow([
      safeExcelText(item.label),
      normalizeExcelValue(item.value, item.kind),
    ]);
    row.getCell(1).font = {bold: true, color: {argb: INK_PRIMARY}};
    applyCellFormat(row.getCell(2), item.kind);
    row.getCell(2).font = {bold: true, color: {argb: EMERALD_DARK}};
  }

  sheet.addRow([]);

  // Primary data table
  const primaryHeaderRow = appendExcelTableSection(sheet, {
    heading: spec.tableHeading ?? "Report records",
    columns: spec.columns,
    rows: spec.rows,
    emptyMessage: spec.emptyMessage,
    mergeColumns: maxSectionCols,
  });

  if (spec.extraSections) {
    for (const extra of spec.extraSections) {
      sheet.addRow([]);
      appendExcelTableSection(sheet, {
        heading: extra.title,
        columns: extra.columns,
        rows: extra.rows,
        emptyMessage: extra.emptyMessage,
        mergeColumns: maxSectionCols,
      });
    }
  }

  sheet.autoFilter = {
    from: {row: primaryHeaderRow.number, column: 1},
    to: {row: primaryHeaderRow.number, column: spec.columns.length},
  };
  sheet.views = [
    {state: "frozen", ySplit: primaryHeaderRow.number, showGridLines: true},
  ];

  const buffer = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer);
  const stamp = fileDateStamp(spec.generatedAt);

  return {
    blob: new Blob([bytes], {type: EXCEL_MIME_TYPE}),
    bytes,
    fileName: `${spec.fileSlug}-${stamp}.xlsx`,
  };
}

export function createProviderReportCsv(
  spec: ProviderReportSpreadsheetSpec,
): ProviderReportCsvExport {
  const rows: string[][] = [];

  rows.push([spec.title.toUpperCase()]);
  rows.push(["Reporting period", spec.periodLabel]);
  rows.push(["Filters", spec.filterSummary]);
  rows.push([
    "Generated at (Asia/Manila)",
    formatManilaDateTime(spec.generatedAt),
  ]);
  rows.push(["Currency", "PHP"]);

  if (spec.archiveMetadata) {
    rows.push(["Archive ID", spec.archiveMetadata.archiveId]);
    rows.push([
      "Archived on (Asia/Manila)",
      formatManilaDateTime(spec.archiveMetadata.archivedAt),
    ]);
    rows.push(["Archived by", spec.archiveMetadata.archivedByEmail]);
    rows.push(["Retain until", spec.archiveMetadata.retainUntilLabel]);
    rows.push(["Retention status", spec.archiveMetadata.retentionStatusLabel]);
    if (spec.archiveMetadata.notes?.trim()) {
      rows.push(["Archive notes", spec.archiveMetadata.notes.trim()]);
    }
  }

  rows.push([]);
  rows.push(["SUMMARY"]);
  for (const item of spec.summary) {
    const label =
      item.kind === "currency"
        ? `${item.label} (PHP)`
        : item.kind === "percent"
          ? `${item.label} (%)`
          : item.label;
    rows.push([label, formatCsvValue(item.value, item.kind)]);
  }

  appendCsvTableSection(rows, {
    heading: spec.extraSections?.length ? spec.tableHeading : undefined,
    columns: spec.columns,
    rows: spec.rows,
  });

  if (spec.extraSections) {
    for (const extra of spec.extraSections) {
      appendCsvTableSection(rows, {
        heading: extra.title,
        columns: extra.columns,
        rows: extra.rows,
      });
    }
  }

  const content = `\uFEFF${rows
    .map((line) => line.map(escapeSpreadsheetCsvCell).join(","))
    .join("\r\n")}\r\n`;
  const stamp = fileDateStamp(spec.generatedAt);

  return {
    content,
    fileName: `${spec.fileSlug}-${stamp}.csv`,
    mimeType: CSV_MIME_TYPE,
  };
}

export async function downloadProviderPaymentsReportExcel(
  payload: ProviderPaymentsReportPayload,
  archiveMetadata?: ProviderReportArchiveExportMetadata,
): Promise<string> {
  const spec = buildProviderPaymentsSpreadsheetSpec(payload, archiveMetadata);
  const exported = await createProviderReportExcel(spec);
  triggerBrowserDownload(exported.blob, exported.fileName);
  return exported.fileName;
}

export function downloadProviderPaymentsReportCsv(
  payload: ProviderPaymentsReportPayload,
  archiveMetadata?: ProviderReportArchiveExportMetadata,
): string {
  const spec = buildProviderPaymentsSpreadsheetSpec(payload, archiveMetadata);
  const exported = createProviderReportCsv(spec);
  const blob = new Blob([exported.content], {type: exported.mimeType});
  triggerBrowserDownload(blob, exported.fileName);
  return exported.fileName;
}

export async function downloadProviderCompletedBookingsReportExcel(
  payload: ProviderCompletedBookingsReportPayload,
): Promise<string> {
  const spec = buildProviderCompletedBookingsSpreadsheetSpec(payload);
  const exported = await createProviderReportExcel(spec);
  triggerBrowserDownload(exported.blob, exported.fileName);
  return exported.fileName;
}

export function downloadProviderCompletedBookingsReportCsv(
  payload: ProviderCompletedBookingsReportPayload,
): string {
  const spec = buildProviderCompletedBookingsSpreadsheetSpec(payload);
  const exported = createProviderReportCsv(spec);
  const blob = new Blob([exported.content], {type: exported.mimeType});
  triggerBrowserDownload(blob, exported.fileName);
  return exported.fileName;
}

export async function downloadProviderAnalyticsReportExcel(input: {
  analytics: ProviderSubscriptionAnalytics;
  generatedAt?: string;
}): Promise<string> {
  const spec = buildProviderAnalyticsSpreadsheetSpec(input);
  const exported = await createProviderReportExcel(spec);
  triggerBrowserDownload(exported.blob, exported.fileName);
  return exported.fileName;
}

export function downloadProviderAnalyticsReportCsv(input: {
  analytics: ProviderSubscriptionAnalytics;
  generatedAt?: string;
}): string {
  const spec = buildProviderAnalyticsSpreadsheetSpec(input);
  const exported = createProviderReportCsv(spec);
  const blob = new Blob([exported.content], {type: exported.mimeType});
  triggerBrowserDownload(blob, exported.fileName);
  return exported.fileName;
}

function appendExcelTableSection(
  sheet: Worksheet,
  section: {
    heading: string;
    columns: readonly SpreadsheetColumnSpec[];
    rows: readonly Record<string, SpreadsheetCellValue>[];
    emptyMessage?: string;
    mergeColumns: number;
  },
): Row {
  addSectionHeading(sheet, section.heading, section.mergeColumns);
  const headerRow = sheet.addRow(section.columns.map((col) => col.header));
  headerRow.height = 26;
  headerRow.eachCell((cell, colNumber) => {
    const col = section.columns[colNumber - 1];
    cell.font = {bold: true, color: {argb: "FFFFFFFF"}, size: 10};
    cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: EMERALD}};
    cell.alignment = {
      vertical: "middle",
      horizontal: col && col.kind !== "text" ? "right" : "left",
      wrapText: true,
    };
    cell.border = {bottom: {style: "thin", color: {argb: BORDER_COLOR}}};
  });

  if (section.rows.length === 0) {
    const emptyRow = sheet.addRow([
      section.emptyMessage ?? "No records match the selected report filters.",
    ]);
    sheet.mergeCells(emptyRow.number, 1, emptyRow.number, section.mergeColumns);
    emptyRow.getCell(1).font = {italic: true, color: {argb: INK_MUTED}};
    return headerRow;
  }

  section.rows.forEach((rowData, rowIndex) => {
    const excelRow = sheet.addRow(
      section.columns.map((col) =>
        normalizeExcelValue(rowData[col.key] ?? null, col.kind),
      ),
    );
    excelRow.eachCell({includeEmpty: true}, (cell, colNumber) => {
      const col = section.columns[colNumber - 1];
      if (!col) return;
      applyCellFormat(cell, col.kind);
      cell.font = {color: {argb: INK_PRIMARY}, size: 10};
      if (rowIndex % 2 === 1) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: {argb: SURFACE_SUBTLE},
        };
      }
      cell.border = {bottom: {style: "hair", color: {argb: BORDER_COLOR}}};
    });
  });

  const hasSummableColumn = section.columns.some((col) => col.sumInTotal);
  if (hasSummableColumn) {
    const totalValues = section.columns.map((col, colIndex) => {
      if (colIndex === 0) return "Total";
      if (!col.sumInTotal) return "";
      const override = (col as ProviderSpreadsheetColumnSpec).totalOverride;
      const sum =
        typeof override === "number" && Number.isFinite(override)
          ? override
          : section.rows.reduce((acc, rowData) => {
              const val = rowData[col.key];
              return typeof val === "number" && Number.isFinite(val)
                ? acc + val
                : acc;
            }, 0);
      return col.kind === "currency"
        ? Math.round(sum * 100) / 100
        : Math.round(sum);
    });
    const totalRow = sheet.addRow(totalValues);
    totalRow.height = 24;
    totalRow.eachCell({includeEmpty: true}, (cell, colNumber) => {
      const col = section.columns[colNumber - 1];
      if (!col) return;
      if (col.sumInTotal) applyCellFormat(cell, col.kind);
      cell.font = {bold: true, color: {argb: EMERALD_DARK}, size: 10};
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: {argb: EMERALD_TINT},
      };
      cell.border = {
        top: {style: "thin", color: {argb: EMERALD}},
        bottom: {style: "double", color: {argb: EMERALD}},
      };
    });
  }

  return headerRow;
}

function appendCsvTableSection(
  rows: string[][],
  section: {
    heading?: string;
    columns: readonly ProviderSpreadsheetColumnSpec[];
    rows: readonly Record<string, SpreadsheetCellValue>[];
  },
): void {
  rows.push([]);
  if (section.heading) {
    rows.push([section.heading.toUpperCase()]);
  }
  rows.push(section.columns.map((col) => col.csvHeader ?? col.header));

  for (const rowData of section.rows) {
    rows.push(
      section.columns.map((col) =>
        formatCsvValue(rowData[col.key] ?? null, col.kind),
      ),
    );
  }

  const hasSummableColumn = section.columns.some((col) => col.sumInTotal);
  if (section.rows.length > 0 && hasSummableColumn) {
    rows.push(
      section.columns.map((col, colIndex) => {
        if (colIndex === 0) return "Total";
        if (!col.sumInTotal) return "";
        const sum =
          typeof col.totalOverride === "number" && Number.isFinite(col.totalOverride)
            ? col.totalOverride
            : section.rows.reduce((acc, rowData) => {
                const val = rowData[col.key];
                return typeof val === "number" && Number.isFinite(val)
                  ? acc + val
                  : acc;
              }, 0);
        return formatCsvValue(sum, col.kind);
      }),
    );
  }
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const downloadUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = downloadUrl;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(downloadUrl);
  }, 1_000);
}

function addSectionHeading(
  sheet: Worksheet,
  heading: string,
  columns: number,
): Row {
  const row = sheet.addRow([heading]);
  sheet.mergeCells(row.number, 1, row.number, columns);
  row.height = 22;
  row.getCell(1).font = {bold: true, color: {argb: EMERALD_DARK}, size: 11};
  row.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: {argb: EMERALD_TINT},
  };
  row.getCell(1).alignment = {vertical: "middle", indent: 1};
  return row;
}

function addMetaRow(sheet: Worksheet, label: string, value: string): void {
  const row = sheet.addRow([label, safeExcelText(value)]);
  row.getCell(1).font = {bold: true, color: {argb: INK_PRIMARY}, size: 10};
  row.getCell(2).font = {color: {argb: INK_PRIMARY}, size: 10};
  row.getCell(2).alignment = {wrapText: true};
}

function normalizeExcelValue(
  value: SpreadsheetCellValue,
  kind: SpreadsheetColumnKind,
): string | number {
  if (value === null || value === undefined) return "";
  if (kind === "text") return safeExcelText(String(value));
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return safeExcelText(String(value));
}

function applyCellFormat(cell: Cell, kind: SpreadsheetColumnKind): void {
  if (kind === "currency") {
    cell.numFmt = '"₱"#,##0.00';
    cell.alignment = {horizontal: "right", vertical: "middle"};
  } else if (kind === "integer") {
    cell.numFmt = "#,##0";
    cell.alignment = {horizontal: "right", vertical: "middle"};
  } else if (kind === "decimal") {
    cell.numFmt = "0.0";
    cell.alignment = {horizontal: "right", vertical: "middle"};
  } else if (kind === "percent") {
    cell.numFmt = "0.0%";
    cell.alignment = {horizontal: "right", vertical: "middle"};
  } else {
    cell.alignment = {horizontal: "left", vertical: "middle", wrapText: true};
  }
}

function formatCsvValue(
  value: SpreadsheetCellValue,
  kind: SpreadsheetColumnKind,
): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && Number.isFinite(value)) {
    if (kind === "currency") return value.toFixed(2);
    if (kind === "integer") return String(Math.round(value));
    if (kind === "decimal") return value.toFixed(1);
    if (kind === "percent") return (value * 100).toFixed(1);
    return String(value);
  }
  return String(value);
}

function sanitizeSheetName(value: string): string {
  return value.replace(/[\\/?*[\]:]/gu, " ").trim().slice(0, 31) || "Report";
}

function fileDateStamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "report";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: MANILA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
}
