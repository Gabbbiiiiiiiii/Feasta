"use client";

import {
  Archive,
  Award,
  CalendarDays,
  CircleDollarSign,
  Crown,
  Printer,
  ReceiptText,
  RotateCcw,
  Star,
  Users,
} from "lucide-react";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type {MainEventStatus} from "@feasta/shared-types";

import {
  createAdminReportArchiveAction,
  deleteAdminReportArchiveAction,
  loadAdminReportArchiveDetailAction,
  loadAdminReportArchivesAction,
  loadAdminReportBookingDetailsAction,
  loadAdminReportModuleAction,
  loadAdminReportPaymentDetailsAction,
} from "@/app/admin/reports/actions";
import {BookingDetailsDrawer} from "@/components/admin/bookings/booking-details-drawer";
import {PaymentDetailsDrawer} from "@/components/admin/payments/payment-details-drawer";
import {paymentReferenceLabel} from "@/components/admin/payments/payment-formatters";
import {AdminReportArchiveDetailsDrawer} from "@/components/admin/reports/admin-report-archive-details-drawer";
import {AdminReportArchivesPanel} from "@/components/admin/reports/admin-report-archives-panel";
import {AdminReportExportMenu} from "@/components/admin/reports/admin-report-export-menu";
import {ArchiveRevenueReportDialog} from "@/components/admin/reports/archive-revenue-report-dialog";
import {
  ReportRecordDetailsDrawer,
  type SelectedReportRecordDetail,
} from "@/components/admin/reports/report-record-details-drawer";
import {CursorPagination} from "@/components/data/cursor-pagination";
import {DataTable, type DataTableColumn} from "@/components/data/data-table";
import {TableLoadingSkeleton} from "@/components/feedback/application-states";
import {feastaToast} from "@/components/feedback/toast";
import {PhilippineDateInput} from "@/components/forms/philippine-date-input";
import {PageHeading} from "@/components/layout/page-heading";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {filledRatingStarClassName} from "@/components/ui/rating-styles";
import {Select} from "@/components/ui/select";
import {
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {
  adminBookingNumber,
  adminBookingStatusLabel,
} from "@/lib/admin/bookings/admin-booking-labels";
import type {AdminBooking} from "@/lib/admin/bookings/admin-booking-types";
import type {AdminPaymentDetails} from "@/lib/admin/payments/admin-payment-types";
import {
  ADMIN_REPORT_DIRECTORY_LIMIT_HINT,
  ADMIN_REPORT_RECORD_LIMIT_HINT,
  buildPrintableReportSpec,
  DEFAULT_BOOKINGS_REPORT_FILTERS,
  DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
  DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
  DEFAULT_SERVICE_FEES_FILTERS,
  DEFAULT_TOTAL_REVENUE_FILTERS,
  DEFAULT_USERS_DIRECTORY_FILTERS,
  shortenAdminReportReference,
  type AdminReportModuleDatePreset,
  type AdminReportModuleId,
  type AdminReportModulePayload,
  type AdminReportModuleRequest,
  type AdminReportsWorkspaceTabId,
  type BookingReportRow,
  type BookingsReportFilters,
  type BookingsReportPayload,
  type DateFilterFields,
  type ProviderPerformanceReportFilters,
  type ProviderPerformanceReportPayload,
  type ProviderPerformanceReportRow,
  type ProviderPerformanceSort,
  type ProviderSubscriptionReportRow,
  type ProviderSubscriptionsReportFilters,
  type ProviderSubscriptionsReportPayload,
  type ServiceFeeReportRow,
  type ServiceFeesReportFilters,
  type ServiceFeesReportPayload,
  type TotalRevenueReportFilters,
  type TotalRevenueReportPayload,
  type TotalRevenueReportRow,
  type TotalRevenueSourceFilter,
  type UserDirectoryStatus,
  type UsersDirectoryReportFilters,
  type UsersDirectoryReportPayload,
  type UsersDirectoryReportRow,
  type UsersDirectoryRoleFilter,
} from "@/lib/admin/reports/admin-report-modules-types";
import {
  archiveExportMetadataFromItem,
  DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS,
  isArchivableAdminReportModule,
  type AdminReportArchiveDetail,
  type AdminReportArchiveListFilters,
  type AdminReportArchiveListItem,
  type AdminReportArchiveListPayload,
  type AdminReportArchiveRetentionInput,
  type ArchivableAdminReportPayload,
  type CreateAdminReportArchiveInput,
} from "@/lib/admin/reports/admin-report-archive-types";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {
  downloadSubModuleReportCsv,
  downloadSubModuleReportExcel,
} from "@/lib/admin/reports/admin-report-spreadsheet";
import {DEFAULT_REVENUE_REPORT_RETENTION_YEARS} from "@/lib/admin/settings/admin-report-retention-policy-types";
import {computeTotalPages, formatPageLabel} from "@/lib/pagination";
import {cn} from "@/lib/utils";

const PAGE_SIZE = 10;

type ReportTabMeta = {
  id: AdminReportsWorkspaceTabId;
  label: string;
  description: string;
  Icon: typeof ReceiptText;
};

const REPORT_TABS: readonly ReportTabMeta[] = [
  {
    id: "total_revenue",
    label: "Total Revenue",
    description:
      "Combined FEASTA revenue earned from booking service fees and provider subscriptions.",
    Icon: CircleDollarSign,
  },
  {
    id: "service_fees",
    label: "FEASTA Service Fees",
    description:
      "History of FEASTA service fees earned, refunded fees, and net FEASTA fees per payment.",
    Icon: ReceiptText,
  },
  {
    id: "subscriptions",
    label: "Provider Subscriptions",
    description:
      "History of provider subscription payments, billing periods, and subscription revenue.",
    Icon: Crown,
  },
  {
    id: "bookings",
    label: "Bookings & Cancellations",
    description:
      "Bookings submitted in the selected period, with event dates, statuses, payments, and cancellations.",
    Icon: CalendarDays,
  },
  {
    id: "providers",
    label: "Provider Performance",
    description:
      "Providers with booking or payment activity in the selected period, ranked by volume, ratings, completed events, and gross value. Ratings are all-time.",
    Icon: Award,
  },
  {
    id: "users",
    label: "Users Directory",
    description:
      "Registered FEASTA customer and provider accounts. Bookings / requests counts customer bookings and provider requests.",
    Icon: Users,
  },
  {
    id: "archives",
    label: "Archives",
    description:
      "Immutable archived revenue report snapshots with retention locks. Export snapshots at any time, or permanently delete them once their retention date passes.",
    Icon: Archive,
  },
];

const DATE_PRESET_OPTIONS: readonly (readonly [
  AdminReportModuleDatePreset,
  string,
])[] = [
  ["all_time", "All time"],
  ["today", "Today"],
  ["last_7_days", "Last 7 days"],
  ["last_30_days", "Last 30 days"],
  ["last_3_months", "Last 3 calendar months"],
  ["this_year", "This year"],
  ["custom", "Custom dates"],
];

const TOTAL_REVENUE_SOURCE_OPTION_LABELS: Record<
  Exclude<TotalRevenueSourceFilter, "all">,
  string
> = {
  service_fees: "Booking service fees",
  subscriptions: "Provider subscriptions",
};

const FEE_STATUS_OPTION_LABELS: Record<
  Exclude<ServiceFeesReportFilters["status"], "all">,
  string
> = {
  paid: "Paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const SUBSCRIPTION_STATUS_OPTION_LABELS: Record<
  Exclude<ProviderSubscriptionsReportFilters["status"], "all">,
  string
> = {
  paid: "Paid",
  pending: "Pending",
  failed: "Failed",
  expired: "Expired",
};

const USER_ROLE_OPTION_LABELS: Record<
  Exclude<UsersDirectoryRoleFilter, "all">,
  string
> = {
  customer: "Customers",
  provider: "Providers",
};

function displayReportAmount(value: string, visible: boolean): string {
  if (visible) return value;
  const trimmed = value.trim();
  if (trimmed.startsWith("₱") || trimmed.startsWith("-₱")) {
    return maskSensitiveAmount("₱");
  }
  return value;
}

type ModulePayloadMap = {
  total_revenue?: TotalRevenueReportPayload;
  service_fees?: ServiceFeesReportPayload;
  subscriptions?: ProviderSubscriptionsReportPayload;
  bookings?: BookingsReportPayload;
  providers?: ProviderPerformanceReportPayload;
  users?: UsersDirectoryReportPayload;
};

type AdminReportsWorkspaceClientProps = {
  initialServiceFees?: ServiceFeesReportPayload;
  initialTab?: AdminReportsWorkspaceTabId;
  initialPayload?: AdminReportModulePayload;
  initialArchives?: AdminReportArchiveListPayload;
  initialDefaultRetentionYears?: number;
};

export function AdminReportsWorkspaceClient({
  initialServiceFees,
  initialTab,
  initialPayload,
  initialArchives,
  initialDefaultRetentionYears = DEFAULT_REVENUE_REPORT_RETENTION_YEARS,
}: AdminReportsWorkspaceClientProps) {
  const seedPayload = initialPayload ?? initialServiceFees;
  const resolvedInitialTab: AdminReportsWorkspaceTabId =
    initialTab ?? seedPayload?.module ?? "total_revenue";

  const [activeTab, setActiveTab] =
    useState<AdminReportsWorkspaceTabId>(resolvedInitialTab);
  const [amountsVisible, setAmountsVisible] = useState(false);
  const [payloads, setPayloads] = useState<ModulePayloadMap>(() =>
    seedPayload ? {[seedPayload.module]: seedPayload} : {},
  );
  const [defaultRetentionYears, setDefaultRetentionYears] = useState<number>(
    initialArchives?.defaultRetentionYears ?? initialDefaultRetentionYears,
  );
  const [archivesPayload, setArchivesPayload] =
    useState<AdminReportArchiveListPayload | null>(initialArchives ?? null);
  const [archivesFilters, setArchivesFilters] =
    useState<AdminReportArchiveListFilters>(
      initialArchives?.filters ?? DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS,
    );
  const [archivesLoading, setArchivesLoading] = useState(false);
  const [archivesError, setArchivesError] = useState<string | undefined>(
    undefined,
  );
  const [archivesPageIndex, setArchivesPageIndex] = useState(0);

  const [totalRevenueFilters, setTotalRevenueFilters] =
    useState<TotalRevenueReportFilters>(
      seedPayload?.module === "total_revenue"
        ? seedPayload.filters
        : DEFAULT_TOTAL_REVENUE_FILTERS,
    );
  const [serviceFeesFilters, setServiceFeesFilters] =
    useState<ServiceFeesReportFilters>(
      seedPayload?.module === "service_fees"
        ? seedPayload.filters
        : DEFAULT_SERVICE_FEES_FILTERS,
    );
  const [subscriptionsFilters, setSubscriptionsFilters] =
    useState<ProviderSubscriptionsReportFilters>(
      seedPayload?.module === "subscriptions"
        ? seedPayload.filters
        : DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
    );
  const [bookingsFilters, setBookingsFilters] =
    useState<BookingsReportFilters>(
      seedPayload?.module === "bookings"
        ? seedPayload.filters
        : DEFAULT_BOOKINGS_REPORT_FILTERS,
    );
  const [providersFilters, setProvidersFilters] =
    useState<ProviderPerformanceReportFilters>(
      seedPayload?.module === "providers"
        ? seedPayload.filters
        : DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
    );
  const [usersFilters, setUsersFilters] =
    useState<UsersDirectoryReportFilters>(
      seedPayload?.module === "users"
        ? seedPayload.filters
        : DEFAULT_USERS_DIRECTORY_FILTERS,
    );

  const [pageIndexByTab, setPageIndexByTab] = useState<
    Record<AdminReportModuleId, number>
  >({
    total_revenue: 0,
    service_fees: 0,
    subscriptions: 0,
    bookings: 0,
    providers: 0,
    users: 0,
  });

  const [errorByTab, setErrorByTab] = useState<
    Partial<Record<AdminReportModuleId, string>>
  >({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<
    "excel" | "pdf" | null
  >(null);
  const [loadingTab, setLoadingTab] = useState<AdminReportModuleId | null>(
    null,
  );
  const isPending =
    activeTab === "archives" ? archivesLoading : loadingTab === activeTab;

  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveSubmitting, setArchiveSubmitting] = useState(false);
  const [archiveSubmitError, setArchiveSubmitError] = useState<string | null>(
    null,
  );
  const [selectedArchiveForDrawer, setSelectedArchiveForDrawer] =
    useState<AdminReportArchiveListItem | null>(null);
  const [archiveDrawerOpen, setArchiveDrawerOpen] = useState(false);
  const [archiveDetail, setArchiveDetail] =
    useState<AdminReportArchiveDetail | null>(null);
  const [archiveDetailLoading, setArchiveDetailLoading] = useState(false);
  const [archiveDetailError, setArchiveDetailError] = useState<string | null>(
    null,
  );
  const [busyArchiveId, setBusyArchiveId] = useState<string | null>(null);
  const [pendingDeleteArchive, setPendingDeleteArchive] =
    useState<AdminReportArchiveListItem | null>(null);
  const [deleteArchiveSubmitting, setDeleteArchiveSubmitting] = useState(false);

  const [selectedFeeRow, setSelectedFeeRow] =
    useState<ServiceFeeReportRow | null>(null);
  const [paymentDrawerOpen, setPaymentDrawerOpen] = useState(false);
  const [paymentDetails, setPaymentDetails] =
    useState<AdminPaymentDetails | null>(null);
  const [paymentDetailsLoading, setPaymentDetailsLoading] = useState(false);
  const [paymentDetailsError, setPaymentDetailsError] = useState<
    string | undefined
  >(undefined);

  const [selectedBookingRow, setSelectedBookingRow] =
    useState<BookingReportRow | null>(null);
  const [bookingDrawerOpen, setBookingDrawerOpen] = useState(false);
  const [bookingDetails, setBookingDetails] = useState<AdminBooking | null>(
    null,
  );
  const [bookingDetailsLoading, setBookingDetailsLoading] = useState(false);
  const [bookingDetailsError, setBookingDetailsError] = useState<
    string | undefined
  >(undefined);

  const [selectedReportRecord, setSelectedReportRecord] =
    useState<SelectedReportRecordDetail | null>(null);
  const [reportRecordDrawerOpen, setReportRecordDrawerOpen] = useState(false);

  const paymentDetailRequestId = useRef(0);
  const bookingDetailRequestId = useRef(0);
  const archivesRequestId = useRef(0);
  const archiveDetailRequestId = useRef(0);

  const requestCounter = useRef<Record<AdminReportModuleId, number>>({
    total_revenue: 0,
    service_fees: 0,
    subscriptions: 0,
    bookings: 0,
    providers: 0,
    users: 0,
  });
  const tabRefs = useRef<
    Record<AdminReportsWorkspaceTabId, HTMLButtonElement | null>
  >({
    total_revenue: null,
    service_fees: null,
    subscriptions: null,
    bookings: null,
    providers: null,
    users: null,
    archives: null,
  });

  const fetchArchives = useCallback(
    (filters: AdminReportArchiveListFilters) => {
      const reqId = ++archivesRequestId.current;
      setArchivesError(undefined);
      setActionError(null);
      setArchivesLoading(true);

      void loadAdminReportArchivesAction(filters)
        .then((result) => {
          if (archivesRequestId.current !== reqId) return;
          setArchivesPayload(result);
          setDefaultRetentionYears(result.defaultRetentionYears);
          setArchivesPageIndex(0);
        })
        .catch((err: unknown) => {
          if (archivesRequestId.current !== reqId) return;
          setArchivesError(
            err instanceof Error && err.message.trim()
              ? err.message
              : "Archived reports could not be loaded. Please try again.",
          );
        })
        .finally(() => {
          if (archivesRequestId.current === reqId) {
            setArchivesLoading(false);
          }
        });
    },
    [],
  );

  const fetchModule = useCallback((request: AdminReportModuleRequest) => {
    const tab = request.module;
    const reqId = ++requestCounter.current[tab];
    setErrorByTab((current) => ({...current, [tab]: undefined}));
    setActionError(null);
    setLoadingTab(tab);

    void loadAdminReportModuleAction(request)
      .then((result) => {
        if (requestCounter.current[tab] !== reqId) return;

        setPayloads((current) => ({
          ...current,
          [tab]: result,
        }));
        setPageIndexByTab((current) => ({...current, [tab]: 0}));
      })
      .catch((err: unknown) => {
        if (requestCounter.current[tab] !== reqId) return;
        setErrorByTab((current) => ({
          ...current,
          [tab]:
            err instanceof Error
              ? err.message
              : "This report could not be loaded. Please try again.",
        }));
      })
      .finally(() => {
        if (requestCounter.current[tab] === reqId) {
          setLoadingTab((current) => (current === tab ? null : current));
        }
      });
  }, []);

  const currentRequestForTab = useCallback(
    (tab: AdminReportModuleId): AdminReportModuleRequest => {
      switch (tab) {
        case "total_revenue":
          return {module: "total_revenue", filters: totalRevenueFilters};
        case "service_fees":
          return {module: "service_fees", filters: serviceFeesFilters};
        case "subscriptions":
          return {module: "subscriptions", filters: subscriptionsFilters};
        case "bookings":
          return {module: "bookings", filters: bookingsFilters};
        case "providers":
          return {module: "providers", filters: providersFilters};
        case "users":
          return {module: "users", filters: usersFilters};
      }
    },
    [
      bookingsFilters,
      providersFilters,
      serviceFeesFilters,
      subscriptionsFilters,
      totalRevenueFilters,
      usersFilters,
    ],
  );

  const closeAllDetailDrawers = useCallback(() => {
    paymentDetailRequestId.current += 1;
    bookingDetailRequestId.current += 1;
    archiveDetailRequestId.current += 1;
    setPaymentDrawerOpen(false);
    setPaymentDetailsLoading(false);
    setBookingDrawerOpen(false);
    setBookingDetailsLoading(false);
    setReportRecordDrawerOpen(false);
    setArchiveDrawerOpen(false);
    setArchiveDetailLoading(false);
  }, []);

  const openPaymentDetails = useCallback((row: ServiceFeeReportRow) => {
    const reqId = ++paymentDetailRequestId.current;
    setSelectedFeeRow(row);
    setPaymentDetails(null);
    setPaymentDetailsError(undefined);
    setPaymentDetailsLoading(true);
    setPaymentDrawerOpen(true);

    void loadAdminReportPaymentDetailsAction(row.id)
      .then((result) => {
        if (paymentDetailRequestId.current !== reqId) return;
        setPaymentDetails(result.details);
      })
      .catch((err: unknown) => {
        if (paymentDetailRequestId.current !== reqId) return;
        setPaymentDetailsError(
          err instanceof Error && err.message.trim()
            ? err.message
            : "Payment details could not be loaded. Please try again.",
        );
      })
      .finally(() => {
        if (paymentDetailRequestId.current === reqId) {
          setPaymentDetailsLoading(false);
        }
      });
  }, []);

  const handlePaymentDrawerOpenChange = useCallback((open: boolean) => {
    setPaymentDrawerOpen(open);
    if (!open) {
      paymentDetailRequestId.current += 1;
      setPaymentDetailsLoading(false);
    }
  }, []);

  const openBookingDetails = useCallback((row: BookingReportRow) => {
    const reqId = ++bookingDetailRequestId.current;
    setSelectedBookingRow(row);
    setBookingDetails(null);
    setBookingDetailsError(undefined);
    setBookingDetailsLoading(true);
    setBookingDrawerOpen(true);

    void loadAdminReportBookingDetailsAction(row.id)
      .then((result) => {
        if (bookingDetailRequestId.current !== reqId) return;
        setBookingDetails(result.booking);
      })
      .catch((err: unknown) => {
        if (bookingDetailRequestId.current !== reqId) return;
        setBookingDetailsError(
          err instanceof Error && err.message.trim()
            ? err.message
            : "Booking details could not be loaded. Please try again.",
        );
      })
      .finally(() => {
        if (bookingDetailRequestId.current === reqId) {
          setBookingDetailsLoading(false);
        }
      });
  }, []);

  const handleBookingDrawerOpenChange = useCallback((open: boolean) => {
    setBookingDrawerOpen(open);
    if (!open) {
      bookingDetailRequestId.current += 1;
      setBookingDetailsLoading(false);
    }
  }, []);

  const openReportRecordDetails = useCallback(
    (record: SelectedReportRecordDetail) => {
      setSelectedReportRecord(record);
      setReportRecordDrawerOpen(true);
    },
    [],
  );

  const openArchiveDetails = useCallback(
    (archive: AdminReportArchiveListItem) => {
      const reqId = ++archiveDetailRequestId.current;
      setSelectedArchiveForDrawer(archive);
      setArchiveDetail(null);
      setArchiveDetailError(null);
      setArchiveDetailLoading(true);
      setArchiveDrawerOpen(true);

      void loadAdminReportArchiveDetailAction(archive.archiveId)
        .then((result) => {
          if (archiveDetailRequestId.current !== reqId) return;
          setArchiveDetail(result);
        })
        .catch((err: unknown) => {
          if (archiveDetailRequestId.current !== reqId) return;
          setArchiveDetailError(
            err instanceof Error && err.message.trim()
              ? err.message
              : "Archived snapshot details could not be loaded. Please try again.",
          );
        })
        .finally(() => {
          if (archiveDetailRequestId.current === reqId) {
            setArchiveDetailLoading(false);
          }
        });
    },
    [],
  );

  const handleArchiveDrawerOpenChange = useCallback((open: boolean) => {
    setArchiveDrawerOpen(open);
    if (!open) {
      archiveDetailRequestId.current += 1;
      setArchiveDetailLoading(false);
    }
  }, []);

  const selectTab = useCallback(
    (tab: AdminReportsWorkspaceTabId) => {
      closeAllDetailDrawers();
      setActiveTab(tab);
      setActionError(null);
      if (tab === "archives") {
        if (!archivesPayload) {
          fetchArchives(archivesFilters);
        }
        return;
      }
      if (!payloads[tab]) {
        fetchModule(currentRequestForTab(tab));
      }
    },
    [
      archivesFilters,
      archivesPayload,
      closeAllDetailDrawers,
      currentRequestForTab,
      fetchArchives,
      fetchModule,
      payloads,
    ],
  );

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % REPORT_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + REPORT_TABS.length) % REPORT_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = REPORT_TABS.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = REPORT_TABS[nextIndex];
    selectTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const applyActiveFilters = () => {
    if (activeTab === "archives") {
      fetchArchives(archivesFilters);
      return;
    }
    const request = currentRequestForTab(activeTab);
    if (
      request.module !== "users" &&
      request.filters.datePreset === "custom" &&
      (!request.filters.startDate || !request.filters.endDate)
    ) {
      setErrorByTab((current) => ({
        ...current,
        [activeTab]:
          "Choose both a start date and an end date for a custom report.",
      }));
      return;
    }
    fetchModule(request);
  };

  const resetActiveFilters = () => {
    if (activeTab === "archives") {
      setArchivesFilters(DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS);
      fetchArchives(DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS);
      return;
    }
    switch (activeTab) {
      case "total_revenue":
        setTotalRevenueFilters(DEFAULT_TOTAL_REVENUE_FILTERS);
        fetchModule({
          module: "total_revenue",
          filters: DEFAULT_TOTAL_REVENUE_FILTERS,
        });
        break;
      case "service_fees":
        setServiceFeesFilters(DEFAULT_SERVICE_FEES_FILTERS);
        fetchModule({
          module: "service_fees",
          filters: DEFAULT_SERVICE_FEES_FILTERS,
        });
        break;
      case "subscriptions":
        setSubscriptionsFilters(DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS);
        fetchModule({
          module: "subscriptions",
          filters: DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
        });
        break;
      case "bookings":
        setBookingsFilters(DEFAULT_BOOKINGS_REPORT_FILTERS);
        fetchModule({
          module: "bookings",
          filters: DEFAULT_BOOKINGS_REPORT_FILTERS,
        });
        break;
      case "providers":
        setProvidersFilters(DEFAULT_PROVIDER_PERFORMANCE_FILTERS);
        fetchModule({
          module: "providers",
          filters: DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
        });
        break;
      case "users":
        setUsersFilters(DEFAULT_USERS_DIRECTORY_FILTERS);
        fetchModule({
          module: "users",
          filters: DEFAULT_USERS_DIRECTORY_FILTERS,
        });
        break;
    }
  };

  const activeMeta =
    REPORT_TABS.find((tab) => tab.id === activeTab) ?? REPORT_TABS[0];
  const activePayload: AdminReportModulePayload | undefined =
    activeTab === "archives" ? undefined : payloads[activeTab];
  const activeError =
    activeTab === "archives" ? undefined : errorByTab[activeTab];
  const activePageIndex =
    activeTab === "archives" ? archivesPageIndex : pageIndexByTab[activeTab];
  const canArchiveActiveTab =
    isArchivableAdminReportModule(activeTab) && Boolean(activePayload);

  const printableSpec = useMemo(
    () => (activePayload ? buildPrintableReportSpec(activePayload) : null),
    [activePayload],
  );

  const hasUnappliedFilterChanges = useMemo(() => {
    if (!activePayload || activeTab === "archives") return false;
    const currentReq = currentRequestForTab(activeTab);
    return (
      JSON.stringify(currentReq.filters) !==
      JSON.stringify(activePayload.filters)
    );
  }, [activePayload, activeTab, currentRequestForTab]);

  const exportingLabel =
    exportingFormat === "excel"
      ? "Exporting Excel..."
      : exportingFormat === "pdf"
        ? "Exporting PDF..."
        : null;

  const handleExportExcel = async () => {
    if (!activePayload) return;
    setActionError(null);
    setExportingFormat("excel");
    try {
      await downloadSubModuleReportExcel(activePayload);
    } catch {
      setActionError("The Excel report could not be generated. Please try again.");
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportCsv = () => {
    if (!activePayload) return;
    setActionError(null);
    try {
      downloadSubModuleReportCsv(activePayload);
    } catch {
      setActionError("The CSV report could not be generated. Please try again.");
    }
  };

  const handleExportPdf = async () => {
    if (!printableSpec) return;
    setActionError(null);
    setExportingFormat("pdf");
    try {
      await downloadSubModuleReportPdf(printableSpec);
    } catch {
      setActionError("The PDF report could not be generated. Please try again.");
    } finally {
      setExportingFormat(null);
    }
  };

  const handlePrintValues = () => {
    if (!printableSpec) return;
    setActionError(null);
    try {
      printSubModuleReport(printableSpec);
    } catch {
      setActionError("Print preview could not be opened. Please try again.");
    }
  };

  const handleSubmitArchive = async (values: {
    title: string;
    notes: string;
    retention: AdminReportArchiveRetentionInput;
  }) => {
    if (!activePayload || !isArchivableAdminReportModule(activePayload.module)) {
      return;
    }
    setArchiveSubmitError(null);
    setArchiveSubmitting(true);
    try {
      const input = {
        module: activePayload.module,
        filters: activePayload.filters,
        title: values.title,
        notes: values.notes,
        retention: values.retention,
      } as CreateAdminReportArchiveInput;
      const created = await createAdminReportArchiveAction(input);
      setArchiveDialogOpen(false);
      feastaToast.success(
        `Archived "${created.title}" until ${created.retainUntilLabel}. View it in the Archives tab.`,
      );
      if (archivesPayload) {
        fetchArchives(archivesFilters);
      }
    } catch (err: unknown) {
      setArchiveSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message
          : "This revenue report could not be archived. Please try again.",
      );
    } finally {
      setArchiveSubmitting(false);
    }
  };

  const runArchiveExport = async (
    detail: AdminReportArchiveDetail,
    format: "excel" | "csv" | "pdf" | "print",
  ) => {
    const metadata = archiveExportMetadataFromItem(detail.archive);
    setActionError(null);
    if (format === "excel") {
      setExportingFormat("excel");
      try {
        await downloadSubModuleReportExcel(detail.payload, metadata);
      } catch {
        setActionError(
          "The archived Excel report could not be generated. Please try again.",
        );
      } finally {
        setExportingFormat(null);
      }
      return;
    }
    if (format === "csv") {
      try {
        downloadSubModuleReportCsv(detail.payload, metadata);
      } catch {
        setActionError(
          "The archived CSV report could not be generated. Please try again.",
        );
      }
      return;
    }
    const spec = buildPrintableReportSpec(detail.payload, metadata);
    if (format === "pdf") {
      setExportingFormat("pdf");
      try {
        await downloadSubModuleReportPdf(spec);
      } catch {
        setActionError(
          "The archived PDF report could not be generated. Please try again.",
        );
      } finally {
        setExportingFormat(null);
      }
      return;
    }
    try {
      printSubModuleReport(spec);
    } catch {
      setActionError("Print preview could not be opened. Please try again.");
    }
  };

  const handleExportArchiveRow = async (
    archive: AdminReportArchiveListItem,
    format: "excel" | "csv" | "pdf" | "print",
  ) => {
    setActionError(null);
    setBusyArchiveId(archive.archiveId);
    try {
      const detail = await loadAdminReportArchiveDetailAction(archive.archiveId);
      await runArchiveExport(detail, format);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error && err.message.trim()
          ? err.message
          : "The archived report could not be loaded for export. Please try again.",
      );
    } finally {
      setBusyArchiveId(null);
    }
  };

  const handleConfirmDeleteArchive = async () => {
    if (!pendingDeleteArchive || deleteArchiveSubmitting) return;
    setDeleteArchiveSubmitting(true);
    try {
      const target = pendingDeleteArchive;
      await deleteAdminReportArchiveAction(target.archiveId);
      setPendingDeleteArchive(null);
      if (selectedArchiveForDrawer?.archiveId === target.archiveId) {
        setArchiveDrawerOpen(false);
        setSelectedArchiveForDrawer(null);
        setArchiveDetail(null);
      }
      feastaToast.success(`Deleted archived report "${target.title}".`);
      fetchArchives(archivesFilters);
    } catch (err: unknown) {
      feastaToast.error(
        err instanceof Error && err.message.trim()
          ? err.message
          : "This archived report could not be deleted.",
      );
    } finally {
      setDeleteArchiveSubmitting(false);
    }
  };

  const setActivePageIndex = (nextIndex: number) => {
    if (activeTab === "archives") {
      setArchivesPageIndex(nextIndex);
      return;
    }
    setPageIndexByTab((current) => ({...current, [activeTab]: nextIndex}));
  };

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Administration"
        title="Reports"
        description="Generate, export to Excel, CSV, or PDF, print, and archive FEASTA administrative reports."
      />

      <section
        className="min-w-0 overflow-hidden rounded-card border border-border bg-card shadow-card"
        aria-label="Reports workspace"
      >
        <div
          className="flex min-w-0 items-end gap-5 overflow-x-auto border-b border-border px-4 sm:px-5"
          role="tablist"
          aria-label="Report sub-modules"
        >
          {REPORT_TABS.map((tab, index) => {
            const selected = activeTab === tab.id;
            const TabIcon = tab.Icon;

            return (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[tab.id] = node;
                }}
                type="button"
                role="tab"
                id={`admin-reports-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`admin-reports-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  "relative inline-flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap px-1 py-3 text-sm font-bold transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                  selected
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <TabIcon aria-hidden="true" className="size-4 shrink-0" />
                <span>{tab.label}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute bottom-0 left-1/2 h-0.5 w-10 -translate-x-1/2 rounded-t-full transition-colors duration-fast",
                    selected ? "bg-primary" : "bg-transparent",
                  )}
                />
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`admin-reports-panel-${activeTab}`}
          aria-labelledby={`admin-reports-tab-${activeTab}`}
          className="grid min-w-0 gap-5 p-4 sm:p-5"
        >
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-lg font-black tracking-tight text-foreground">
                {activeMeta.label}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {activeMeta.description}
              </p>
              {activePayload ? (
                <p className="mt-1.5 text-xs font-semibold text-primary-strong">
                  Period: {activePayload.periodLabel}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              {activeTab !== "users" ? (
                <SensitiveAmountsToggleButton
                  visible={amountsVisible}
                  onToggle={() => setAmountsVisible((current) => !current)}
                />
              ) : null}
              {activeTab !== "archives" ? (
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    disabled={isPending}
                    onClick={() => fetchModule(currentRequestForTab(activeTab))}
                  >
                    <RotateCcw aria-hidden="true" className="size-4" />
                    Refresh
                  </Button>
                  <AdminReportExportMenu
                    disabled={!printableSpec || isPending || hasUnappliedFilterChanges}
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
                    disabled={!printableSpec || isPending || hasUnappliedFilterChanges}
                    onClick={handlePrintValues}
                  >
                    <Printer aria-hidden="true" className="size-4" />
                    Print
                  </Button>
                  {isArchivableAdminReportModule(activeTab) ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="compact"
                      disabled={!canArchiveActiveTab || isPending || hasUnappliedFilterChanges}
                      onClick={() => {
                        setArchiveSubmitError(null);
                        setArchiveDialogOpen(true);
                      }}
                    >
                      <Archive aria-hidden="true" className="size-4" />
                      Archive report
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          </div>

          {hasUnappliedFilterChanges && activeTab !== "archives" ? (
            <p
              role="status"
              className="rounded-xl border border-warning/30 bg-warning-subtle/50 px-4 py-2.5 text-xs font-medium text-foreground"
            >
              Filter changes have not been applied yet. Click &ldquo;Apply filters&rdquo; to update the table before exporting or printing.
            </p>
          ) : null}

          {activeTab === "archives" ? (
            <>
              {actionError ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-semibold text-destructive"
                >
                  {actionError}
                </div>
              ) : null}
              <AdminReportArchivesPanel
                payload={archivesPayload}
                filters={archivesFilters}
                loading={archivesLoading}
                error={archivesError}
                pageIndex={archivesPageIndex}
                amountsVisible={amountsVisible}
                busyArchiveId={busyArchiveId}
                onFiltersChange={setArchivesFilters}
                onApplyFilters={() => fetchArchives(archivesFilters)}
                onResetFilters={() => {
                  setArchivesFilters(DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS);
                  fetchArchives(DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS);
                }}
                onPageChange={setArchivesPageIndex}
                onViewArchive={openArchiveDetails}
                onExportArchive={(archive, format) => {
                  void handleExportArchiveRow(archive, format);
                }}
                onRequestDeleteArchive={setPendingDeleteArchive}
              />
            </>
          ) : (
            <>
              <section
                aria-label={`${activeMeta.label} filters`}
                className="grid gap-4 rounded-xl border border-border/80 bg-secondary/35 p-4"
              >
            {activeTab === "service_fees" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <DatePresetSelect
                  value={serviceFeesFilters.datePreset}
                  disabled={isPending}
                  onChange={(datePreset) =>
                    setServiceFeesFilters((current) => ({
                      ...current,
                      datePreset,
                      ...(datePreset !== "custom"
                        ? {startDate: null, endDate: null}
                        : {}),
                    }))
                  }
                />
                <FilterField label="Payment status">
                  <Select
                    aria-label="Payment status"
                    value={serviceFeesFilters.status}
                    disabled={isPending}
                    onChange={(event) =>
                      setServiceFeesFilters((current) => ({
                        ...current,
                        status: event.target
                          .value as ServiceFeesReportFilters["status"],
                      }))
                    }
                  >
                    <option value="all">All statuses</option>
                    {serviceFeesFilters.status !== "all" &&
                    !(payloads.service_fees?.availableStatuses ?? []).includes(
                      serviceFeesFilters.status,
                    ) ? (
                      <option value={serviceFeesFilters.status} disabled>
                        {FEE_STATUS_OPTION_LABELS[serviceFeesFilters.status]} (no records)
                      </option>
                    ) : null}
                    {(payloads.service_fees?.availableStatuses ?? []).map(
                      (status) => (
                        <option key={status} value={status}>
                          {FEE_STATUS_OPTION_LABELS[status]}
                        </option>
                      ),
                    )}
                  </Select>
                </FilterField>
                <FilterActions
                  loading={isPending}
                  onApply={applyActiveFilters}
                  onReset={resetActiveFilters}
                />
              </div>
            ) : null}

            {activeTab === "service_fees" &&
            serviceFeesFilters.datePreset === "all_time" ? (
              <p className="text-xs font-medium text-muted-foreground">
                {ADMIN_REPORT_RECORD_LIMIT_HINT}
              </p>
            ) : null}

            {activeTab === "total_revenue" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <DatePresetSelect
                  value={totalRevenueFilters.datePreset}
                  disabled={isPending}
                  onChange={(datePreset) =>
                    setTotalRevenueFilters((current) => ({
                      ...current,
                      datePreset,
                      ...(datePreset !== "custom"
                        ? {startDate: null, endDate: null}
                        : {}),
                    }))
                  }
                />
                <FilterField label="Revenue source">
                  <Select
                    aria-label="Revenue source"
                    value={totalRevenueFilters.source}
                    disabled={isPending}
                    onChange={(event) =>
                      setTotalRevenueFilters((current) => ({
                        ...current,
                        source: event.target.value as TotalRevenueSourceFilter,
                      }))
                    }
                  >
                    <option value="all">All revenue sources</option>
                    <option value="service_fees">
                      {TOTAL_REVENUE_SOURCE_OPTION_LABELS.service_fees}
                    </option>
                    <option value="subscriptions">
                      {TOTAL_REVENUE_SOURCE_OPTION_LABELS.subscriptions}
                    </option>
                  </Select>
                </FilterField>
                <FilterActions
                  loading={isPending}
                  onApply={applyActiveFilters}
                  onReset={resetActiveFilters}
                />
              </div>
            ) : null}

            {activeTab === "total_revenue" &&
            totalRevenueFilters.datePreset === "all_time" ? (
              <p className="text-xs font-medium text-muted-foreground">
                {ADMIN_REPORT_RECORD_LIMIT_HINT}
              </p>
            ) : null}

            {activeTab === "subscriptions" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <DatePresetSelect
                  value={subscriptionsFilters.datePreset}
                  disabled={isPending}
                  onChange={(datePreset) =>
                    setSubscriptionsFilters((current) => ({
                      ...current,
                      datePreset,
                      ...(datePreset !== "custom"
                        ? {startDate: null, endDate: null}
                        : {}),
                    }))
                  }
                />
                <FilterField label="Payment status">
                  <Select
                    aria-label="Subscription payment status"
                    value={subscriptionsFilters.status}
                    disabled={isPending}
                    onChange={(event) =>
                      setSubscriptionsFilters((current) => ({
                        ...current,
                        status: event.target
                          .value as ProviderSubscriptionsReportFilters["status"],
                      }))
                    }
                  >
                    <option value="all">All statuses</option>
                    {subscriptionsFilters.status !== "all" &&
                    !(payloads.subscriptions?.availableStatuses ?? []).includes(
                      subscriptionsFilters.status,
                    ) ? (
                      <option value={subscriptionsFilters.status} disabled>
                        {
                          SUBSCRIPTION_STATUS_OPTION_LABELS[
                            subscriptionsFilters.status
                          ]
                        }{" "}
                        (no records)
                      </option>
                    ) : null}
                    {(payloads.subscriptions?.availableStatuses ?? []).map(
                      (status) => (
                        <option key={status} value={status}>
                          {SUBSCRIPTION_STATUS_OPTION_LABELS[status]}
                        </option>
                      ),
                    )}
                  </Select>
                </FilterField>
                <FilterActions
                  loading={isPending}
                  onApply={applyActiveFilters}
                  onReset={resetActiveFilters}
                />
              </div>
            ) : null}

            {activeTab === "subscriptions" &&
            subscriptionsFilters.datePreset === "all_time" ? (
              <p className="text-xs font-medium text-muted-foreground">
                {ADMIN_REPORT_RECORD_LIMIT_HINT}
              </p>
            ) : null}

            {activeTab === "bookings" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <DatePresetSelect
                  value={bookingsFilters.datePreset}
                  disabled={isPending}
                  onChange={(datePreset) =>
                    setBookingsFilters((current) => ({
                      ...current,
                      datePreset,
                      ...(datePreset !== "custom"
                        ? {startDate: null, endDate: null}
                        : {}),
                    }))
                  }
                />
                <FilterField label="Booking status">
                  <Select
                    aria-label="Booking status"
                    value={bookingsFilters.status}
                    disabled={isPending}
                    onChange={(event) =>
                      setBookingsFilters((current) => ({
                        ...current,
                        status: event.target.value as "all" | MainEventStatus,
                      }))
                    }
                  >
                    <option value="all">All statuses</option>
                    {bookingsFilters.status !== "all" &&
                    !(payloads.bookings?.availableStatuses ?? []).includes(
                      bookingsFilters.status,
                    ) ? (
                      <option value={bookingsFilters.status} disabled>
                        {adminBookingStatusLabel(bookingsFilters.status)} (no records)
                      </option>
                    ) : null}
                    {(payloads.bookings?.availableStatuses ?? []).map(
                      (status) => (
                        <option key={status} value={status}>
                          {adminBookingStatusLabel(status)}
                        </option>
                      ),
                    )}
                  </Select>
                </FilterField>
                <FilterActions
                  loading={isPending}
                  onApply={applyActiveFilters}
                  onReset={resetActiveFilters}
                />
              </div>
            ) : null}

            {activeTab === "bookings" &&
            bookingsFilters.datePreset === "all_time" ? (
              <p className="text-xs font-medium text-muted-foreground">
                {ADMIN_REPORT_RECORD_LIMIT_HINT}
              </p>
            ) : null}

            {activeTab === "providers" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <DatePresetSelect
                  value={providersFilters.datePreset}
                  disabled={isPending}
                  onChange={(datePreset) =>
                    setProvidersFilters((current) => ({
                      ...current,
                      datePreset,
                      ...(datePreset !== "custom"
                        ? {startDate: null, endDate: null}
                        : {}),
                    }))
                  }
                />
                <FilterField label="Service category">
                  <Select
                    aria-label="Service category"
                    value={providersFilters.serviceCategory}
                    disabled={isPending}
                    onChange={(event) =>
                      setProvidersFilters((current) => ({
                        ...current,
                        serviceCategory: event.target.value,
                      }))
                    }
                  >
                    <option value="">All service categories</option>
                    {providersFilters.serviceCategory &&
                    !(payloads.providers?.availableServiceCategories ?? []).some(
                      ([code]) => code === providersFilters.serviceCategory,
                    ) ? (
                      <option value={providersFilters.serviceCategory} disabled>
                        Selected category (no records)
                      </option>
                    ) : null}
                    {(payloads.providers?.availableServiceCategories ?? []).map(
                      ([code, label]) => (
                        <option key={code} value={code}>
                          {label}
                        </option>
                      ),
                    )}
                  </Select>
                </FilterField>
                <FilterField label="Rank / Sort by">
                  <Select
                    aria-label="Rank providers by"
                    value={providersFilters.sortBy}
                    disabled={isPending}
                    onChange={(event) =>
                      setProvidersFilters((current) => ({
                        ...current,
                        sortBy: event.target.value as ProviderPerformanceSort,
                      }))
                    }
                  >
                    <option value="most_bookings">Most bookings</option>
                    <option value="highest_rating">Highest rating</option>
                    <option value="most_completed">Most completed</option>
                    <option value="highest_value">Highest gross value</option>
                  </Select>
                </FilterField>
                <FilterActions
                  loading={isPending}
                  onApply={applyActiveFilters}
                  onReset={resetActiveFilters}
                />
              </div>
            ) : null}

            {activeTab === "providers" &&
            providersFilters.datePreset === "all_time" ? (
              <p className="text-xs font-medium text-muted-foreground">
                {ADMIN_REPORT_RECORD_LIMIT_HINT}
              </p>
            ) : null}

            {activeTab === "users" ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <FilterField label="Role">
                  <Select
                    aria-label="User role"
                    value={usersFilters.role}
                    disabled={isPending}
                    onChange={(event) =>
                      setUsersFilters((current) => ({
                        ...current,
                        role: event.target.value as UsersDirectoryRoleFilter,
                      }))
                    }
                  >
                    <option value="all">All roles</option>
                    {usersFilters.role !== "all" &&
                    !(payloads.users?.availableRoles ?? []).includes(
                      usersFilters.role,
                    ) ? (
                      <option value={usersFilters.role} disabled>
                        {USER_ROLE_OPTION_LABELS[usersFilters.role]} (no records)
                      </option>
                    ) : null}
                    {(payloads.users?.availableRoles ?? []).map((role) => (
                      <option key={role} value={role}>
                        {USER_ROLE_OPTION_LABELS[role]}
                      </option>
                    ))}
                  </Select>
                </FilterField>
                <FilterField label="Account status">
                  <Select
                    aria-label="Account status"
                    value={usersFilters.status}
                    disabled={isPending}
                    onChange={(event) =>
                      setUsersFilters((current) => ({
                        ...current,
                        status: event.target.value as
                          | "all"
                          | UserDirectoryStatus,
                      }))
                    }
                  >
                    <option value="all">All statuses</option>
                    {usersFilters.status !== "all" &&
                    !(payloads.users?.availableStatuses ?? []).includes(
                      usersFilters.status,
                    ) ? (
                      <option value={usersFilters.status} disabled>
                        {usersFilters.status} (no records)
                      </option>
                    ) : null}
                    {(payloads.users?.availableStatuses ?? []).map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </Select>
                </FilterField>
                <FilterField label="Municipality">
                  <Select
                    aria-label="Municipality"
                    value={usersFilters.municipality}
                    disabled={isPending}
                    onChange={(event) =>
                      setUsersFilters((current) => ({
                        ...current,
                        municipality: event.target.value,
                      }))
                    }
                  >
                    <option value="">All municipalities</option>
                    {(payloads.users?.municipalities ?? []).map(
                      ([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ),
                    )}
                  </Select>
                </FilterField>
                <FilterActions
                  loading={isPending}
                  onApply={applyActiveFilters}
                  onReset={resetActiveFilters}
                />
              </div>
            ) : null}

            {activeTab === "users" ? (
              <p className="text-xs font-medium text-muted-foreground">
                {ADMIN_REPORT_DIRECTORY_LIMIT_HINT}
              </p>
            ) : null}

            {activeTab !== "users" &&
            getDateFilters(
              activeTab,
              totalRevenueFilters,
              serviceFeesFilters,
              subscriptionsFilters,
              bookingsFilters,
              providersFilters,
            ).datePreset === "custom" ? (
              <CustomDateRangeRow
                filters={getDateFilters(
                  activeTab,
                  totalRevenueFilters,
                  serviceFeesFilters,
                  subscriptionsFilters,
                  bookingsFilters,
                  providersFilters,
                )}
                disabled={isPending}
                onChange={(patch) => {
                  if (activeTab === "total_revenue") {
                    setTotalRevenueFilters((current) => ({
                      ...current,
                      ...patch,
                    }));
                  } else if (activeTab === "service_fees") {
                    setServiceFeesFilters((current) => ({...current, ...patch}));
                  } else if (activeTab === "subscriptions") {
                    setSubscriptionsFilters((current) => ({
                      ...current,
                      ...patch,
                    }));
                  } else if (activeTab === "bookings") {
                    setBookingsFilters((current) => ({...current, ...patch}));
                  } else if (activeTab === "providers") {
                    setProvidersFilters((current) => ({...current, ...patch}));
                  }
                }}
              />
            ) : null}
          </section>

          {actionError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-semibold text-destructive"
            >
              {actionError}
            </div>
          ) : null}

          {activeError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
            >
              <span className="font-semibold">{activeError}</span>
              <Button
                type="button"
                size="compact"
                variant="secondary"
                onClick={applyActiveFilters}
              >
                Try again
              </Button>
            </div>
          ) : null}

          {!activePayload ? (
            <TableLoadingSkeleton caption={`Loading ${activeMeta.label}`} />
          ) : (
            <>
              {printableSpec ? (
                <dl
                  aria-label={`${activeMeta.label} summary`}
                  className={cn(
                    "grid gap-3 sm:grid-cols-2",
                    printableSpec.summary.length === 3
                      ? "lg:grid-cols-3"
                      : printableSpec.summary.length === 5
                        ? "lg:grid-cols-5"
                        : printableSpec.summary.length === 6
                          ? "lg:grid-cols-3"
                          : "lg:grid-cols-4",
                  )}
                >
                  {printableSpec.summary.map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-border bg-secondary/25 px-4 py-3"
                    >
                      <dt className="text-xs font-semibold text-muted-foreground">
                        {item.label}
                      </dt>
                      <dd className="mt-1 truncate text-lg font-black tabular-nums text-primary-strong">
                        {displayReportAmount(item.value, amountsVisible)}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}

              <SubModuleTableView
                payload={activePayload}
                pageIndex={activePageIndex}
                onPageChange={setActivePageIndex}
                updating={isPending}
                amountsVisible={amountsVisible}
                onViewServiceFeeDetails={openPaymentDetails}
                onViewBookingDetails={openBookingDetails}
                onViewRecordDetails={openReportRecordDetails}
              />
            </>
          )}
            </>
          )}
        </div>
      </section>

      {activePayload && isArchivableAdminReportModule(activePayload.module) ? (
        <ArchiveRevenueReportDialog
          open={archiveDialogOpen}
          payload={activePayload as ArchivableAdminReportPayload}
          filterSummary={printableSpec?.filterSummary ?? ""}
          defaultRetentionYears={defaultRetentionYears}
          amountsVisible={amountsVisible}
          hasUnappliedFilterChanges={hasUnappliedFilterChanges}
          submitting={archiveSubmitting}
          error={archiveSubmitError}
          onOpenChange={setArchiveDialogOpen}
          onSubmit={(values) => {
            void handleSubmitArchive(values);
          }}
        />
      ) : null}

      <AdminReportArchiveDetailsDrawer
        archive={selectedArchiveForDrawer}
        detail={archiveDetail}
        open={archiveDrawerOpen}
        loading={archiveDetailLoading}
        error={archiveDetailError}
        exportingLabel={exportingLabel}
        amountsVisible={amountsVisible}
        onToggleAmountsVisible={() =>
          setAmountsVisible((current) => !current)
        }
        onOpenChange={handleArchiveDrawerOpenChange}
        onRetry={() => {
          if (selectedArchiveForDrawer) {
            openArchiveDetails(selectedArchiveForDrawer);
          }
        }}
        onExportExcel={(detail) => {
          void runArchiveExport(detail, "excel");
        }}
        onExportCsv={(detail) => {
          void runArchiveExport(detail, "csv");
        }}
        onExportPdf={(detail) => {
          void runArchiveExport(detail, "pdf");
        }}
        onPrint={(detail) => {
          void runArchiveExport(detail, "print");
        }}
        onRequestDelete={(archive) => setPendingDeleteArchive(archive)}
      />

      {pendingDeleteArchive ? (
        <ConfirmationDialog
          open
          title={`Delete "${pendingDeleteArchive.title}"?`}
          description={`Retention ended on ${pendingDeleteArchive.retainUntilLabel}. This permanently deletes the archived snapshot. Live payment and ledger records in FEASTA are not affected. Export a copy first if you still need it.`}
          confirmLabel="Delete archive"
          destructive
          loading={deleteArchiveSubmitting}
          onConfirm={() => {
            void handleConfirmDeleteArchive();
          }}
          onOpenChange={(open) => {
            if (!open && !deleteArchiveSubmitting) {
              setPendingDeleteArchive(null);
            }
          }}
        />
      ) : null}

      <PaymentDetailsDrawer
        payment={null}
        details={paymentDetails}
        open={paymentDrawerOpen}
        loading={paymentDetailsLoading}
        error={paymentDetailsError}
        backLabel="Back to Reports"
        amountsVisible={amountsVisible}
        onToggleAmountsVisible={() =>
          setAmountsVisible((current) => !current)
        }
        onOpenChange={handlePaymentDrawerOpenChange}
        onRetry={() => {
          if (selectedFeeRow) {
            openPaymentDetails(selectedFeeRow);
          }
        }}
      />

      <BookingDetailsDrawer
        booking={bookingDetails}
        open={bookingDrawerOpen}
        loading={bookingDetailsLoading}
        error={bookingDetailsError}
        amountsVisible={amountsVisible}
        onToggleAmountsVisible={() =>
          setAmountsVisible((current) => !current)
        }
        fallbackTitle={
          selectedBookingRow &&
          selectedBookingRow.bookingCode &&
          selectedBookingRow.bookingCode !== selectedBookingRow.id
            ? `Booking ${selectedBookingRow.bookingCode}`
            : "Booking details"
        }
        openBookingHref={resolveOpenBookingHref(
          bookingDetails,
          selectedBookingRow,
        )}
        onOpenChange={handleBookingDrawerOpenChange}
        onRetry={() => {
          if (selectedBookingRow) {
            openBookingDetails(selectedBookingRow);
          }
        }}
      />

      <ReportRecordDetailsDrawer
        record={selectedReportRecord}
        open={reportRecordDrawerOpen}
        amountsVisible={amountsVisible}
        onToggleAmountsVisible={() =>
          setAmountsVisible((current) => !current)
        }
        onOpenChange={setReportRecordDrawerOpen}
      />
    </div>
  );
}

function SubModuleTableView({
  payload,
  pageIndex,
  onPageChange,
  updating,
  amountsVisible,
  onViewServiceFeeDetails,
  onViewBookingDetails,
  onViewRecordDetails,
}: {
  payload: AdminReportModulePayload;
  pageIndex: number;
  onPageChange: (nextIndex: number) => void;
  updating: boolean;
  amountsVisible: boolean;
  onViewServiceFeeDetails: (row: ServiceFeeReportRow) => void;
  onViewBookingDetails: (row: BookingReportRow) => void;
  onViewRecordDetails: (record: SelectedReportRecordDetail) => void;
}) {
  const mask = (value: string) => displayReportAmount(value, amountsVisible);

  switch (payload.module) {
    case "total_revenue":
      return (
        <PaginatedReportTable
          rows={payload.rows}
          pageIndex={pageIndex}
          onPageChange={onPageChange}
          updating={updating}
          caption="FEASTA total revenue report records"
          emptyTitle="No revenue records found"
          emptyDescription="No booking service fees or paid provider subscriptions match the selected period and source."
          columns={buildTotalRevenueColumns(amountsVisible)}
          onViewDetails={(row) => {
            if (row.source === "service_fees" && row.serviceFeeRow) {
              onViewServiceFeeDetails(row.serviceFeeRow);
            } else if (row.source === "subscriptions" && row.subscriptionRow) {
              onViewRecordDetails({
                module: "subscriptions",
                row: row.subscriptionRow,
                periodLabel: payload.periodLabel,
                totalCollectedFormatted:
                  payload.summary.subscriptionRevenueFormatted,
              });
            }
          }}
          getRowLabel={(row) => shortenAdminReportReference(row.reference)}
          renderMobileRow={(row) => (
            <MobileReportCard
              title={shortenAdminReportReference(row.reference)}
              subtitle={`${row.dateLabel} · ${row.detailLabel}`}
              badge={row.sourceLabel}
              highlight={mask(row.netRevenueFormatted)}
              highlightLabel="Net FEASTA revenue"
              fields={[
                ["Provider / Party", row.partyLabel],
                ["Gross", mask(row.grossFormatted)],
                ["Refunded", mask(row.refundedFormatted)],
                ["Status", row.statusLabel],
              ]}
              onViewDetails={() => {
                if (row.source === "service_fees" && row.serviceFeeRow) {
                  onViewServiceFeeDetails(row.serviceFeeRow);
                } else if (
                  row.source === "subscriptions" &&
                  row.subscriptionRow
                ) {
                  onViewRecordDetails({
                    module: "subscriptions",
                    row: row.subscriptionRow,
                    periodLabel: payload.periodLabel,
                    totalCollectedFormatted:
                      payload.summary.subscriptionRevenueFormatted,
                  });
                }
              }}
              viewDetailsLabel={shortenAdminReportReference(row.reference)}
            />
          )}
        />
      );

    case "service_fees":
      return (
        <PaginatedReportTable
          rows={payload.rows}
          pageIndex={pageIndex}
          onPageChange={onPageChange}
          updating={updating}
          caption="FEASTA service fees report records"
          emptyTitle="No service fee records found"
          emptyDescription="No paid or refunded fee records match the selected period and status."
          columns={buildServiceFeeColumns(amountsVisible)}
          onViewDetails={onViewServiceFeeDetails}
          getRowLabel={(row) =>
            paymentReferenceLabel({paymentId: row.id})
          }
          renderMobileRow={(row) => (
            <MobileReportCard
              title={paymentReferenceLabel({paymentId: row.id})}
              subtitle={`${row.bookingCode} · ${row.paymentTypeLabel}`}
              badge={row.statusLabel}
              highlight={mask(row.netFeeFormatted)}
              highlightLabel="Net FEASTA fee"
              fields={[
                ["Date", row.dateLabel],
                ["Customer", row.customerName],
                ["Provider", row.providerName],
                ["Customer paid", mask(row.customerPaidFormatted)],
                ["FEASTA fee", mask(row.feeEarnedFormatted)],
                ["Fee refunded", mask(row.feeRefundedFormatted)],
              ]}
              onViewDetails={() => onViewServiceFeeDetails(row)}
              viewDetailsLabel={paymentReferenceLabel({paymentId: row.id})}
            />
          )}
        />
      );

    case "subscriptions":
      return (
        <PaginatedReportTable
          rows={payload.rows}
          pageIndex={pageIndex}
          onPageChange={onPageChange}
          updating={updating}
          caption="Provider subscriptions report records"
          emptyTitle="No subscription payments found"
          emptyDescription="No provider subscription checkout records match the selected period and status."
          columns={buildSubscriptionColumns(amountsVisible)}
          onViewDetails={(row) =>
            onViewRecordDetails({
              module: "subscriptions",
              row,
              periodLabel: payload.periodLabel,
              totalCollectedFormatted: payload.summary.totalCollectedFormatted,
            })
          }
          getRowLabel={(row) => shortenAdminReportReference(row.reference)}
          renderMobileRow={(row) => (
            <MobileReportCard
              title={row.providerName}
              subtitle={`${row.dateLabel} · ${row.rateLabel}`}
              badge={row.statusLabel}
              highlight={mask(row.amountFormatted)}
              highlightLabel="Subscription amount"
              fields={[
                ["Reference", shortenAdminReportReference(row.reference)],
                ["Method", row.methodLabel],
                ["Billing period", row.periodLabel],
                ["Wallet sync", row.walletSyncLabel],
              ]}
              onViewDetails={() =>
                onViewRecordDetails({
                  module: "subscriptions",
                  row,
                  periodLabel: payload.periodLabel,
                  totalCollectedFormatted:
                    payload.summary.totalCollectedFormatted,
                })
              }
              viewDetailsLabel={shortenAdminReportReference(row.reference)}
            />
          )}
        />
      );

    case "bookings":
      return (
        <PaginatedReportTable
          rows={payload.rows}
          pageIndex={pageIndex}
          onPageChange={onPageChange}
          updating={updating}
          caption="Bookings and cancellations report records"
          emptyTitle="No bookings found"
          emptyDescription="No submitted bookings match the selected period and status."
          columns={buildBookingColumns(amountsVisible)}
          onViewDetails={onViewBookingDetails}
          getRowLabel={(row) =>
            row.bookingCode && row.bookingCode !== row.id
              ? row.bookingCode
              : row.customerName
          }
          renderMobileRow={(row) => (
            <MobileReportCard
              title={row.bookingCode}
              subtitle={`${row.eventDateLabel} · ${row.eventTypeLabel}`}
              badge={row.bookingStatusLabel}
              highlight={mask(row.paidFormatted)}
              highlightLabel="Paid"
              fields={[
                ["Customer", row.customerName],
                ["Provider(s)", row.providerNames],
                ["Payment", row.paymentStatusLabel],
                ["Refunded", mask(row.refundedFormatted)],
              ]}
              onViewDetails={() => onViewBookingDetails(row)}
              viewDetailsLabel={
                row.bookingCode && row.bookingCode !== row.id
                  ? row.bookingCode
                  : row.customerName
              }
            />
          )}
        />
      );

    case "providers":
      return (
        <PaginatedReportTable
          rows={payload.rows}
          pageIndex={pageIndex}
          onPageChange={onPageChange}
          updating={updating}
          caption="Provider performance and ratings report records"
          emptyTitle="No providers found"
          emptyDescription="No providers with booking or payment activity match the selected period and service category."
          columns={buildProviderColumns(amountsVisible)}
          onViewDetails={(row) =>
            onViewRecordDetails({
              module: "providers",
              row,
              periodLabel: payload.periodLabel,
            })
          }
          getRowLabel={(row) => row.providerName}
          renderMobileRow={(row) => (
            <MobileReportCard
              title={`#${row.rank} ${row.providerName}`}
              subtitle={row.serviceCategoryLabel}
              badge={row.ratingLabel}
              highlight={mask(row.grossValueFormatted)}
              highlightLabel="Gross value"
              fields={[
                ["Bookings", String(row.totalBookings)],
                ["Completed", String(row.completedEvents)],
                ["Cancelled", String(row.cancelledBookings)],
                ["Acceptance", row.acceptanceRateFormatted],
              ]}
              onViewDetails={() =>
                onViewRecordDetails({
                  module: "providers",
                  row,
                  periodLabel: payload.periodLabel,
                })
              }
              viewDetailsLabel={row.providerName}
            />
          )}
        />
      );

    case "users":
      return (
        <PaginatedReportTable
          rows={payload.rows}
          pageIndex={pageIndex}
          onPageChange={onPageChange}
          updating={updating}
          caption="Users directory report records"
          emptyTitle="No users found"
          emptyDescription="No registered accounts match the selected filters."
          columns={USER_COLUMNS}
          onViewDetails={(row) =>
            onViewRecordDetails({
              module: "users",
              row,
            })
          }
          getRowLabel={(row) => row.fullName}
          renderMobileRow={(row) => (
            <MobileReportCard
              title={row.fullName}
              subtitle={`${row.roleLabel} · Joined ${row.dateJoinedLabel}`}
              badge={row.status}
              highlight={String(row.bookingsCount)}
              highlightLabel="Bookings / requests"
              fields={[
                ["Email", row.email],
                ["Phone", row.phone],
                ["Municipality", row.municipality],
              ]}
              onViewDetails={() =>
                onViewRecordDetails({
                  module: "users",
                  row,
                })
              }
              viewDetailsLabel={row.fullName}
            />
          )}
        />
      );
  }
}

function PaginatedReportTable<T extends {id: string}>({
  rows,
  pageIndex,
  onPageChange,
  updating,
  caption,
  emptyTitle,
  emptyDescription,
  columns,
  onViewDetails,
  getRowLabel,
  renderMobileRow,
}: {
  rows: T[];
  pageIndex: number;
  onPageChange: (nextIndex: number) => void;
  updating: boolean;
  caption: string;
  emptyTitle: string;
  emptyDescription: string;
  columns: readonly DataTableColumn<T>[];
  onViewDetails: (row: T) => void;
  getRowLabel: (row: T) => string;
  renderMobileRow: (row: T) => React.ReactNode;
}) {
  const totalPages = computeTotalPages(rows.length, PAGE_SIZE) ?? 1;
  const safePageIndex = Math.min(pageIndex, Math.max(0, totalPages - 1));
  const start = safePageIndex * PAGE_SIZE;
  const pageRows = rows.slice(start, start + PAGE_SIZE);

  return (
    <div className="grid min-w-0 gap-4">
      <DataTable
        columns={columns}
        rows={pageRows}
        getRowId={(row) => row.id}
        caption={caption}
        className={[
          "[&_table]:min-w-[58rem]",
          "[&_th]:px-3",
          "[&_td]:px-3",
          "[&_th:last-child]:sticky",
          "[&_th:last-child]:right-0",
          "[&_th:last-child]:z-10",
          "[&_th:last-child]:bg-secondary",
          "[&_th:last-child]:min-w-[7.5rem]",
          "[&_td:last-child]:sticky",
          "[&_td:last-child]:right-0",
          "[&_td:last-child]:z-10",
          "[&_td:last-child]:bg-card",
          "[&_td:last-child]:whitespace-nowrap",
        ].join(" ")}
        updating={updating}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
        rowActionsLabel="Actions"
        rowActions={(row) => (
          <Button
            type="button"
            variant="secondary"
            size="compact"
            className="whitespace-nowrap"
            onClick={() => onViewDetails(row)}
            aria-label={`View ${getRowLabel(row)}`}
          >
            View
          </Button>
        )}
        renderMobileRow={renderMobileRow}
      />
      <CursorPagination
        previousCursor={safePageIndex > 0 ? String(safePageIndex - 1) : null}
        nextCursor={
          safePageIndex + 1 < totalPages ? String(safePageIndex + 1) : null
        }
        loading={updating}
        pageLabel={formatPageLabel(safePageIndex + 1, totalPages)}
        onPrevious={() => onPageChange(Math.max(0, safePageIndex - 1))}
        onNext={() =>
          onPageChange(Math.min(totalPages - 1, safePageIndex + 1))
        }
      />
    </div>
  );
}

function buildTotalRevenueColumns(
  amountsVisible: boolean,
): readonly DataTableColumn<TotalRevenueReportRow>[] {
  const mask = (value: string) => displayReportAmount(value, amountsVisible);
  return [
    {
      id: "date",
      header: "Date",
      cell: (row) => (
        <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
          {row.dateLabel}
        </span>
      ),
    },
    {
      id: "source",
      header: "Source",
      cell: (row) => (
        <Badge
          tone={row.source === "subscriptions" ? "success" : "neutral"}
          shape="rounded"
          size="compact"
        >
          {row.sourceLabel}
        </Badge>
      ),
    },
    {
      id: "reference",
      header: "Reference",
      cell: (row) => (
        <div className="min-w-0">
          <p className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
            {shortenAdminReportReference(row.reference)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.detailLabel}
          </p>
        </div>
      ),
    },
    {
      id: "party",
      header: "Provider / Party",
      cell: (row) => <span className="font-medium">{row.partyLabel}</span>,
    },
    {
      id: "gross",
      header: "Gross",
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums">
          {mask(row.grossFormatted)}
        </span>
      ),
    },
    {
      id: "refunded",
      header: "Refunded",
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums text-muted-foreground">
          {mask(row.refundedFormatted)}
        </span>
      ),
    },
    {
      id: "netRevenue",
      header: "Net revenue",
      cell: (row) => (
        <span className="whitespace-nowrap font-bold tabular-nums text-primary">
          {mask(row.netRevenueFormatted)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <Badge
          tone={row.statusLabel === "Paid" ? "success" : "warning"}
          shape="rounded"
          size="compact"
        >
          {row.statusLabel}
        </Badge>
      ),
    },
  ];
}

function buildServiceFeeColumns(
  amountsVisible: boolean,
): readonly DataTableColumn<ServiceFeeReportRow>[] {
  const mask = (value: string) => displayReportAmount(value, amountsVisible);
  return [
    {
      id: "date",
      header: "Date",
      cell: (row) => (
        <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
          {row.dateLabel}
        </span>
      ),
    },
    {
      id: "payment",
      header: "Payment",
      cell: (row) => (
        <div className="min-w-0">
          <p className="whitespace-nowrap text-sm font-semibold text-foreground">
            {paymentReferenceLabel({paymentId: row.id})}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.paymentTypeLabel}
          </p>
        </div>
      ),
    },
    {
      id: "booking",
      header: "Booking",
      cell: (row) => (
        <p className="whitespace-nowrap font-semibold text-foreground">
          {row.bookingCode}
        </p>
      ),
    },
    {
      id: "customer",
      header: "Customer",
      cell: (row) => <span className="font-medium">{row.customerName}</span>,
    },
    {
      id: "provider",
      header: "Provider",
      cell: (row) => <span className="font-medium">{row.providerName}</span>,
    },
    {
      id: "customerPaid",
      header: "Customer paid",
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums">
          {mask(row.customerPaidFormatted)}
        </span>
      ),
    },
    {
      id: "feeEarned",
      header: "FEASTA fee",
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums">
          {mask(row.feeEarnedFormatted)}
        </span>
      ),
    },
    {
      id: "feeRefunded",
      header: "Fee refunded",
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums text-muted-foreground">
          {mask(row.feeRefundedFormatted)}
        </span>
      ),
    },
    {
      id: "netFee",
      header: "Net fee",
      cell: (row) => (
        <span className="whitespace-nowrap font-bold tabular-nums text-primary">
          {mask(row.netFeeFormatted)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <Badge
          tone={row.statusLabel === "Paid" ? "success" : "warning"}
          shape="rounded"
          size="compact"
        >
          {row.statusLabel}
        </Badge>
      ),
    },
  ];
}

function buildSubscriptionColumns(
  amountsVisible: boolean,
): readonly DataTableColumn<ProviderSubscriptionReportRow>[] {
  const mask = (value: string) => displayReportAmount(value, amountsVisible);
  return [
    {
      id: "date",
      header: "Date",
      cell: (row) => (
        <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
          {row.dateLabel}
        </span>
      ),
    },
    {
      id: "reference",
      header: "Reference",
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-xs font-semibold text-foreground">
          {shortenAdminReportReference(row.reference)}
        </span>
      ),
    },
    {
      id: "provider",
      header: "Provider",
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-foreground">{row.providerName}</p>
          <p className="text-xs text-muted-foreground">{row.methodLabel}</p>
        </div>
      ),
    },
    {
      id: "rate",
      header: "Rate",
      cell: (row) => (
        <Badge tone="neutral" shape="rounded" size="compact">
          {row.rateLabel}
        </Badge>
      ),
    },
    {
      id: "period",
      header: "Billing period",
      cell: (row) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {row.periodLabel}
        </span>
      ),
    },
    {
      id: "amount",
      header: "Amount",
      cell: (row) => (
        <span className="whitespace-nowrap font-bold tabular-nums text-primary">
          {mask(row.amountFormatted)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <Badge
          tone={
            row.statusLabel === "Paid"
              ? "success"
              : row.statusLabel === "Failed"
                ? "destructive"
                : row.statusLabel === "Pending"
                  ? "warning"
                  : "neutral"
          }
          shape="rounded"
          size="compact"
        >
          {row.statusLabel}
        </Badge>
      ),
    },
  ];
}

function buildBookingColumns(
  amountsVisible: boolean,
): readonly DataTableColumn<BookingReportRow>[] {
  const mask = (value: string) => displayReportAmount(value, amountsVisible);
  return [
    {
      id: "booking",
      header: "Booking",
      cell: (row) => (
        <span className="whitespace-nowrap font-semibold text-foreground">
          {row.bookingCode}
        </span>
      ),
    },
    {
      id: "eventDate",
      header: "Event date",
      cell: (row) => (
        <div className="min-w-0">
          <p className="whitespace-nowrap text-sm tabular-nums">
            {row.eventDateLabel}
          </p>
          <p className="text-xs text-muted-foreground">{row.eventTypeLabel}</p>
        </div>
      ),
    },
    {
      id: "customer",
      header: "Customer",
      cell: (row) => <span className="font-medium">{row.customerName}</span>,
    },
    {
      id: "providers",
      header: "Provider(s)",
      cell: (row) => <span className="font-medium">{row.providerNames}</span>,
    },
    {
      id: "bookingStatus",
      header: "Booking status",
      cell: (row) => (
        <Badge
          tone={
            row.bookingStatusLabel === "Completed" ||
            row.bookingStatusLabel === "Confirmed"
              ? "success"
              : row.bookingStatusLabel === "Cancelled" ||
                  row.bookingStatusLabel === "Rejected"
                ? "destructive"
                : "neutral"
          }
          shape="rounded"
          size="compact"
        >
          {row.bookingStatusLabel}
        </Badge>
      ),
    },
    {
      id: "paymentStatus",
      header: "Payment",
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {row.paymentStatusLabel}
        </span>
      ),
    },
    {
      id: "paid",
      header: "Paid",
      cell: (row) => (
        <span className="whitespace-nowrap font-bold tabular-nums text-primary">
          {mask(row.paidFormatted)}
        </span>
      ),
    },
    {
      id: "refunded",
      header: "Refunded",
      cell: (row) => (
        <span className="whitespace-nowrap tabular-nums text-muted-foreground">
          {mask(row.refundedFormatted)}
        </span>
      ),
    },
  ];
}

function buildProviderColumns(
  amountsVisible: boolean,
): readonly DataTableColumn<ProviderPerformanceReportRow>[] {
  const mask = (value: string) => displayReportAmount(value, amountsVisible);
  return [
    {
      id: "rank",
      header: "#",
      cell: (row) => (
        <span className="font-bold tabular-nums text-muted-foreground">
          {row.rank}
        </span>
      ),
    },
    {
      id: "provider",
      header: "Provider",
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-foreground">{row.providerName}</p>
          <p className="text-xs text-muted-foreground">
            {row.serviceCategoryLabel}
          </p>
        </div>
      ),
    },
    {
      id: "totalBookings",
      header: "Bookings",
      cell: (row) => (
        <span className="font-bold tabular-nums text-foreground">
          {row.totalBookings}
        </span>
      ),
    },
    {
      id: "completedEvents",
      header: "Completed",
      cell: (row) => (
        <span className="tabular-nums">{row.completedEvents}</span>
      ),
    },
    {
      id: "cancelledBookings",
      header: "Cancelled",
      cell: (row) => (
        <span className="tabular-nums text-muted-foreground">
          {row.cancelledBookings}
        </span>
      ),
    },
    {
      id: "acceptanceRate",
      header: "Acceptance",
      cell: (row) => (
        <span className="tabular-nums">{row.acceptanceRateFormatted}</span>
      ),
    },
    {
      id: "rating",
      header: "Rating",
      cell: (row) =>
        row.reviewCount > 0 ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm tabular-nums">
            <Star
              aria-hidden="true"
              className={cn("size-3.5", filledRatingStarClassName)}
            />
            <strong>{row.ratingAverage.toFixed(1)}</strong>
            <span className="text-xs text-muted-foreground">
              ({row.reviewCount})
            </span>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">No reviews</span>
        ),
    },
    {
      id: "grossValue",
      header: "Gross value",
      cell: (row) => (
        <span className="whitespace-nowrap font-bold tabular-nums text-primary">
          {mask(row.grossValueFormatted)}
        </span>
      ),
    },
  ];
}

const USER_COLUMNS: readonly DataTableColumn<UsersDirectoryReportRow>[] = [
  {
    id: "fullName",
    header: "Full name",
    cell: (row) => (
      <span className="font-semibold text-foreground">{row.fullName}</span>
    ),
  },
  {
    id: "role",
    header: "Role",
    cell: (row) => (
      <Badge tone="neutral" shape="rounded" size="compact">
        {row.roleLabel}
      </Badge>
    ),
  },
  {
    id: "contact",
    header: "Email / Phone",
    cell: (row) => (
      <div className="min-w-0">
        <p className="break-all text-sm">{row.email}</p>
        <p className="text-xs text-muted-foreground">{row.phone}</p>
      </div>
    ),
  },
  {
    id: "municipality",
    header: "Municipality",
    cell: (row) => <span>{row.municipality}</span>,
  },
  {
    id: "bookings",
    header: "Bookings / requests",
    cell: (row) => (
      <span className="font-semibold tabular-nums">{row.bookingsCount}</span>
    ),
  },
  {
    id: "joined",
    header: "Date joined",
    cell: (row) => (
      <span className="whitespace-nowrap text-sm tabular-nums text-muted-foreground">
        {row.dateJoinedLabel}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (row) => (
      <Badge
        tone={
          row.status === "Active"
            ? "success"
            : row.status === "Blocked"
              ? "destructive"
              : "warning"
        }
        shape="rounded"
        size="compact"
      >
        {row.status}
      </Badge>
    ),
  },
];

function DatePresetSelect({
  value,
  disabled,
  onChange,
}: {
  value: AdminReportModuleDatePreset;
  disabled: boolean;
  onChange: (value: AdminReportModuleDatePreset) => void;
}) {
  return (
    <FilterField label="Date range">
      <Select
        aria-label="Date range"
        value={value}
        disabled={disabled}
        onChange={(event) =>
          onChange(event.target.value as AdminReportModuleDatePreset)
        }
      >
        {DATE_PRESET_OPTIONS.map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </Select>
    </FilterField>
  );
}

function CustomDateRangeRow({
  filters,
  disabled,
  onChange,
}: {
  filters: DateFilterFields;
  disabled: boolean;
  onChange: (patch: Partial<DateFilterFields>) => void;
}) {
  return (
    <div className="grid gap-3 border-t border-border/70 pt-3 sm:grid-cols-2">
      <FilterField label="Start date">
        <PhilippineDateInput
          plain
          aria-label="Start date"
          value={filters.startDate ?? ""}
          disabled={disabled}
          onChange={(event) =>
            onChange({startDate: event.target.value || null})
          }
          displayClassName="left-3 right-10 text-sm"
          className="min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        />
      </FilterField>
      <FilterField label="End date">
        <PhilippineDateInput
          plain
          aria-label="End date"
          value={filters.endDate ?? ""}
          disabled={disabled}
          onChange={(event) => onChange({endDate: event.target.value || null})}
          displayClassName="left-3 right-10 text-sm"
          className="min-h-11 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        />
      </FilterField>
    </div>
  );
}

function FilterField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-1.5 text-xs font-bold text-foreground">
      <span>{label}</span>
      {children}
    </label>
  );
}

function FilterActions({
  loading,
  onApply,
  onReset,
}: {
  loading: boolean;
  onApply: () => void;
  onReset: () => void;
}) {
  return (
    <div className="flex items-end gap-2">
      <Button
        type="button"
        size="compact"
        className="flex-1"
        disabled={loading}
        onClick={onApply}
      >
        Apply filters
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="compact"
        disabled={loading}
        onClick={onReset}
        aria-label="Reset filters"
      >
        <RotateCcw aria-hidden="true" className="size-4" />
        Reset
      </Button>
    </div>
  );
}

function MobileReportCard({
  title,
  subtitle,
  badge,
  highlight,
  highlightLabel,
  fields,
  onViewDetails,
  viewDetailsLabel,
}: {
  title: string;
  subtitle: string;
  badge: string;
  highlight: string;
  highlightLabel: string;
  fields: readonly (readonly [string, string])[];
  onViewDetails: () => void;
  viewDetailsLabel: string;
}) {
  return (
    <article className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-bold text-foreground">{title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <Badge tone="neutral" shape="rounded" size="compact">
          {badge}
        </Badge>
      </div>
      <div className="border-y border-border/70 py-2">
        <p className="text-xs text-muted-foreground">{highlightLabel}</p>
        <p className="text-lg font-black tabular-nums text-primary">
          {highlight}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {fields.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="font-semibold text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <Button
        type="button"
        variant="secondary"
        size="compact"
        className="mt-1 w-full"
        onClick={onViewDetails}
        aria-label={`View ${viewDetailsLabel}`}
      >
        View
      </Button>
    </article>
  );
}

function resolveOpenBookingHref(
  booking: AdminBooking | null,
  row: BookingReportRow | null,
): string | undefined {
  const fromBooking = booking ? adminBookingNumber(booking) : null;
  const fromRow =
    row && row.bookingCode && row.bookingCode !== row.id
      ? row.bookingCode
      : null;
  const code = fromBooking ?? fromRow;
  return code ? `/admin/bookings?search=${encodeURIComponent(code)}` : undefined;
}

function getDateFilters(
  tab: Exclude<AdminReportModuleId, "users">,
  totalRevenue: TotalRevenueReportFilters,
  serviceFees: ServiceFeesReportFilters,
  subscriptions: ProviderSubscriptionsReportFilters,
  bookings: BookingsReportFilters,
  providers: ProviderPerformanceReportFilters,
): DateFilterFields {
  switch (tab) {
    case "total_revenue":
      return totalRevenue;
    case "service_fees":
      return serviceFees;
    case "subscriptions":
      return subscriptions;
    case "bookings":
      return bookings;
    case "providers":
      return providers;
  }
}
