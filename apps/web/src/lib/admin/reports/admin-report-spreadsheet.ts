import type {Cell, Row, Worksheet} from "exceljs";

import type {
  AdminReportArchiveExportMetadata,
  AdminReportModuleId,
  AdminReportModulePayload,
} from "@/lib/admin/reports/admin-report-modules-types";

const EXCEL_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CSV_MIME_TYPE = "text/csv;charset=utf-8";
const MANILA_TIME_ZONE = "Asia/Manila";

// FEASTA Emerald brand palette (matching admin-report-pdf.ts).
const EMERALD = "FF087159";
const EMERALD_DARK = "FF044234";
const EMERALD_TINT = "FFEDF7F4";
const SURFACE_SUBTLE = "FFF7F9F8";
const BORDER_COLOR = "FFD6DEDB";
const INK_PRIMARY = "FF1C2421";
const INK_MUTED = "FF61706B";

export type SpreadsheetColumnKind =
  | "text"
  | "currency"
  | "integer"
  | "decimal"
  | "percent";

export type SpreadsheetCellValue = string | number | null;

export type SpreadsheetColumnSpec = {
  key: string;
  header: string;
  csvHeader?: string;
  kind: SpreadsheetColumnKind;
  width: number;
  sumInTotal?: boolean;
};

export type SpreadsheetSummaryItem = {
  label: string;
  value: SpreadsheetCellValue;
  kind: SpreadsheetColumnKind;
};

export type SubModuleSpreadsheetSpec = {
  module: AdminReportModuleId;
  sheetName: string;
  fileSlug: string;
  title: string;
  subtitle: string;
  periodLabel: string;
  filterSummary: string;
  generatedAt: string;
  archiveMetadata?: AdminReportArchiveExportMetadata;
  summary: SpreadsheetSummaryItem[];
  columns: SpreadsheetColumnSpec[];
  rows: Array<Record<string, SpreadsheetCellValue>>;
};

export type SubModuleExcelExport = {
  blob: Blob;
  bytes: Uint8Array;
  fileName: string;
};

export type SubModuleCsvExport = {
  content: string;
  fileName: string;
  mimeType: "text/csv;charset=utf-8";
};

function parseCentavosFallback(
  rawCentavos: number | undefined,
  formatted: string,
): number {
  if (typeof rawCentavos === "number" && Number.isFinite(rawCentavos)) {
    return rawCentavos;
  }
  const cleaned = formatted.replace(/[₱,\s]/gu, "").replace(/^PHP/iu, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

function parsePercentFallback(
  rawPercent: number | undefined,
  formatted: string,
): number {
  if (typeof rawPercent === "number" && Number.isFinite(rawPercent)) {
    return rawPercent;
  }
  const parsed = Number(formatted.replace(/%/gu, "").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

function centavosToPesos(centavos: number): number {
  return Math.round(centavos) / 100;
}

function resolveFilterSummary(payload: AdminReportModulePayload): string {
  switch (payload.module) {
    case "total_revenue": {
      const labels = {
        all: "All revenue sources",
        service_fees: "Booking service fees",
        subscriptions: "Provider subscriptions",
      } as const;
      return `Source: ${labels[payload.filters.source]}`;
    }
    case "service_fees": {
      const labels = {
        all: "All statuses",
        paid: "Paid",
        partially_refunded: "Partially refunded",
        refunded: "Refunded",
      } as const;
      return `Status: ${labels[payload.filters.status]}`;
    }
    case "subscriptions": {
      const labels = {
        all: "All statuses",
        paid: "Paid",
        pending: "Pending",
        failed: "Failed",
        expired: "Expired",
      } as const;
      return `Status: ${labels[payload.filters.status]}`;
    }
    case "bookings":
      return payload.filters.status === "all"
        ? "Status: All statuses"
        : `Status: ${payload.filters.status.replace(/_/gu, " ")}`;
    case "providers": {
      const categoryLabel = payload.filters.serviceCategory
        ? payload.availableServiceCategories.find(
            ([code]) => code === payload.filters.serviceCategory,
          )?.[1] ?? payload.filters.serviceCategory
        : "All service categories";
      const sortLabels = {
        most_bookings: "Most bookings",
        highest_rating: "Highest rating",
        most_completed: "Most completed",
        highest_value: "Highest gross value",
      } as const;
      return `Category: ${categoryLabel} | Sorted by: ${sortLabels[payload.filters.sortBy]}`;
    }
    case "users": {
      const roleLabels = {
        all: "All roles",
        customer: "Customers",
        provider: "Providers",
      } as const;
      const municipalityLabel = payload.filters.municipality
        ? payload.municipalities.find(
            ([key]) => key === payload.filters.municipality,
          )?.[1] ?? payload.filters.municipality
        : "All municipalities";
      return `${roleLabels[payload.filters.role]} | Status: ${
        payload.filters.status === "all"
          ? "All statuses"
          : payload.filters.status
      } | Municipality: ${municipalityLabel}`;
    }
  }
}

export function buildSubModuleSpreadsheetSpec(
  payload: AdminReportModulePayload,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): SubModuleSpreadsheetSpec {
  const filterSummary = resolveFilterSummary(payload);
  const archiveSlugSuffix = archiveMetadata
    ? `-archive-${archiveMetadata.archiveId.slice(0, 8)}`
    : "";

  switch (payload.module) {
    case "total_revenue":
      return {
        module: "total_revenue",
        sheetName: "Total Revenue",
        fileSlug: `feasta-total-revenue-report${archiveSlugSuffix}`,
        title: archiveMetadata
          ? `${archiveMetadata.title} (Archived)`
          : "FEASTA Total Revenue Report",
        subtitle:
          "Combined FEASTA revenue earned from booking service fees and provider subscriptions.",
        periodLabel: payload.periodLabel,
        filterSummary,
        generatedAt: payload.generatedAt,
        archiveMetadata,
        summary: [
          {
            label: "Total FEASTA revenue",
            value: centavosToPesos(payload.summary.totalRevenueInCentavos),
            kind: "currency",
          },
          {
            label: "Net service fees",
            value: centavosToPesos(payload.summary.netServiceFeesInCentavos),
            kind: "currency",
          },
          {
            label: "Subscription revenue",
            value: centavosToPesos(payload.summary.subscriptionRevenueInCentavos),
            kind: "currency",
          },
          {
            label: "Revenue records",
            value: payload.summary.recordCount,
            kind: "integer",
          },
        ],
        columns: [
          {key: "dateLabel", header: "Date", kind: "text", width: 20},
          {key: "sourceLabel", header: "Source", kind: "text", width: 16},
          {key: "reference", header: "Reference", kind: "text", width: 28},
          {key: "partyLabel", header: "Provider / Party", kind: "text", width: 32},
          {key: "detailLabel", header: "Details", kind: "text", width: 28},
          {
            key: "gross",
            header: "Gross",
            csvHeader: "Gross (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "refunded",
            header: "Refunded",
            csvHeader: "Refunded (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "netRevenue",
            header: "Net revenue",
            csvHeader: "Net revenue (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {key: "statusLabel", header: "Status", kind: "text", width: 18},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          sourceLabel: row.sourceLabel,
          reference: row.reference,
          partyLabel: row.partyLabel,
          detailLabel: row.detailLabel,
          gross: centavosToPesos(
            parseCentavosFallback(row.grossInCentavos, row.grossFormatted),
          ),
          refunded: centavosToPesos(
            parseCentavosFallback(row.refundedInCentavos, row.refundedFormatted),
          ),
          netRevenue: centavosToPesos(
            parseCentavosFallback(
              row.netRevenueInCentavos,
              row.netRevenueFormatted,
            ),
          ),
          statusLabel: row.statusLabel,
        })),
      };

    case "service_fees":
      return {
        module: "service_fees",
        sheetName: "FEASTA Service Fees",
        fileSlug: `feasta-service-fees-report${archiveSlugSuffix}`,
        title: archiveMetadata
          ? `${archiveMetadata.title} (Archived)`
          : "FEASTA Service Fees Report",
        subtitle:
          "Service fee earnings, refunded fees, and net FEASTA fee per payment.",
        periodLabel: payload.periodLabel,
        filterSummary,
        generatedAt: payload.generatedAt,
        archiveMetadata,
        summary: [
          {
            label: "Fee payments",
            value: payload.summary.recordCount,
            kind: "integer",
          },
          {
            label: "FEASTA fees earned",
            value: centavosToPesos(payload.summary.grossFeeEarnedInCentavos),
            kind: "currency",
          },
          {
            label: "Refunded fees",
            value: centavosToPesos(payload.summary.feeRefundedInCentavos),
            kind: "currency",
          },
          {
            label: "Net FEASTA fees",
            value: centavosToPesos(payload.summary.netFeeInCentavos),
            kind: "currency",
          },
        ],
        columns: [
          {key: "dateLabel", header: "Date", kind: "text", width: 18},
          {key: "paymentId", header: "Payment ID", kind: "text", width: 28},
          {key: "bookingCode", header: "Booking", kind: "text", width: 20},
          {key: "customerName", header: "Customer", kind: "text", width: 24},
          {key: "providerName", header: "Provider", kind: "text", width: 24},
          {key: "paymentTypeLabel", header: "Type", kind: "text", width: 20},
          {
            key: "customerPaid",
            header: "Customer paid",
            csvHeader: "Customer paid (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "feeEarned",
            header: "FEASTA fee",
            csvHeader: "FEASTA fee (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "feeRefunded",
            header: "Fee refunded",
            csvHeader: "Fee refunded (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "netFee",
            header: "Net fee",
            csvHeader: "Net fee (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {key: "statusLabel", header: "Status", kind: "text", width: 18},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          paymentId: row.id,
          bookingCode: row.bookingCode,
          customerName: row.customerName,
          providerName: row.providerName,
          paymentTypeLabel: row.paymentTypeLabel,
          customerPaid: centavosToPesos(
            parseCentavosFallback(
              row.customerPaidInCentavos,
              row.customerPaidFormatted,
            ),
          ),
          feeEarned: centavosToPesos(
            parseCentavosFallback(
              row.feeEarnedInCentavos,
              row.feeEarnedFormatted,
            ),
          ),
          feeRefunded: centavosToPesos(
            parseCentavosFallback(
              row.feeRefundedInCentavos,
              row.feeRefundedFormatted,
            ),
          ),
          netFee: centavosToPesos(
            parseCentavosFallback(row.netFeeInCentavos, row.netFeeFormatted),
          ),
          statusLabel: row.statusLabel,
        })),
      };

    case "subscriptions":
      return {
        module: "subscriptions",
        sheetName: "Provider Subscriptions",
        fileSlug: `feasta-provider-subscriptions-report${archiveSlugSuffix}`,
        title: archiveMetadata
          ? `${archiveMetadata.title} (Archived)`
          : "Provider Subscriptions Report",
        subtitle:
          "Provider subscription checkouts, billing periods, and FEASTA subscription revenue.",
        periodLabel: payload.periodLabel,
        filterSummary,
        generatedAt: payload.generatedAt,
        archiveMetadata,
        summary: [
          {
            label: "Subscription payments",
            value: payload.summary.paymentCount,
            kind: "integer",
          },
          {
            label: "Active paid plans now",
            value: payload.summary.activePremiumCount,
            kind: "integer",
          },
          {
            label: "Subscription revenue",
            value: centavosToPesos(payload.summary.subscriptionRevenueInCentavos),
            kind: "currency",
          },
          {
            label: "Total collected (all-time)",
            value: centavosToPesos(payload.summary.totalCollectedInCentavos),
            kind: "currency",
          },
        ],
        columns: [
          {key: "dateLabel", header: "Date", kind: "text", width: 22},
          {key: "reference", header: "Reference", kind: "text", width: 28},
          {key: "providerName", header: "Provider", kind: "text", width: 26},
          {key: "rateLabel", header: "Rate", kind: "text", width: 16},
          {key: "methodLabel", header: "Method", kind: "text", width: 16},
          {key: "periodLabel", header: "Billing period", kind: "text", width: 28},
          {
            key: "amount",
            header: "Amount",
            csvHeader: "Amount (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {key: "statusLabel", header: "Status", kind: "text", width: 14},
          {key: "walletSyncLabel", header: "Wallet sync", kind: "text", width: 20},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          reference: row.reference,
          providerName: row.providerName,
          rateLabel: row.rateLabel,
          methodLabel: row.methodLabel,
          periodLabel: row.periodLabel,
          amount: centavosToPesos(
            parseCentavosFallback(row.amountInCentavos, row.amountFormatted),
          ),
          statusLabel: row.statusLabel,
          walletSyncLabel: row.walletSyncLabel,
        })),
      };

    case "bookings":
      return {
        module: "bookings",
        sheetName: "Bookings & Cancellations",
        fileSlug: "feasta-bookings-report",
        title: "Bookings & Cancellations Report",
        subtitle:
          "Submitted bookings, event details, statuses, and recorded payments/refunds.",
        periodLabel: payload.periodLabel,
        filterSummary,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Total bookings",
            value: payload.summary.totalBookings,
            kind: "integer",
          },
          {
            label: "Active",
            value: payload.summary.activeBookings,
            kind: "integer",
          },
          {
            label: "Completed",
            value: payload.summary.completedBookings,
            kind: "integer",
          },
          {
            label: "Cancelled",
            value: payload.summary.cancelledBookings,
            kind: "integer",
          },
          {
            label: "Expired",
            value: payload.summary.expiredBookings,
            kind: "integer",
          },
          {
            label: "Rejected",
            value: payload.summary.rejectedBookings,
            kind: "integer",
          },
        ],
        columns: [
          {key: "bookingCode", header: "Booking", kind: "text", width: 20},
          {key: "eventDateLabel", header: "Event date", kind: "text", width: 16},
          {key: "eventTypeLabel", header: "Event type", kind: "text", width: 18},
          {key: "customerName", header: "Customer", kind: "text", width: 24},
          {key: "providerNames", header: "Provider(s)", kind: "text", width: 28},
          {
            key: "bookingStatusLabel",
            header: "Booking status",
            kind: "text",
            width: 20,
          },
          {
            key: "paymentStatusLabel",
            header: "Payment",
            kind: "text",
            width: 18,
          },
          {
            key: "paid",
            header: "Paid",
            csvHeader: "Paid (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
          {
            key: "refunded",
            header: "Refunded",
            csvHeader: "Refunded (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
        ],
        rows: payload.rows.map((row) => ({
          bookingCode: row.bookingCode,
          eventDateLabel: row.eventDateLabel,
          eventTypeLabel: row.eventTypeLabel,
          customerName: row.customerName,
          providerNames: row.providerNames,
          bookingStatusLabel: row.bookingStatusLabel,
          paymentStatusLabel: row.paymentStatusLabel,
          paid: centavosToPesos(
            parseCentavosFallback(row.paidInCentavos, row.paidFormatted),
          ),
          refunded: centavosToPesos(
            parseCentavosFallback(row.refundedInCentavos, row.refundedFormatted),
          ),
        })),
      };

    case "providers":
      return {
        module: "providers",
        sheetName: "Provider Performance",
        fileSlug: "feasta-provider-performance-report",
        title: "Provider Performance & Ratings Report",
        subtitle:
          "Provider rankings by booking volume, completed events, ratings, and gross booking value.",
        periodLabel: payload.periodLabel,
        filterSummary,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Providers with activity",
            value: payload.summary.providerCount,
            kind: "integer",
          },
          {
            label: "Most bookings",
            value: payload.summary.topByBookingsLabel,
            kind: "text",
          },
          {
            label: "Highest rated (all-time)",
            value: payload.summary.highestRatedLabel,
            kind: "text",
          },
          {
            label: "Completed events",
            value: payload.summary.totalCompletedEvents,
            kind: "integer",
          },
        ],
        columns: [
          {key: "rank", header: "Rank", kind: "integer", width: 10},
          {key: "providerName", header: "Provider", kind: "text", width: 28},
          {
            key: "serviceCategoryLabel",
            header: "Service category",
            kind: "text",
            width: 24,
          },
          {
            key: "totalBookings",
            header: "Bookings",
            kind: "integer",
            width: 14,
            sumInTotal: true,
          },
          {
            key: "completedEvents",
            header: "Completed",
            kind: "integer",
            width: 14,
            sumInTotal: true,
          },
          {
            key: "cancelledBookings",
            header: "Cancelled",
            kind: "integer",
            width: 14,
            sumInTotal: true,
          },
          {
            key: "acceptanceRate",
            header: "Acceptance rate",
            csvHeader: "Acceptance rate (%)",
            kind: "percent",
            width: 18,
          },
          {
            key: "ratingAverage",
            header: "Average rating",
            kind: "decimal",
            width: 16,
          },
          {
            key: "reviewCount",
            header: "Reviews",
            kind: "integer",
            width: 12,
            sumInTotal: true,
          },
          {
            key: "grossValue",
            header: "Gross value",
            csvHeader: "Gross value (PHP)",
            kind: "currency",
            width: 18,
            sumInTotal: true,
          },
        ],
        rows: payload.rows.map((row) => ({
          rank: row.rank,
          providerName: row.providerName,
          serviceCategoryLabel: row.serviceCategoryLabel,
          totalBookings: row.totalBookings,
          completedEvents: row.completedEvents,
          cancelledBookings: row.cancelledBookings,
          acceptanceRate:
            parsePercentFallback(
              row.acceptanceRate,
              row.acceptanceRateFormatted,
            ) / 100,
          ratingAverage: row.reviewCount > 0 ? row.ratingAverage : null,
          reviewCount: row.reviewCount,
          grossValue: centavosToPesos(row.grossValueInCentavos),
        })),
      };

    case "users":
      return {
        module: "users",
        sheetName: "Users Directory",
        fileSlug: "feasta-users-directory-report",
        title: "Users Directory Report",
        subtitle: "Registered FEASTA customer and provider accounts.",
        periodLabel: payload.periodLabel,
        filterSummary,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Total users",
            value: payload.summary.totalUsers,
            kind: "integer",
          },
          {
            label: "Customers",
            value: payload.summary.customersCount,
            kind: "integer",
          },
          {
            label: "Providers",
            value: payload.summary.providersCount,
            kind: "integer",
          },
          {
            label: "Active accounts",
            value: payload.summary.activeCount,
            kind: "integer",
          },
          ...(payload.summary.inactiveCount > 0
            ? [
                {
                  label: "Inactive accounts",
                  value: payload.summary.inactiveCount,
                  kind: "integer" as const,
                },
              ]
            : []),
          ...(payload.summary.blockedCount > 0
            ? [
                {
                  label: "Blocked accounts",
                  value: payload.summary.blockedCount,
                  kind: "integer" as const,
                },
              ]
            : []),
        ],
        columns: [
          {key: "fullName", header: "Full name", kind: "text", width: 26},
          {key: "roleLabel", header: "Role", kind: "text", width: 14},
          {key: "email", header: "Email", kind: "text", width: 30},
          {key: "phone", header: "Phone", kind: "text", width: 18},
          {key: "municipality", header: "Municipality", kind: "text", width: 22},
          {
            key: "bookingsCount",
            header: "Bookings / requests",
            kind: "integer",
            width: 20,
            sumInTotal: true,
          },
          {key: "dateJoinedLabel", header: "Date joined", kind: "text", width: 18},
          {key: "status", header: "Status", kind: "text", width: 16},
        ],
        rows: payload.rows.map((row) => ({
          fullName: row.fullName,
          roleLabel: row.roleLabel,
          email: row.email,
          phone: row.phone,
          municipality: row.municipality,
          bookingsCount: row.bookingsCount,
          dateJoinedLabel: row.dateJoinedLabel,
          status: row.status,
        })),
      };
  }
}

export async function createSubModuleReportExcel(
  payload: AdminReportModulePayload,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): Promise<SubModuleExcelExport> {
  const spec = buildSubModuleSpreadsheetSpec(payload, archiveMetadata);
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "FEASTA Administration";
  const generatedDate = new Date(spec.generatedAt);
  if (!Number.isNaN(generatedDate.getTime())) {
    workbook.created = generatedDate;
    workbook.modified = generatedDate;
  }
  workbook.title = spec.title;
  workbook.subject = `${spec.title} - ${spec.periodLabel}`;

  const sheet = workbook.addWorksheet(sanitizeSheetName(spec.sheetName));
  const columnCount = Math.max(2, spec.columns.length);

  sheet.properties.defaultRowHeight = 20;
  sheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  spec.columns.forEach((col, index) => {
    sheet.getColumn(index + 1).width = col.width;
  });

  // Title & subtitle
  const titleRow = sheet.addRow([safeExcelText(spec.title.toUpperCase())]);
  sheet.mergeCells(titleRow.number, 1, titleRow.number, columnCount);
  titleRow.height = 30;
  titleRow.getCell(1).font = {bold: true, color: {argb: "FFFFFFFF"}, size: 15};
  titleRow.getCell(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: {argb: EMERALD_DARK},
  };
  titleRow.getCell(1).alignment = {vertical: "middle", indent: 1};

  const subtitleRow = sheet.addRow([safeExcelText(spec.subtitle)]);
  sheet.mergeCells(subtitleRow.number, 1, subtitleRow.number, columnCount);
  subtitleRow.getCell(1).font = {italic: true, color: {argb: INK_MUTED}, size: 10};

  sheet.addRow([]);

  // Metadata section
  addSectionHeading(sheet, "Report metadata", columnCount);
  addMetaRow(sheet, "Reporting period", spec.periodLabel);
  addMetaRow(sheet, "Filters", spec.filterSummary);
  addMetaRow(sheet, "Generated at (Asia/Manila)", formatManilaDateTime(spec.generatedAt));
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
    addMetaRow(sheet, "Retention status", spec.archiveMetadata.retentionStatusLabel);
    if (spec.archiveMetadata.notes?.trim()) {
      addMetaRow(sheet, "Archive notes", spec.archiveMetadata.notes.trim());
    }
  }

  sheet.addRow([]);

  // Summary section
  addSectionHeading(sheet, "Summary", columnCount);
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

  // Data table
  addSectionHeading(sheet, "Report records", columnCount);
  const headerRow = sheet.addRow(spec.columns.map((col) => col.header));
  headerRow.height = 26;
  headerRow.eachCell((cell, colNumber) => {
    const col = spec.columns[colNumber - 1];
    cell.font = {bold: true, color: {argb: "FFFFFFFF"}, size: 10};
    cell.fill = {type: "pattern", pattern: "solid", fgColor: {argb: EMERALD}};
    cell.alignment = {
      vertical: "middle",
      horizontal: col && col.kind !== "text" ? "right" : "left",
      wrapText: true,
    };
    cell.border = {bottom: {style: "thin", color: {argb: BORDER_COLOR}}};
  });

  if (spec.rows.length === 0) {
    const emptyRow = sheet.addRow([
      "No records match the selected report filters.",
    ]);
    sheet.mergeCells(emptyRow.number, 1, emptyRow.number, columnCount);
    emptyRow.getCell(1).font = {italic: true, color: {argb: INK_MUTED}};
  } else {
    spec.rows.forEach((rowData, rowIndex) => {
      const excelRow = sheet.addRow(
        spec.columns.map((col) =>
          normalizeExcelValue(rowData[col.key] ?? null, col.kind),
        ),
      );
      excelRow.eachCell({includeEmpty: true}, (cell, colNumber) => {
        const col = spec.columns[colNumber - 1];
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

    const hasSummableColumn = spec.columns.some((col) => col.sumInTotal);
    if (hasSummableColumn) {
      const totalValues = spec.columns.map((col, colIndex) => {
        if (colIndex === 0) return "Total";
        if (!col.sumInTotal) return "";
        const sum = spec.rows.reduce((acc, rowData) => {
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
        const col = spec.columns[colNumber - 1];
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
  }

  sheet.autoFilter = {
    from: {row: headerRow.number, column: 1},
    to: {row: headerRow.number, column: spec.columns.length},
  };
  sheet.views = [{state: "frozen", ySplit: headerRow.number, showGridLines: true}];

  const buffer = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer);
  const stamp = fileDateStamp(spec.generatedAt);

  return {
    blob: new Blob([bytes], {type: EXCEL_MIME_TYPE}),
    bytes,
    fileName: `${spec.fileSlug}-${stamp}.xlsx`,
  };
}

export function createSubModuleReportCsv(
  payload: AdminReportModulePayload,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): SubModuleCsvExport {
  const spec = buildSubModuleSpreadsheetSpec(payload, archiveMetadata);
  const rows: string[][] = [];

  rows.push([spec.title.toUpperCase()]);
  rows.push(["Reporting period", spec.periodLabel]);
  rows.push(["Filters", spec.filterSummary]);
  rows.push(["Generated at (Asia/Manila)", formatManilaDateTime(spec.generatedAt)]);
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
      item.kind === "currency" ? `${item.label} (PHP)` : item.label;
    rows.push([label, formatCsvValue(item.value, item.kind)]);
  }

  rows.push([]);
  rows.push(spec.columns.map((col) => col.csvHeader ?? col.header));

  for (const rowData of spec.rows) {
    rows.push(
      spec.columns.map((col) =>
        formatCsvValue(rowData[col.key] ?? null, col.kind),
      ),
    );
  }

  const hasSummableColumn = spec.columns.some((col) => col.sumInTotal);
  if (spec.rows.length > 0 && hasSummableColumn) {
    rows.push(
      spec.columns.map((col, colIndex) => {
        if (colIndex === 0) return "Total";
        if (!col.sumInTotal) return "";
        const sum = spec.rows.reduce((acc, rowData) => {
          const val = rowData[col.key];
          return typeof val === "number" && Number.isFinite(val)
            ? acc + val
            : acc;
        }, 0);
        return formatCsvValue(sum, col.kind);
      }),
    );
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

export async function downloadSubModuleReportExcel(
  payload: AdminReportModulePayload,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): Promise<string> {
  const exported = await createSubModuleReportExcel(payload, archiveMetadata);
  triggerBrowserDownload(exported.blob, exported.fileName);
  return exported.fileName;
}

export function downloadSubModuleReportCsv(
  payload: AdminReportModulePayload,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): string {
  const exported = createSubModuleReportCsv(payload, archiveMetadata);
  const blob = new Blob([exported.content], {type: exported.mimeType});
  triggerBrowserDownload(blob, exported.fileName);
  return exported.fileName;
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

export function safeExcelText(value: string): string {
  return /^[=+\-@\t\r]/u.test(value) ? `'${value}` : value;
}

export function escapeSpreadsheetCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Preserve pure negative numbers like "-125.00" while still neutralizing formula prefixes.
  const isPureNumber = /^-?\d+(?:\.\d+)?$/u.test(raw);
  const protectedValue =
    !isPureNumber && /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw;
  return `"${protectedValue.replace(/"/gu, '""')}"`;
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

function formatManilaDateTime(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}
