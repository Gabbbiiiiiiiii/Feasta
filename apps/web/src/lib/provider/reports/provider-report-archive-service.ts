import "server-only";

import {
  FieldValue,
  Timestamp,
  type DocumentData,
} from "firebase-admin/firestore";
import {FIRESTORE_COLLECTIONS} from "@feasta/shared-types";

import {getPlatformDefaultReportRetentionYears} from "@/lib/admin/settings/admin-report-retention-policy-service";
import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

import {getProviderPaymentsReport} from "./provider-payments-report-service";
import type {ProviderPaymentsReportPayload} from "./provider-payments-report-types";
import {
  defaultProviderArchiveTitle,
  formatManilaDateLabel,
  resolveArchiveRetentionStatus,
  validateCreateProviderArchiveInput,
} from "./provider-report-archive-policy";
import {
  ARCHIVABLE_PROVIDER_REPORT_MODULE_LABELS,
  DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS,
  isArchivableProviderReportModule,
  type CreateProviderReportArchiveInput,
  type DeleteProviderReportArchiveResult,
  type ProviderReportArchiveDetail,
  type ProviderReportArchiveListFilters,
  type ProviderReportArchiveListItem,
  type ProviderReportArchiveListPayload,
} from "./provider-report-archive-types";
import {buildProviderPaymentsReportSpec} from "./provider-report-specs";

export const PROVIDER_ARCHIVE_ROW_CHUNK_SIZE = 250;
const ARCHIVES_COLLECTION = FIRESTORE_COLLECTIONS.providerReportArchives;
const ARCHIVE_CHUNKS_SUBCOLLECTION = "chunks";
const ADMIN_LOGS_COLLECTION = FIRESTORE_COLLECTIONS.adminLogs;
const MAX_ARCHIVES_LIST = 500;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,160}$/u;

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

function formatCentavos(centavos: number): string {
  return `₱${new Intl.NumberFormat("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100)}`;
}

function requireProviderId(value: unknown): string {
  const id = typeof value === "string" ? value.trim() : "";
  if (!id || !SAFE_ID_PATTERN.test(id)) {
    throw new Error("The approved provider profile is unavailable.");
  }
  return id;
}

function validateArchiveId(archiveId: unknown): string {
  const id = typeof archiveId === "string" ? archiveId.trim() : "";
  if (!id || id.length > 128 || !/^[a-zA-Z0-9_-]+$/u.test(id)) {
    throw new Error("Invalid archive identifier.");
  }
  return id;
}

function isMissingIndexError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? (error as {code?: unknown}).code : undefined;
  if (code === 9 || code === "failed-precondition") return true;
  const message =
    "message" in error && typeof (error as {message?: unknown}).message === "string"
      ? (error as {message: string}).message
      : "";
  return /requires an index|FAILED_PRECONDITION/iu.test(message);
}

export function chunkProviderArchiveRows<T>(
  rows: readonly T[],
  chunkSize = PROVIDER_ARCHIVE_ROW_CHUNK_SIZE,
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
  expectedProviderId: string,
  now: Date,
): ProviderReportArchiveListItem | null {
  if (text(data.providerId) !== expectedProviderId) return null;

  const rawModule = data.module;
  if (!isArchivableProviderReportModule(rawModule)) return null;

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
    providerId: expectedProviderId,
    module: rawModule,
    moduleLabel: ARCHIVABLE_PROVIDER_REPORT_MODULE_LABELS[rawModule],
    title:
      text(data.title) ||
      defaultProviderArchiveTitle(
        text(data.periodLabel) || "Archived period",
        rawModule,
      ),
    notes: text(data.notes),
    periodLabel: text(data.periodLabel) || "Unavailable",
    filterSummary: text(data.filterSummary) || "Default filters",
    headlineMetricLabel: text(data.headlineMetricLabel) || "Net earnings",
    headlineMetricFormatted: text(data.headlineMetricFormatted) || "₱0.00",
    headlineMetricInCentavos: nonNegativeInt(data.headlineMetricInCentavos),
    rowCount: nonNegativeInt(data.rowCount),
    chunkCount: nonNegativeInt(data.chunkCount),
    snapshotGeneratedAt:
      text(data.snapshotGeneratedAt) || archivedAt.toISOString(),
    archivedAt: archivedAt.toISOString(),
    archivedAtLabel: dateTimeFormatter.format(archivedAt),
    archivedByUid: text(data.archivedByUid),
    archivedByEmail: text(data.archivedByEmail) || "Provider",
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

export async function createProviderReportArchive(
  rawInput: CreateProviderReportArchiveInput,
  now: Date = new Date(),
): Promise<ProviderReportArchiveListItem> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const validated = validateCreateProviderArchiveInput(rawInput, now);

  // Server-authoritative recomputation: ignore any client-side rows or totals.
  const computedPayload = await getProviderPaymentsReport(validated.filters);

  const printableSpec = buildProviderPaymentsReportSpec(computedPayload);
  const headlineInCentavos = computedPayload.summary.providerNetInCentavos;
  const headlineFormatted = formatCentavos(headlineInCentavos);
  const headlineLabel = "Net earnings";

  const title =
    validated.title ||
    defaultProviderArchiveTitle(computedPayload.periodLabel, validated.module);
  const sanitizedPayload = sanitizeFirestoreJson(computedPayload);
  const rowChunks = chunkProviderArchiveRows(sanitizedPayload.rows);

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
    providerId,
    module: validated.module,
    title,
    notes: validated.notes,
    periodLabel: sanitizedPayload.periodLabel,
    filterSummary: printableSpec.filterSummary,
    filters: sanitizeFirestoreJson(sanitizedPayload.filters),
    summary: sanitizeFirestoreJson(sanitizedPayload.summary),
    payloadMeta: payloadMetaWithoutRows,
    headlineMetricLabel: headlineLabel,
    headlineMetricFormatted: headlineFormatted,
    headlineMetricInCentavos: headlineInCentavos,
    rowCount: sanitizedPayload.rows.length,
    chunkCount: rowChunks.length,
    snapshotGeneratedAt: sanitizedPayload.generatedAt,
    archivedAt: archivedAtTimestamp,
    archivedByUid: account.uid,
    archivedByEmail: account.email ?? "Provider",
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
    actorId: account.uid,
    actorRole: "provider",
    action: "provider_report_archive_created",
    description: `Archived Provider Payments report (${sanitizedPayload.periodLabel}) until ${validated.computedRetention.retainUntilLabel}.`,
    targetCollection: ARCHIVES_COLLECTION,
    targetId: archiveRef.id,
    source: "web_provider",
    reason: validated.notes || null,
    before: null,
    after: {
      providerId,
      module: validated.module,
      title,
      periodLabel: sanitizedPayload.periodLabel,
      rowCount: sanitizedPayload.rows.length,
      headlineMetricLabel: headlineLabel,
      headlineMetricInCentavos: headlineInCentavos,
      retainUntilDateKey: validated.computedRetention.retainUntilDateKey,
      retentionYears: validated.computedRetention.retentionYears,
    },
    metadata: {providerId},
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();

  const mapped = mapArchiveDocument(archiveRef.id, archiveDoc, providerId, now);
  if (!mapped) {
    throw new Error("The archived report could not be read back after saving.");
  }
  return mapped;
}

export async function listProviderReportArchives(
  rawFilters: Partial<ProviderReportArchiveListFilters> = {},
  now: Date = new Date(),
): Promise<ProviderReportArchiveListPayload> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);

  const filters: ProviderReportArchiveListFilters = {
    retentionStatus:
      rawFilters.retentionStatus === "protected" ||
      rawFilters.retentionStatus === "eligible_for_deletion"
        ? rawFilters.retentionStatus
        : DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS.retentionStatus,
  };

  const indexedQuery = adminDb
    .collection(ARCHIVES_COLLECTION)
    .where("providerId", "==", providerId)
    .orderBy("archivedAt", "desc")
    .limit(MAX_ARCHIVES_LIST);

  const [snapshot, defaultRetentionYears] = await Promise.all([
    indexedQuery.get().catch(async (error: unknown) => {
      if (!isMissingIndexError(error)) throw error;
      return adminDb
        .collection(ARCHIVES_COLLECTION)
        .where("providerId", "==", providerId)
        .limit(MAX_ARCHIVES_LIST)
        .get();
    }),
    getPlatformDefaultReportRetentionYears(),
  ]);

  const allItems: ProviderReportArchiveListItem[] = [];
  for (const doc of snapshot.docs) {
    const item = mapArchiveDocument(doc.id, doc.data(), providerId, now);
    if (item) allItems.push(item);
  }

  allItems.sort((left, right) => {
    const leftMs = Date.parse(left.archivedAt);
    const rightMs = Date.parse(right.archivedAt);
    return (
      (Number.isFinite(rightMs) ? rightMs : 0) -
        (Number.isFinite(leftMs) ? leftMs : 0) ||
      right.archiveId.localeCompare(left.archiveId)
    );
  });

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
    defaultRetentionYears,
    summary: {
      totalCount: allItems.length,
      protectedCount,
      eligibleCount,
    },
    rows: filteredRows,
  };
}

export async function getProviderReportArchiveDetail(
  rawArchiveId: string,
  now: Date = new Date(),
): Promise<ProviderReportArchiveDetail> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const archiveId = validateArchiveId(rawArchiveId);

  const archiveRef = adminDb.collection(ARCHIVES_COLLECTION).doc(archiveId);
  const archiveSnap = await archiveRef.get();

  if (!archiveSnap.exists) {
    throw new Error("The archived report could not be found.");
  }

  const data = archiveSnap.data() ?? {};
  if (text(data.providerId) !== providerId) {
    throw new Error("The archived report could not be found.");
  }

  const archive = mapArchiveDocument(archiveId, data, providerId, now);
  if (!archive) {
    throw new Error("The archived report metadata is invalid.");
  }

  const chunksSnap = await archiveRef
    .collection(ARCHIVE_CHUNKS_SUBCOLLECTION)
    .orderBy("chunkIndex", "asc")
    .get();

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
    generatedAt: archive.snapshotGeneratedAt,
    periodLabel: archive.periodLabel,
    filters: data.filters ?? payloadMeta.filters,
    summary: data.summary ?? payloadMeta.summary,
    rows,
  } as ProviderPaymentsReportPayload;

  return {
    archive,
    payload,
  };
}

export async function deleteProviderReportArchive(
  rawArchiveId: string,
  now: Date = new Date(),
): Promise<DeleteProviderReportArchiveResult> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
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
    if (text(data.providerId) !== providerId) {
      throw new Error("The archived report could not be found.");
    }

    const archive = mapArchiveDocument(archiveId, data, providerId, now);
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
      actorId: account.uid,
      actorRole: "provider",
      action: "provider_report_archive_deleted",
      description: `Deleted expired Provider Payments report archive (${archive.periodLabel}); retention expired ${archive.retainUntilLabel}.`,
      targetCollection: ARCHIVES_COLLECTION,
      targetId: archiveId,
      source: "web_provider",
      reason: null,
      before: {
        providerId,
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
      metadata: {providerId},
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return {deletedArchiveId: archiveId};
}
