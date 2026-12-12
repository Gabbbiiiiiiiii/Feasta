import type {
  AdminReportArchiveExportMetadata,
  ProviderSubscriptionsReportFilters,
  ProviderSubscriptionsReportPayload,
  ServiceFeesReportFilters,
  ServiceFeesReportPayload,
  TotalRevenueReportFilters,
  TotalRevenueReportPayload,
} from "@/lib/admin/reports/admin-report-modules-types";

export const ARCHIVABLE_ADMIN_REPORT_MODULES = [
  "total_revenue",
  "service_fees",
  "subscriptions",
] as const;

export type ArchivableAdminReportModuleId =
  (typeof ARCHIVABLE_ADMIN_REPORT_MODULES)[number];

export type ArchivableAdminReportPayload =
  | TotalRevenueReportPayload
  | ServiceFeesReportPayload
  | ProviderSubscriptionsReportPayload;

export type ArchivableAdminReportRequest =
  | {module: "total_revenue"; filters: TotalRevenueReportFilters}
  | {module: "service_fees"; filters: ServiceFeesReportFilters}
  | {module: "subscriptions"; filters: ProviderSubscriptionsReportFilters};

export type AdminReportArchiveRetentionStatus =
  | "protected"
  | "eligible_for_deletion";

export type AdminReportArchiveRetentionInput =
  | {mode: "preset_years"; years: number}
  | {mode: "custom_date"; retainUntilDate: string};

export type CreateAdminReportArchiveInput = ArchivableAdminReportRequest & {
  title?: string;
  notes?: string;
  retention: AdminReportArchiveRetentionInput;
};

export type AdminReportArchiveListFilters = {
  module: "all" | ArchivableAdminReportModuleId;
  retentionStatus: "all" | AdminReportArchiveRetentionStatus;
};

export const DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS: AdminReportArchiveListFilters = {
  module: "all",
  retentionStatus: "all",
};

export type AdminReportArchiveListItem = {
  archiveId: string;
  module: ArchivableAdminReportModuleId;
  moduleLabel: string;
  title: string;
  notes: string;
  periodLabel: string;
  filterSummary: string;
  headlineMetricLabel: string;
  headlineMetricFormatted: string;
  headlineMetricInCentavos: number;
  rowCount: number;
  chunkCount: number;
  snapshotGeneratedAt: string;
  archivedAt: string;
  archivedAtLabel: string;
  archivedByUid: string;
  archivedByEmail: string;
  retentionMode: "preset_years" | "custom_date";
  retentionYears: number | null;
  retainUntil: string;
  retainUntilDateKey: string;
  retainUntilLabel: string;
  retentionStatus: AdminReportArchiveRetentionStatus;
  retentionStatusLabel: string;
  canDelete: boolean;
  daysUntilEligible: number;
};

export type AdminReportArchiveListPayload = {
  generatedAt: string;
  filters: AdminReportArchiveListFilters;
  defaultRetentionYears: number;
  summary: {
    totalCount: number;
    protectedCount: number;
    eligibleCount: number;
  };
  rows: AdminReportArchiveListItem[];
};

export type AdminReportArchiveDetail = {
  archive: AdminReportArchiveListItem;
  payload: ArchivableAdminReportPayload;
};

export type DeleteAdminReportArchiveResult = {
  deletedArchiveId: string;
};

export const ARCHIVABLE_REPORT_MODULE_LABELS: Record<
  ArchivableAdminReportModuleId,
  string
> = {
  total_revenue: "Total Revenue",
  service_fees: "FEASTA Service Fees",
  subscriptions: "Provider Subscriptions",
};

export function isArchivableAdminReportModule(
  value: unknown,
): value is ArchivableAdminReportModuleId {
  return (
    typeof value === "string" &&
    (ARCHIVABLE_ADMIN_REPORT_MODULES as readonly string[]).includes(value)
  );
}

export function archiveExportMetadataFromItem(
  archive: AdminReportArchiveListItem,
): AdminReportArchiveExportMetadata {
  return {
    archiveId: archive.archiveId,
    title: archive.title,
    archivedAt: archive.archivedAt,
    archivedByEmail: archive.archivedByEmail,
    retainUntilDateKey: archive.retainUntilDateKey,
    retainUntilLabel: archive.retainUntilLabel,
    retentionStatusLabel: archive.retentionStatusLabel,
    ...(archive.notes ? {notes: archive.notes} : {}),
  };
}
