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
  "service_fees",
  "fee_withdrawals",
  "subscriptions",
  "bookings",
  "providers",
  "users",
] as const;

export type AdminReportModuleId = (typeof ADMIN_REPORT_MODULE_IDS)[number];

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

export type ServiceFeesReportFilters = DateFilterFields & {
  status: "all" | "paid" | "partially_refunded" | "refunded";
};

export type FeeWithdrawalsSourceFilter =
  | "all"
  | "service_fees"
  | "subscriptions";

export type FeeWithdrawalsReportFilters = DateFilterFields & {
  method: "all" | "gcash" | "bank";
  source?: FeeWithdrawalsSourceFilter;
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
  | {module: "service_fees"; filters: ServiceFeesReportFilters}
  | {module: "fee_withdrawals"; filters: FeeWithdrawalsReportFilters}
  | {module: "subscriptions"; filters: ProviderSubscriptionsReportFilters}
  | {module: "bookings"; filters: BookingsReportFilters}
  | {module: "providers"; filters: ProviderPerformanceReportFilters}
  | {module: "users"; filters: UsersDirectoryReportFilters};

export type ServiceFeeReportRow = {
  id: string;
  dateLabel: string;
  bookingCode: string;
  customerName: string;
  providerName: string;
  paymentTypeLabel: string;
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

export type FeeWithdrawalReportRow = {
  id: string;
  dateLabel: string;
  reference: string;
  sourceLabel?: string;
  methodLabel: string;
  accountName: string;
  destination: string;
  amountFormatted: string;
  statusLabel: string;
};

export type FeeWithdrawalsReportPayload = {
  module: "fee_withdrawals";
  generatedAt: string;
  periodLabel: string;
  filters: FeeWithdrawalsReportFilters;
  availableMethods: Array<"gcash" | "bank">;
  availableSources?: Array<"service_fees" | "subscriptions">;
  summary: {
    withdrawalCount: number;
    totalWithdrawnInCentavos: number;
    totalWithdrawnFormatted: string;
    currentAvailableInCentavos: number;
    currentAvailableFormatted: string;
    serviceFeesAvailableInCentavos: number;
    serviceFeesAvailableFormatted: string;
    subscriptionsAvailableInCentavos: number;
    subscriptionsAvailableFormatted: string;
  };
  rows: FeeWithdrawalReportRow[];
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
    availableToWithdrawInCentavos: number;
    availableToWithdrawFormatted: string;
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
  | ServiceFeesReportPayload
  | FeeWithdrawalsReportPayload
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

export const DEFAULT_SERVICE_FEES_FILTERS: ServiceFeesReportFilters = {
  datePreset: "last_30_days",
  startDate: null,
  endDate: null,
  status: "all",
};

export const DEFAULT_FEE_WITHDRAWALS_FILTERS: FeeWithdrawalsReportFilters = {
  datePreset: "last_30_days",
  startDate: null,
  endDate: null,
  method: "all",
  source: "all",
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
  return "service_fees";
}

export function defaultAdminReportModuleRequest(
  moduleId: AdminReportModuleId,
): AdminReportModuleRequest {
  switch (moduleId) {
    case "service_fees":
      return {module: "service_fees", filters: DEFAULT_SERVICE_FEES_FILTERS};
    case "fee_withdrawals":
      return {
        module: "fee_withdrawals",
        filters: DEFAULT_FEE_WITHDRAWALS_FILTERS,
      };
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

const FEE_STATUS_LABELS: Record<ServiceFeesReportFilters["status"], string> = {
  all: "All statuses",
  paid: "Paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const WITHDRAWAL_METHOD_LABELS: Record<
  FeeWithdrawalsReportFilters["method"],
  string
> = {
  all: "All methods",
  gcash: "GCash",
  bank: "Bank transfer",
};

const WITHDRAWAL_SOURCE_LABELS: Record<FeeWithdrawalsSourceFilter, string> = {
  all: "All wallets",
  service_fees: "Service fees",
  subscriptions: "Provider subscriptions",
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

export function buildPrintableReportSpec(
  payload: AdminReportModulePayload,
): PrintableReportSpec {
  switch (payload.module) {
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

    case "fee_withdrawals": {
      const sourceFilter = payload.filters.source ?? "all";
      const hasSourceColumn = payload.rows.some((row) => Boolean(row.sourceLabel));
      return {
        module: "fee_withdrawals",
        fileSlug: "feasta-fee-withdrawals-report",
        title: "FEASTA Fee Withdrawals Report",
        subtitle:
          "Recorded withdrawals from FEASTA service fee and provider subscription wallets.",
        periodLabel: payload.periodLabel,
        filterSummary: hasSourceColumn || sourceFilter !== "all"
          ? `Wallet: ${WITHDRAWAL_SOURCE_LABELS[sourceFilter]} | Method: ${WITHDRAWAL_METHOD_LABELS[payload.filters.method]}`
          : `Method: ${WITHDRAWAL_METHOD_LABELS[payload.filters.method]}`,
        generatedAt: payload.generatedAt,
        summary: [
          {label: "Withdrawals", value: formatInteger(payload.summary.withdrawalCount)},
          {label: "Total withdrawn", value: payload.summary.totalWithdrawnFormatted},
          ...(sourceFilter === "all"
            ? [
                {
                  label: "Available now · Service fees",
                  value: payload.summary.serviceFeesAvailableFormatted,
                },
                {
                  label: "Available now · Subscriptions",
                  value: payload.summary.subscriptionsAvailableFormatted,
                },
              ]
            : [
                {
                  label: "Available now",
                  value: payload.summary.currentAvailableFormatted,
                },
              ]),
        ],
        columns: [
          {key: "dateLabel", header: "Date withdrawn", weight: 1.2},
          {key: "reference", header: "Reference", weight: 1.35},
          ...(hasSourceColumn
            ? [{key: "sourceLabel", header: "Wallet", weight: 1.05}]
            : []),
          {key: "methodLabel", header: "Method", weight: 0.95},
          {key: "accountName", header: "Account name", weight: 1.25},
          {key: "destination", header: "Destination", weight: 1.35},
          {key: "amountFormatted", header: "Amount", weight: 1.0, align: "right" as const},
        ],
        rows: payload.rows.map((row) => ({
          dateLabel: row.dateLabel,
          reference: shortenAdminReportReference(row.reference),
          ...(hasSourceColumn
            ? {sourceLabel: row.sourceLabel ?? "Service fees"}
            : {}),
          methodLabel: row.methodLabel,
          accountName: row.accountName,
          destination: row.destination,
          amountFormatted: row.amountFormatted,
        })),
      };
    }

    case "subscriptions":
      return {
        module: "subscriptions",
        fileSlug: "feasta-provider-subscriptions-report",
        title: "Provider Subscriptions Report",
        subtitle:
          "Provider Premium subscription checkouts, billing periods, and FEASTA subscription revenue.",
        periodLabel: payload.periodLabel,
        filterSummary: `Status: ${SUBSCRIPTION_PAYMENT_STATUS_LABELS[payload.filters.status]}`,
        generatedAt: payload.generatedAt,
        summary: [
          {
            label: "Subscription payments",
            value: formatInteger(payload.summary.paymentCount),
          },
          {
            label: "Active Premium now",
            value: formatInteger(payload.summary.activePremiumCount),
          },
          {
            label: "Subscription revenue",
            value: payload.summary.subscriptionRevenueFormatted,
          },
          {
            label: "Available now",
            value: payload.summary.availableToWithdrawFormatted,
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

    case "bookings":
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
