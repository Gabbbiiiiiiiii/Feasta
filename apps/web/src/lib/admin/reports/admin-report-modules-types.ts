import type {
  MainEventStatus,
  ProviderSubscriptionPaymentStatus,
} from "@feasta/shared-types";

import type {
  StructuredReportColumn,
  StructuredReportSpec,
  StructuredReportSummaryItem,
} from "@/lib/reports/structured-report-types";

export const ADMIN_REPORT_MODULE_IDS = [
  "total_revenue",
  "service_fees",
  "subscriptions",
  "bookings",
  "providers",
  "users",
] as const;

export type AdminReportModuleId = (typeof ADMIN_REPORT_MODULE_IDS)[number];

export const ADMIN_REPORTS_WORKSPACE_TAB_IDS = [
  ...ADMIN_REPORT_MODULE_IDS,
  "archives",
] as const;

export type AdminReportsWorkspaceTabId =
  (typeof ADMIN_REPORTS_WORKSPACE_TAB_IDS)[number];

export type AdminReportArchiveExportMetadata = {
  archiveId: string;
  title: string;
  archivedAt: string;
  archivedByEmail: string;
  retainUntilDateKey: string;
  retainUntilLabel: string;
  retentionStatusLabel: string;
  notes?: string;
};

export const ADMIN_REPORT_MODULE_DATE_PRESETS = [
  "all_time",
  "today",
  "last_7_days",
  "last_30_days",
  "last_3_months",
  "this_year",
  "custom",
] as const;

export type AdminReportModuleDatePreset =
  (typeof ADMIN_REPORT_MODULE_DATE_PRESETS)[number];

export type DateFilterFields = {
  datePreset: AdminReportModuleDatePreset;
  startDate: string | null;
  endDate: string | null;
};

export type TotalRevenueSourceFilter =
  | "all"
  | "service_fees"
  | "subscriptions";

export type TotalRevenueReportFilters = DateFilterFields & {
  source: TotalRevenueSourceFilter;
};

export type ServiceFeesReportFilters = DateFilterFields & {
  status: "all" | "paid" | "partially_refunded" | "refunded";
};

export type ProviderSubscriptionsReportFilters = DateFilterFields & {
  status: "all" | ProviderSubscriptionPaymentStatus;
};

export type BookingsReportFilters = DateFilterFields & {
  status: "all" | MainEventStatus;
};

export type ProviderPerformanceSort =
  | "most_bookings"
  | "highest_rating"
  | "most_completed"
  | "highest_value";

export type ProviderPerformanceReportFilters = DateFilterFields & {
  serviceCategory: string;
  sortBy: ProviderPerformanceSort;
};

export type UsersDirectoryRoleFilter = "all" | "customer" | "provider";

export const USER_DIRECTORY_STATUSES = [
  "Active",
  "Inactive",
  "Blocked",
  "Pending Deletion",
  "Unknown",
] as const;

export type UserDirectoryStatus = (typeof USER_DIRECTORY_STATUSES)[number];

export type UsersDirectoryReportFilters = {
  role: UsersDirectoryRoleFilter;
  status: "all" | UserDirectoryStatus;
  municipality: string;
};

export type AdminReportModuleRequest =
  | {module: "total_revenue"; filters: TotalRevenueReportFilters}
  | {module: "service_fees"; filters: ServiceFeesReportFilters}
  | {module: "subscriptions"; filters: ProviderSubscriptionsReportFilters}
  | {module: "bookings"; filters: BookingsReportFilters}
  | {module: "providers"; filters: ProviderPerformanceReportFilters}
  | {module: "users"; filters: UsersDirectoryReportFilters};

export type TotalRevenueReportRow = {
  id: string;
  recordId: string;
  source: "service_fees" | "subscriptions";
  sourceLabel: "Service fee" | "Subscription";
  dateLabel: string;
  reference: string;
  partyLabel: string;
  detailLabel: string;
  grossInCentavos?: number;
  refundedInCentavos?: number;
  netRevenueInCentavos?: number;
  grossFormatted: string;
  refundedFormatted: string;
  netRevenueFormatted: string;
  statusLabel: string;
  subscriptionRow?: ProviderSubscriptionReportRow;
  serviceFeeRow?: ServiceFeeReportRow;
};

export type TotalRevenueReportPayload = {
  module: "total_revenue";
  generatedAt: string;
  periodLabel: string;
  filters: TotalRevenueReportFilters;
  summary: {
    recordCount: number;
    serviceFeeRecordCount: number;
    subscriptionRecordCount: number;
    netServiceFeesInCentavos: number;
    netServiceFeesFormatted: string;
    subscriptionRevenueInCentavos: number;
    subscriptionRevenueFormatted: string;
    totalRevenueInCentavos: number;
    totalRevenueFormatted: string;
  };
  rows: TotalRevenueReportRow[];
};

export type ServiceFeeReportRow = {
  id: string;
  dateLabel: string;
  bookingCode: string;
  customerName: string;
  providerName: string;
  paymentTypeLabel: string;
  customerPaidInCentavos?: number;
  feeEarnedInCentavos?: number;
  feeRefundedInCentavos?: number;
  netFeeInCentavos?: number;
  customerPaidFormatted: string;
  feeEarnedFormatted: string;
  feeRefundedFormatted: string;
  netFeeFormatted: string;
  statusLabel: string;
};

export type ServiceFeesReportPayload = {
  module: "service_fees";
  generatedAt: string;
  periodLabel: string;
  filters: ServiceFeesReportFilters;
  availableStatuses: Array<"paid" | "partially_refunded" | "refunded">;
  summary: {
    recordCount: number;
    grossFeeEarnedInCentavos: number;
    grossFeeEarnedFormatted: string;
    feeRefundedInCentavos: number;
    feeRefundedFormatted: string;
    netFeeInCentavos: number;
    netFeeFormatted: string;
  };
  rows: ServiceFeeReportRow[];
};

export type ProviderSubscriptionReportRow = {
  id: string;
  dateLabel: string;
  reference: string;
  providerId: string;
  providerName: string;
  rateLabel: string;
  methodLabel: string;
  periodLabel: string;
  amountInCentavos?: number;
  amountFormatted: string;
  statusLabel: string;
  walletSyncLabel: string;
};

export type ProviderSubscriptionsReportPayload = {
  module: "subscriptions";
  generatedAt: string;
  periodLabel: string;
  filters: ProviderSubscriptionsReportFilters;
  availableStatuses: ProviderSubscriptionPaymentStatus[];
  summary: {
    paymentCount: number;
    activePremiumCount: number;
    subscriptionRevenueInCentavos: number;
    subscriptionRevenueFormatted: string;
    totalCollectedInCentavos: number;
    totalCollectedFormatted: string;
  };
  rows: ProviderSubscriptionReportRow[];
};

export type BookingReportRow = {
  id: string;
  bookingCode: string;
  eventDateLabel: string;
  eventTypeLabel: string;
  customerName: string;
  providerNames: string;
  bookingStatusLabel: string;
  paymentStatusLabel: string;
  paidInCentavos?: number;
  refundedInCentavos?: number;
  paidFormatted: string;
  refundedFormatted: string;
};

export type BookingsReportPayload = {
  module: "bookings";
  generatedAt: string;
  periodLabel: string;
  filters: BookingsReportFilters;
  availableStatuses: MainEventStatus[];
  summary: {
    totalBookings: number;
    activeBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    expiredBookings: number;
    rejectedBookings: number;
  };
  rows: BookingReportRow[];
};

export type ProviderPerformanceReportRow = {
  id: string;
  rank: number;
  providerName: string;
  serviceCategoryLabel: string;
  totalBookings: number;
  completedEvents: number;
  cancelledBookings: number;
  acceptanceRate?: number;
  acceptanceRateFormatted: string;
  ratingLabel: string;
  ratingAverage: number;
  reviewCount: number;
  grossValueInCentavos: number;
  grossValueFormatted: string;
};

export type ProviderPerformanceReportPayload = {
  module: "providers";
  generatedAt: string;
  periodLabel: string;
  filters: ProviderPerformanceReportFilters;
  availableServiceCategories: Array<[string, string]>;
  summary: {
    providerCount: number;
    topByBookingsLabel: string;
    highestRatedLabel: string;
    totalCompletedEvents: number;
  };
  rows: ProviderPerformanceReportRow[];
};

export type UsersDirectoryReportRow = {
  id: string;
  fullName: string;
  roleLabel: string;
  email: string;
  phone: string;
  municipality: string;
  bookingsCount: number;
  dateJoinedLabel: string;
  status: UserDirectoryStatus;
};

export type UsersDirectoryReportPayload = {
  module: "users";
  generatedAt: string;
  periodLabel: string;
  filters: UsersDirectoryReportFilters;
  availableRoles: Array<"customer" | "provider">;
  availableStatuses: UserDirectoryStatus[];
  municipalities: Array<[string, string]>;
  summary: {
    totalUsers: number;
    customersCount: number;
    providersCount: number;
    activeCount: number;
    inactiveCount: number;
    blockedCount: number;
  };
  rows: UsersDirectoryReportRow[];
};

export type AdminReportModulePayload =
  | TotalRevenueReportPayload
  | ServiceFeesReportPayload
  | ProviderSubscriptionsReportPayload
  | BookingsReportPayload
  | ProviderPerformanceReportPayload
  | UsersDirectoryReportPayload;

export type PrintableReportColumn = StructuredReportColumn;

export type PrintableReportSummaryItem = StructuredReportSummaryItem;

export type PrintableReportSpec = StructuredReportSpec & {
  module: AdminReportModuleId;
};

/** Shared Firestore read cap for admin report module queries. */
export const ADMIN_REPORT_RECORD_LIMIT = 5_000;

export const ADMIN_REPORT_RECORD_LIMIT_HINT =
  "This report reads at most 5,000 source records. Prefer a narrower date range; All time can hit the limit as volume grows.";

export const ADMIN_REPORT_DIRECTORY_LIMIT_HINT =
  "This directory reads at most 5,000 source records. Narrow by role, account status, or municipality if the export fails.";

export const DEFAULT_TOTAL_REVENUE_FILTERS: TotalRevenueReportFilters = {
  datePreset: "last_30_days",
  startDate: null,
  endDate: null,
  source: "all",
};

export const DEFAULT_SERVICE_FEES_FILTERS: ServiceFeesReportFilters = {
  datePreset: "last_30_days",
  startDate: null,
  endDate: null,
  status: "all",
};

export const DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS: ProviderSubscriptionsReportFilters =
  {
    datePreset: "last_30_days",
    startDate: null,
    endDate: null,
    status: "all",
  };

export const DEFAULT_BOOKINGS_REPORT_FILTERS: BookingsReportFilters = {
  datePreset: "last_30_days",
  startDate: null,
  endDate: null,
  status: "all",
};

export const DEFAULT_PROVIDER_PERFORMANCE_FILTERS: ProviderPerformanceReportFilters =
  {
    datePreset: "last_30_days",
    startDate: null,
    endDate: null,
    serviceCategory: "",
    sortBy: "most_bookings",
  };

export const DEFAULT_USERS_DIRECTORY_FILTERS: UsersDirectoryReportFilters = {
  role: "all",
  status: "all",
  municipality: "",
};

export function parseAdminReportModuleTab(
  raw: string | string[] | undefined,
): AdminReportModuleId {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (
    typeof value === "string" &&
    (ADMIN_REPORT_MODULE_IDS as readonly string[]).includes(value)
  ) {
    return value as AdminReportModuleId;
  }
  return "total_revenue";
}

export function parseAdminReportsWorkspaceTab(
  raw: string | string[] | undefined,
): AdminReportsWorkspaceTabId {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (
    typeof value === "string" &&
    (ADMIN_REPORTS_WORKSPACE_TAB_IDS as readonly string[]).includes(value)
  ) {
    return value as AdminReportsWorkspaceTabId;
  }
  return "total_revenue";
}

export function defaultAdminReportModuleRequest(
  moduleId: AdminReportModuleId,
): AdminReportModuleRequest {
  switch (moduleId) {
    case "total_revenue":
      return {module: "total_revenue", filters: DEFAULT_TOTAL_REVENUE_FILTERS};
    case "service_fees":
      return {module: "service_fees", filters: DEFAULT_SERVICE_FEES_FILTERS};
    case "subscriptions":
      return {
        module: "subscriptions",
        filters: DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
      };
    case "bookings":
      return {module: "bookings", filters: DEFAULT_BOOKINGS_REPORT_FILTERS};
    case "providers":
      return {
        module: "providers",
        filters: DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
      };
    case "users":
      return {module: "users", filters: DEFAULT_USERS_DIRECTORY_FILTERS};
  }
}

const SORT_LABELS: Record<ProviderPerformanceSort, string> = {
  most_bookings: "Most bookings",
  highest_rating: "Highest rating",
  most_completed: "Most completed",
  highest_value: "Highest gross value",
};

const TOTAL_REVENUE_SOURCE_LABELS: Record<TotalRevenueSourceFilter, string> = {
  all: "All revenue sources",
  service_fees: "Booking service fees",
  subscriptions: "Provider subscriptions",
};

const FEE_STATUS_LABELS: Record<ServiceFeesReportFilters["status"], string> = {
  all: "All statuses",
  paid: "Paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const SUBSCRIPTION_PAYMENT_STATUS_LABELS: Record<
  ProviderSubscriptionsReportFilters["status"],
  string
> = {
  all: "All statuses",
  paid: "Paid",
  pending: "Pending",
  failed: "Failed",
  expired: "Expired",
};

const USER_ROLE_LABELS: Record<UsersDirectoryRoleFilter, string> = {
  all: "All roles",
  customer: "Customers",
  provider: "Providers",
};

function formatInteger(value: number): string {
  return new Intl.NumberFormat("en-PH").format(value);
}

/** Short display for long report references; full value remains on the row and in details. */
export function shortenAdminReportReference(value: string): string {
  const reference = value.trim();
  if (!reference) return "Unavailable";
  return reference.length > 20
    ? `${reference.slice(0, 12)}…${reference.slice(-6)}`
    : reference;
}

function applyArchiveMetadataToPrintableSpec(
  spec: PrintableReportSpec,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): PrintableReportSpec {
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
    footerLabel: `FEASTA Archived Revenue Report (${archiveMetadata.archiveId}) - Retain until ${archiveMetadata.retainUntilLabel}`,
  };
}

export function buildPrintableReportSpec(
  payload: AdminReportModulePayload,
  archiveMetadata?: AdminReportArchiveExportMetadata,
): PrintableReportSpec {
  return applyArchiveMetadataToPrintableSpec(
    buildBasePrintableReportSpec(payload),
    archiveMetadata,
  );
}

function buildBasePrintableReportSpec(
  payload: AdminReportModulePayload,
): PrintableReportSpec {
  switch (payload.module) {
    case "total_revenue":
      return {
        module: "total_revenue",
        fileSlug: "feasta-total-revenue-report",
        title: "FEASTA Total Revenue Report",
        subtitle:
          "Combined FEASTA revenue earned from booking service fees and provider subscriptions.",
        periodLabel: payload.periodLabel,
        filterSummary: `Source: ${TOTAL_REVENUE_SOURCE_LABELS[payload.filters.source]}`,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Total FEASTA revenue",
            value: payload.summary.totalRevenueFormatted,
          },
          {
            label: "Net service fees",
            value: payload.summary.netServiceFeesFormatted,
          },
          {
            label: "Subscription revenue",
            value: payload.summary.subscriptionRevenueFormatted,
          },
          {
            label: "Revenue records",
            value: formatInteger(payload.summary.recordCount),
          },
        ],
        columns: [
          {key: "dateLabel", header: "Date", weight: 1.1},
          {key: "sourceLabel", header: "Source", weight: 0.9},
          {key: "reference", header: "Reference", weight: 1.25},
          {key: "partyLabel", header: "Provider / Party", weight: 1.4},
          {key: "grossFormatted", header: "Gross", weight: 0.95, align: "right"},
          {key: "refundedFormatted", header: "Refunded", weight: 0.95, align: "right"},
          {key: "netRevenueFormatted", header: "Net revenue", weight: 1.0, align: "right"},
          {key: "statusLabel", header: "Status", weight: 0.85},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          sourceLabel: row.sourceLabel,
          reference: shortenAdminReportReference(row.reference),
          partyLabel: row.partyLabel,
          grossFormatted: row.grossFormatted,
          refundedFormatted: row.refundedFormatted,
          netRevenueFormatted: row.netRevenueFormatted,
          statusLabel: row.statusLabel,
        })),
      };

    case "service_fees":
      return {
        module: "service_fees",
        fileSlug: "feasta-service-fees-report",
        title: "FEASTA Service Fees Report",
        subtitle: "Service fee earnings, refunded fees, and net FEASTA fee per payment.",
        periodLabel: payload.periodLabel,
        filterSummary: `Status: ${FEE_STATUS_LABELS[payload.filters.status]}`,
        generatedAt: payload.generatedAt,
        summary: [
          {label: "Fee payments", value: formatInteger(payload.summary.recordCount)},
          {label: "FEASTA fees earned", value: payload.summary.grossFeeEarnedFormatted},
          {label: "Refunded fees", value: payload.summary.feeRefundedFormatted},
          {label: "Net FEASTA fees", value: payload.summary.netFeeFormatted},
        ],
        columns: [
          {key: "dateLabel", header: "Date", weight: 1.05},
          {key: "paymentReference", header: "Payment", weight: 1.2},
          {key: "bookingCode", header: "Booking", weight: 1.05},
          {key: "customerName", header: "Customer", weight: 1.2},
          {key: "providerName", header: "Provider", weight: 1.2},
          {key: "paymentTypeLabel", header: "Type", weight: 0.95},
          {key: "customerPaidFormatted", header: "Customer paid", weight: 1.0, align: "right"},
          {key: "feeEarnedFormatted", header: "FEASTA fee", weight: 0.9, align: "right"},
          {key: "feeRefundedFormatted", header: "Fee refunded", weight: 0.9, align: "right"},
          {key: "netFeeFormatted", header: "Net fee", weight: 0.9, align: "right"},
          {key: "statusLabel", header: "Status", weight: 0.9},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          paymentReference: shortenAdminReportReference(row.id),
          bookingCode: row.bookingCode,
          customerName: row.customerName,
          providerName: row.providerName,
          paymentTypeLabel: row.paymentTypeLabel,
          customerPaidFormatted: row.customerPaidFormatted,
          feeEarnedFormatted: row.feeEarnedFormatted,
          feeRefundedFormatted: row.feeRefundedFormatted,
          netFeeFormatted: row.netFeeFormatted,
          statusLabel: row.statusLabel,
        })),
      };

    case "subscriptions":
      return {
        module: "subscriptions",
        fileSlug: "feasta-provider-subscriptions-report",
        title: "Provider Subscriptions Report",
        subtitle:
          "Provider subscription checkouts, billing periods, and FEASTA subscription revenue.",
        periodLabel: payload.periodLabel,
        filterSummary: `Status: ${SUBSCRIPTION_PAYMENT_STATUS_LABELS[payload.filters.status]}`,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Subscription payments",
            value: formatInteger(payload.summary.paymentCount),
          },
          {
            label: "Active paid plans now",
            value: formatInteger(payload.summary.activePremiumCount),
          },
          {
            label: "Subscription revenue",
            value: payload.summary.subscriptionRevenueFormatted,
          },
          {
            label: "Total collected (all-time)",
            value: payload.summary.totalCollectedFormatted,
          },
        ],
        columns: [
          {key: "dateLabel", header: "Date", weight: 1.15},
          {key: "reference", header: "Reference", weight: 1.25},
          {key: "providerName", header: "Provider", weight: 1.4},
          {key: "rateLabel", header: "Rate", weight: 0.85},
          {key: "methodLabel", header: "Method", weight: 0.85},
          {key: "periodLabel", header: "Billing period", weight: 1.35},
          {key: "amountFormatted", header: "Amount", weight: 0.95, align: "right"},
          {key: "statusLabel", header: "Status", weight: 0.85},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          reference: shortenAdminReportReference(row.reference),
          providerName: row.providerName,
          rateLabel: row.rateLabel,
          methodLabel: row.methodLabel,
          periodLabel: row.periodLabel,
          amountFormatted: row.amountFormatted,
          statusLabel: row.statusLabel,
        })),
      };

    case "bookings": {
      const hasFinancialRowTotals = payload.rows.some(
        (row) =>
          typeof row.paidInCentavos === "number" ||
          typeof row.refundedInCentavos === "number",
      );
      const totalPaidInCentavos = payload.rows.reduce(
        (sum, row) => sum + (row.paidInCentavos ?? 0),
        0,
      );
      const totalRefundedInCentavos = payload.rows.reduce(
        (sum, row) => sum + (row.refundedInCentavos ?? 0),
        0,
      );
      const formatPhp = (centavos: number) =>
        `₱${new Intl.NumberFormat("en-PH", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(centavos / 100)}`;
      return {
        module: "bookings",
        fileSlug: "feasta-bookings-report",
        title: "Bookings & Cancellations Report",
        subtitle: "Submitted bookings, event details, statuses, and recorded payments/refunds.",
        periodLabel: payload.periodLabel,
        filterSummary:
          payload.filters.status === "all"
            ? "Status: All statuses"
            : `Status: ${payload.filters.status.replace(/_/gu, " ")}`,
        generatedAt: payload.generatedAt,
        summary: [
          {label: "Total bookings", value: formatInteger(payload.summary.totalBookings)},
          {label: "Active", value: formatInteger(payload.summary.activeBookings)},
          {label: "Completed", value: formatInteger(payload.summary.completedBookings)},
          {label: "Cancelled", value: formatInteger(payload.summary.cancelledBookings)},
          {label: "Expired", value: formatInteger(payload.summary.expiredBookings)},
          {label: "Rejected", value: formatInteger(payload.summary.rejectedBookings)},
          ...(hasFinancialRowTotals
            ? [
                {label: "Total paid", value: formatPhp(totalPaidInCentavos)},
                {label: "Total refunded", value: formatPhp(totalRefundedInCentavos)},
              ]
            : []),
        ],
        columns: [
          {key: "bookingCode", header: "Booking", weight: 1.1},
          {key: "eventDateLabel", header: "Event date", weight: 1.0},
          {key: "eventTypeLabel", header: "Event type", weight: 1.0},
          {key: "customerName", header: "Customer", weight: 1.2},
          {key: "providerNames", header: "Provider(s)", weight: 1.35},
          {key: "bookingStatusLabel", header: "Booking status", weight: 1.05},
          {key: "paymentStatusLabel", header: "Payment", weight: 0.95},
          {key: "paidFormatted", header: "Paid", weight: 0.95, align: "right"},
          {key: "refundedFormatted", header: "Refunded", weight: 0.95, align: "right"},
        ],
        rows: payload.rows.map((row) => ({
          bookingCode: row.bookingCode,
          eventDateLabel: row.eventDateLabel,
          eventTypeLabel: row.eventTypeLabel,
          customerName: row.customerName,
          providerNames: row.providerNames,
          bookingStatusLabel: row.bookingStatusLabel,
          paymentStatusLabel: row.paymentStatusLabel,
          paidFormatted: row.paidFormatted,
          refundedFormatted: row.refundedFormatted,
        })),
      };
    }

    case "providers": {
      const categoryLabel = payload.filters.serviceCategory
        ? payload.availableServiceCategories.find(
            ([code]) => code === payload.filters.serviceCategory,
          )?.[1] ?? payload.filters.serviceCategory
        : "All service categories";
      return {
        module: "providers",
        fileSlug: "feasta-provider-performance-report",
        title: "Provider Performance & Ratings Report",
        subtitle: "Provider rankings by booking volume, completed events, ratings, and gross booking value.",
        periodLabel: payload.periodLabel,
        filterSummary: `Category: ${categoryLabel} | Sorted by: ${SORT_LABELS[payload.filters.sortBy]}`,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Providers with activity",
            value: formatInteger(payload.summary.providerCount),
          },
          {label: "Most bookings", value: payload.summary.topByBookingsLabel},
          {
            label: "Highest rated (all-time)",
            value: payload.summary.highestRatedLabel,
          },
          {label: "Completed events", value: formatInteger(payload.summary.totalCompletedEvents)},
        ],
        columns: [
          {key: "rank", header: "#", weight: 0.45, align: "right"},
          {key: "providerName", header: "Provider", weight: 1.55},
          {key: "serviceCategoryLabel", header: "Service category", weight: 1.15},
          {key: "totalBookings", header: "Bookings", weight: 0.75, align: "right"},
          {key: "completedEvents", header: "Completed", weight: 0.8, align: "right"},
          {key: "cancelledBookings", header: "Cancelled", weight: 0.8, align: "right"},
          {key: "acceptanceRateFormatted", header: "Acceptance", weight: 0.85, align: "right"},
          {key: "ratingLabel", header: "Rating", weight: 1.05},
          {key: "grossValueFormatted", header: "Gross value", weight: 1.15, align: "right"},
        ],
        rows: payload.rows.map((row) => ({
          rank: String(row.rank),
          providerName: row.providerName,
          serviceCategoryLabel: row.serviceCategoryLabel,
          totalBookings: formatInteger(row.totalBookings),
          completedEvents: formatInteger(row.completedEvents),
          cancelledBookings: formatInteger(row.cancelledBookings),
          acceptanceRateFormatted: row.acceptanceRateFormatted,
          ratingLabel: row.ratingLabel,
          grossValueFormatted: row.grossValueFormatted,
        })),
      };
    }

    case "users": {
      const municipalityLabel = payload.filters.municipality
        ? payload.municipalities.find(([key]) => key === payload.filters.municipality)?.[1] ??
          payload.filters.municipality
        : "All municipalities";
      return {
        module: "users",
        fileSlug: "feasta-users-directory-report",
        title: "Users Directory Report",
        subtitle: "Registered FEASTA customer and provider accounts.",
        periodLabel: payload.periodLabel,
        filterSummary: `${USER_ROLE_LABELS[payload.filters.role]} | Status: ${payload.filters.status === "all" ? "All statuses" : payload.filters.status} | Municipality: ${municipalityLabel}`,
        generatedAt: payload.generatedAt,
        summary: [
          {label: "Total users", value: formatInteger(payload.summary.totalUsers)},
          {label: "Customers", value: formatInteger(payload.summary.customersCount)},
          {label: "Providers", value: formatInteger(payload.summary.providersCount)},
          {label: "Active accounts", value: formatInteger(payload.summary.activeCount)},
          ...(payload.summary.inactiveCount > 0
            ? [
                {
                  label: "Inactive accounts",
                  value: formatInteger(payload.summary.inactiveCount),
                },
              ]
            : []),
          ...(payload.summary.blockedCount > 0
            ? [
                {
                  label: "Blocked accounts",
                  value: formatInteger(payload.summary.blockedCount),
                },
              ]
            : []),
        ],
        columns: [
          {key: "fullName", header: "Full name", weight: 1.35},
          {key: "roleLabel", header: "Role", weight: 0.75},
          {key: "email", header: "Email", weight: 1.55},
          {key: "phone", header: "Phone", weight: 1.0},
          {key: "municipality", header: "Municipality", weight: 1.1},
          {
            key: "bookingsCount",
            header: "Bookings / requests",
            weight: 0.95,
            align: "right",
          },
          {key: "dateJoinedLabel", header: "Date joined", weight: 0.95},
          {key: "status", header: "Status", weight: 0.85},
        ],
        rows: payload.rows.map((row) => ({
          fullName: row.fullName,
          roleLabel: row.roleLabel,
          email: row.email,
          phone: row.phone,
          municipality: row.municipality,
          bookingsCount: formatInteger(row.bookingsCount),
          dateJoinedLabel: row.dateJoinedLabel,
          status: row.status,
        })),
      };
    }
  }
}
