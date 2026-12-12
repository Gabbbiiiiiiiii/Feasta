import "server-only";

import {
  FieldValue,
  Timestamp,
  type DocumentData,
} from "firebase-admin/firestore";
import {FIRESTORE_COLLECTIONS} from "@feasta/shared-types";

import {
  defaultArchiveTitle,
  formatManilaDateLabel,
  resolveArchiveRetentionStatus,
  validateCreateArchiveInput,
} from "@/lib/admin/reports/admin-report-archive-policy";
import {
  ARCHIVABLE_REPORT_MODULE_LABELS,
  DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS,
  isArchivableAdminReportModule,
  type AdminReportArchiveDetail,
  type AdminReportArchiveListFilters,
  type AdminReportArchiveListItem,
  type AdminReportArchiveListPayload,
  type ArchivableAdminReportModuleId,
  type ArchivableAdminReportPayload,
  type ArchivableAdminReportRequest,
  type CreateAdminReportArchiveInput,
  type DeleteAdminReportArchiveResult,
} from "@/lib/admin/reports/admin-report-archive-types";
import {getAdminReportModule} from "@/lib/admin/reports/admin-report-modules-service";
import {buildPrintableReportSpec} from "@/lib/admin/reports/admin-report-modules-types";
import {getAdminReportRetentionPolicy} from "@/lib/admin/settings/admin-report-retention-policy-service";
import {requireAdmin} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

export const ARCHIVE_ROW_CHUNK_SIZE = 250;
const ARCHIVES_COLLECTION = FIRESTORE_COLLECTIONS.adminReportArchives;
const ARCHIVE_CHUNKS_SUBCOLLECTION = "chunks";
const ADMIN_LOGS_COLLECTION = FIRESTORE_COLLECTIONS.adminLogs;
const MAX_ARCHIVES_LIST = 500;

const dateTimeFormatter = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Manila",
});

function sanitizeFirestoreJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as {toDate?: unknown}).toDate === "function"
  ) {
    const converted = (value as {toDate: () => Date}).toDate();
    if (converted instanceof Date && !Number.isNaN(converted.getTime())) {
      return converted;
    }
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : 0;
}

function extractHeadlineMetric(payload: ArchivableAdminReportPayload): {
  label: string;
  formatted: string;
  inCentavos: number;
} {
  switch (payload.module) {
    case "total_revenue":
      return {
        label: "Total FEASTA revenue",
        formatted: payload.summary.totalRevenueFormatted,
        inCentavos: payload.summary.totalRevenueInCentavos,
      };
    case "service_fees":
      return {
        label: "Net FEASTA fees",
        formatted: payload.summary.netFeeFormatted,
        inCentavos: payload.summary.netFeeInCentavos,
      };
    case "subscriptions":
      return {
        label: "Subscription revenue",
        formatted: payload.summary.subscriptionRevenueFormatted,
        inCentavos: payload.summary.subscriptionRevenueInCentavos,
      };
  }
}

export function chunkArchiveRows<T>(
  rows: readonly T[],
  chunkSize = ARCHIVE_ROW_CHUNK_SIZE,
): T[][] {
  if (rows.length === 0) return [];
  const chunks: T[][] = [];
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    chunks.push(rows.slice(offset, offset + chunkSize));
  }
  return chunks;
}

function mapArchiveDocument(
  archiveId: string,
  data: DocumentData,
  now: Date,
): AdminReportArchiveListItem | null {
  const rawModule = data.module;
  if (!isArchivableAdminReportModule(rawModule)) return null;

  const archivedAt = toDate(data.archivedAt) ?? toDate(data.snapshotGeneratedAt);
  const retainUntil = toDate(data.retainUntil);
  if (!archivedAt || !retainUntil) return null;

  const retentionEval = resolveArchiveRetentionStatus(retainUntil, now);
  const retainUntilDateKey = text(data.retainUntilDateKey);
  const retentionYears =
    typeof data.retentionYears === "number" &&
    Number.isInteger(data.retentionYears)
      ? data.retentionYears
      : null;

  return {
    archiveId,
    module: rawModule,
    moduleLabel: ARCHIVABLE_REPORT_MODULE_LABELS[rawModule],
    title:
      text(data.title) ||
      defaultArchiveTitle(rawModule, text(data.periodLabel) || "Archived period"),
    notes: text(data.notes),
    periodLabel: text(data.periodLabel) || "Unavailable",
    filterSummary: text(data.filterSummary) || "Default filters",
    headlineMetricLabel: text(data.headlineMetricLabel) || "Total revenue",
    headlineMetricFormatted: text(data.headlineMetricFormatted) || "₱0.00",
    headlineMetricInCentavos: nonNegativeInt(data.headlineMetricInCentavos),
    rowCount: nonNegativeInt(data.rowCount),
    chunkCount: nonNegativeInt(data.chunkCount),
    snapshotGeneratedAt:
      text(data.snapshotGeneratedAt) || archivedAt.toISOString(),
    archivedAt: archivedAt.toISOString(),
    archivedAtLabel: dateTimeFormatter.format(archivedAt),
    archivedByUid: text(data.archivedByUid),
    archivedByEmail: text(data.archivedByEmail) || "Admin",
    retentionMode:
      data.retentionMode === "custom_date" ? "custom_date" : "preset_years",
    retentionYears,
    retainUntil: retainUntil.toISOString(),
    retainUntilDateKey,
    retainUntilLabel: formatManilaDateLabel(retainUntil),
    retentionStatus: retentionEval.status,
    retentionStatusLabel: retentionEval.statusLabel,
    canDelete: retentionEval.canDelete,
    daysUntilEligible: retentionEval.daysUntilEligible,
  };
}

function validateArchiveId(archiveId: unknown): string {
  const id = typeof archiveId === "string" ? archiveId.trim() : "";
  if (!id || id.length > 128 || !/^[a-zA-Z0-9_-]+$/u.test(id)) {
    throw new Error("Invalid archive identifier.");
  }
  return id;
}

export async function createAdminReportArchive(
  rawInput: CreateAdminReportArchiveInput,
  now: Date = new Date(),
): Promise<AdminReportArchiveListItem> {
  const admin = await requireAdmin();
  const validated = validateCreateArchiveInput(rawInput, now);

  // Server-authoritative recomputation: ignore any client-side rows or totals.
  const request = {
    module: validated.module,
    filters: validated.filters,
  } as ArchivableAdminReportRequest;
  const computedPayload = (await getAdminReportModule(
    request,
  )) as ArchivableAdminReportPayload;

  const printableSpec = buildPrintableReportSpec(computedPayload);
  const headline = extractHeadlineMetric(computedPayload);
  const title =
    validated.title ||
    defaultArchiveTitle(validated.module, computedPayload.periodLabel);
  const sanitizedPayload = sanitizeFirestoreJson(computedPayload);
  const rowChunks = chunkArchiveRows(
    sanitizedPayload.rows as readonly unknown[],
  );

  const archiveRef = adminDb.collection(ARCHIVES_COLLECTION).doc();
  const archivedAtTimestamp = Timestamp.fromDate(now);
  const retainUntilTimestamp = Timestamp.fromDate(
    validated.computedRetention.retainUntil,
  );

  const payloadMetaWithoutRows = {
    ...sanitizedPayload,
    rows: [],
  };

  const archiveDoc = {
    archiveId: archiveRef.id,
    module: validated.module,
    title,
    notes: validated.notes,
    periodLabel: sanitizedPayload.periodLabel,
    filterSummary: printableSpec.filterSummary,
    filters: sanitizeFirestoreJson(sanitizedPayload.filters),
    summary: sanitizeFirestoreJson(sanitizedPayload.summary),
    payloadMeta: payloadMetaWithoutRows,
    headlineMetricLabel: headline.label,
    headlineMetricFormatted: headline.formatted,
    headlineMetricInCentavos: headline.inCentavos,
    rowCount: sanitizedPayload.rows.length,
    chunkCount: rowChunks.length,
    snapshotGeneratedAt: sanitizedPayload.generatedAt,
    archivedAt: archivedAtTimestamp,
    archivedByUid: admin.uid,
    archivedByEmail: admin.email ?? "Admin",
    retentionMode: validated.computedRetention.retentionMode,
    retentionYears: validated.computedRetention.retentionYears,
    retainUntil: retainUntilTimestamp,
    retainUntilDateKey: validated.computedRetention.retainUntilDateKey,
    schemaVersion: 1,
  };

  const batch = adminDb.batch();
  batch.create(archiveRef, archiveDoc);

  rowChunks.forEach((rows, index) => {
    const chunkId = String(index).padStart(4, "0");
    const chunkRef = archiveRef
      .collection(ARCHIVE_CHUNKS_SUBCOLLECTION)
      .doc(chunkId);
    batch.create(chunkRef, {
      chunkIndex: index,
      rowCount: rows.length,
      rows,
    });
  });

  batch.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
    actorId: admin.uid,
    actorRole: "admin",
    action: "admin_report_archive_created",
    description: `Archived ${ARCHIVABLE_REPORT_MODULE_LABELS[validated.module]} report (${sanitizedPayload.periodLabel}) until ${validated.computedRetention.retainUntilLabel}.`,
    targetCollection: ARCHIVES_COLLECTION,
    targetId: archiveRef.id,
    source: "web_admin",
    reason: validated.notes || null,
    before: null,
    after: {
      module: validated.module,
      title,
      periodLabel: sanitizedPayload.periodLabel,
      rowCount: sanitizedPayload.rows.length,
      headlineMetricLabel: headline.label,
      headlineMetricInCentavos: headline.inCentavos,
      retainUntilDateKey: validated.computedRetention.retainUntilDateKey,
      retentionYears: validated.computedRetention.retentionYears,
    },
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();

  const mapped = mapArchiveDocument(archiveRef.id, archiveDoc, now);
  if (!mapped) {
    throw new Error("The archived report could not be read back after saving.");
  }
  return mapped;
}

export async function listAdminReportArchives(
  rawFilters: Partial<AdminReportArchiveListFilters> = {},
  now: Date = new Date(),
): Promise<AdminReportArchiveListPayload> {
  await requireAdmin();

  const filters: AdminReportArchiveListFilters = {
    module:
      rawFilters.module &&
      rawFilters.module !== "all" &&
      isArchivableAdminReportModule(rawFilters.module)
        ? rawFilters.module
        : DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS.module,
    retentionStatus:
      rawFilters.retentionStatus === "protected" ||
      rawFilters.retentionStatus === "eligible_for_deletion"
        ? rawFilters.retentionStatus
        : DEFAULT_ADMIN_REPORT_ARCHIVE_FILTERS.retentionStatus,
  };

  const baseQuery =
    filters.module !== "all"
      ? adminDb
          .collection(ARCHIVES_COLLECTION)
          .where("module", "==", filters.module)
          .orderBy("archivedAt", "desc")
          .limit(MAX_ARCHIVES_LIST)
      : adminDb
          .collection(ARCHIVES_COLLECTION)
          .orderBy("archivedAt", "desc")
          .limit(MAX_ARCHIVES_LIST);

  const [snapshot, retentionPolicy] = await Promise.all([
    baseQuery.get(),
    getAdminReportRetentionPolicy(),
  ]);

  const allItems: AdminReportArchiveListItem[] = [];
  for (const doc of snapshot.docs) {
    const item = mapArchiveDocument(doc.id, doc.data(), now);
    if (item) allItems.push(item);
  }

  const protectedCount = allItems.filter(
    (item) => item.retentionStatus === "protected",
  ).length;
  const eligibleCount = allItems.filter(
    (item) => item.retentionStatus === "eligible_for_deletion",
  ).length;

  const filteredRows =
    filters.retentionStatus === "all"
      ? allItems
      : allItems.filter(
          (item) => item.retentionStatus === filters.retentionStatus,
        );

  return {
    generatedAt: now.toISOString(),
    filters,
    defaultRetentionYears: retentionPolicy.defaultRetentionYears,
    summary: {
      totalCount: allItems.length,
      protectedCount,
      eligibleCount,
    },
    rows: filteredRows,
  };
}

export async function getAdminReportArchiveDetail(
  rawArchiveId: string,
  now: Date = new Date(),
): Promise<AdminReportArchiveDetail> {
  await requireAdmin();
  const archiveId = validateArchiveId(rawArchiveId);

  const archiveRef = adminDb.collection(ARCHIVES_COLLECTION).doc(archiveId);
  const [archiveSnap, chunksSnap] = await Promise.all([
    archiveRef.get(),
    archiveRef
      .collection(ARCHIVE_CHUNKS_SUBCOLLECTION)
      .orderBy("chunkIndex", "asc")
      .get(),
  ]);

  if (!archiveSnap.exists) {
    throw new Error("The archived report could not be found.");
  }

  const data = archiveSnap.data() ?? {};
  const archive = mapArchiveDocument(archiveId, data, now);
  if (!archive) {
    throw new Error("The archived report metadata is invalid.");
  }

  const rows: unknown[] = [];
  for (const chunkDoc of chunksSnap.docs) {
    const chunkRows = chunkDoc.data().rows;
    if (Array.isArray(chunkRows)) {
      rows.push(...chunkRows);
    }
  }

  const payloadMeta = (data.payloadMeta ?? {}) as Record<string, unknown>;
  const payload = {
    ...payloadMeta,
    module: archive.module as ArchivableAdminReportModuleId,
    generatedAt: archive.snapshotGeneratedAt,
    periodLabel: archive.periodLabel,
    filters: data.filters ?? payloadMeta.filters,
    summary: data.summary ?? payloadMeta.summary,
    rows,
  } as ArchivableAdminReportPayload;

  return {
    archive,
    payload,
  };
}

export async function deleteAdminReportArchive(
  rawArchiveId: string,
  now: Date = new Date(),
): Promise<DeleteAdminReportArchiveResult> {
  const admin = await requireAdmin();
  const archiveId = validateArchiveId(rawArchiveId);
  const archiveRef = adminDb.collection(ARCHIVES_COLLECTION).doc(archiveId);
  const chunksQuery = archiveRef.collection(ARCHIVE_CHUNKS_SUBCOLLECTION);

  await adminDb.runTransaction(async (transaction) => {
    const [archiveSnap, chunksSnap] = await Promise.all([
      transaction.get(archiveRef),
      transaction.get(chunksQuery),
    ]);

    if (!archiveSnap.exists) {
      throw new Error("The archived report could not be found.");
    }

    const data = archiveSnap.data() ?? {};
    const archive = mapArchiveDocument(archiveId, data, now);
    if (!archive) {
      throw new Error("The archived report metadata is invalid.");
    }

    if (!archive.canDelete) {
      throw new Error(
        `This archived report is protected until ${archive.retainUntilLabel} and cannot be deleted yet.`,
      );
    }

    for (const chunkDoc of chunksSnap.docs) {
      transaction.delete(chunkDoc.ref);
    }
    transaction.delete(archiveRef);

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: admin.uid,
      actorRole: "admin",
      action: "admin_report_archive_deleted",
      description: `Deleted expired ${archive.moduleLabel} report archive (${archive.periodLabel}); retention expired ${archive.retainUntilLabel}.`,
      targetCollection: ARCHIVES_COLLECTION,
      targetId: archiveId,
      source: "web_admin",
      reason: null,
      before: {
        module: archive.module,
        title: archive.title,
        periodLabel: archive.periodLabel,
        rowCount: archive.rowCount,
        headlineMetricLabel: archive.headlineMetricLabel,
        headlineMetricInCentavos: archive.headlineMetricInCentavos,
        archivedAt: archive.archivedAt,
        retainUntilDateKey: archive.retainUntilDateKey,
      },
      after: null,
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return {deletedArchiveId: archiveId};
}
