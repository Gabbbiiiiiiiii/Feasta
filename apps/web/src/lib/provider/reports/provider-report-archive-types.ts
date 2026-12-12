import type {
  ProviderPaymentsReportFilters,
  ProviderPaymentsReportPayload,
} from "./provider-payments-report-types";

export const ARCHIVABLE_PROVIDER_REPORT_MODULES = ["payments"] as const;

export type ArchivableProviderReportModuleId =
  (typeof ARCHIVABLE_PROVIDER_REPORT_MODULES)[number];

export type ProviderReportArchiveRetentionStatus =
  | "protected"
  | "eligible_for_deletion";

export type ProviderReportArchiveRetentionInput =
  | {mode: "preset_years"; years: number}
  | {mode: "custom_date"; retainUntilDate: string};

export type CreateProviderReportArchiveInput = {
  module?: ArchivableProviderReportModuleId;
  filters: ProviderPaymentsReportFilters;
  title?: string;
  notes?: string;
  retention: ProviderReportArchiveRetentionInput;
};

export type ProviderReportArchiveListFilters = {
  retentionStatus: "all" | ProviderReportArchiveRetentionStatus;
};

export const DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS: ProviderReportArchiveListFilters =
  {
    retentionStatus: "all",
  };

export type ProviderReportArchiveExportMetadata = {
  archiveId: string;
  title: string;
  archivedAt: string;
  archivedByEmail: string;
  retainUntilDateKey: string;
  retainUntilLabel: string;
  retentionStatusLabel: string;
  notes?: string;
};

export type ProviderReportArchiveListItem = {
  archiveId: string;
  providerId: string;
  module: ArchivableProviderReportModuleId;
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
  retentionStatus: ProviderReportArchiveRetentionStatus;
  retentionStatusLabel: string;
  canDelete: boolean;
  daysUntilEligible: number;
};

export type ProviderReportArchiveListPayload = {
  generatedAt: string;
  filters: ProviderReportArchiveListFilters;
  defaultRetentionYears: number;
  summary: {
    totalCount: number;
    protectedCount: number;
    eligibleCount: number;
  };
  rows: ProviderReportArchiveListItem[];
};

export type ProviderReportArchiveDetail = {
  archive: ProviderReportArchiveListItem;
  payload: ProviderPaymentsReportPayload;
};

export type DeleteProviderReportArchiveResult = {
  deletedArchiveId: string;
};

export const ARCHIVABLE_PROVIDER_REPORT_MODULE_LABELS: Record<
  ArchivableProviderReportModuleId,
  string
> = {
  payments: "Payments Report",
};

export function isArchivableProviderReportModule(
  value: unknown,
): value is ArchivableProviderReportModuleId {
  return (
    typeof value === "string" &&
    (ARCHIVABLE_PROVIDER_REPORT_MODULES as readonly string[]).includes(value)
  );
}

export function providerArchiveExportMetadataFromItem(
  archive: ProviderReportArchiveListItem,
): ProviderReportArchiveExportMetadata {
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
