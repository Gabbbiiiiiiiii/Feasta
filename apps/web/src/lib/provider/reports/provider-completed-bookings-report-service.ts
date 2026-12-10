import "server-only";

import {
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import {
  MAIN_EVENT_STATUSES,
  PROVIDER_REQUEST_TYPES,
  type MainEventStatus,
  type ProviderRequestType,
} from "@feasta/shared-types";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {providerNetPesosFromRequestData} from "@/lib/provider/payments/provider-net-amount";

import {
  DEFAULT_PROVIDER_COMPLETED_BOOKINGS_FILTERS,
  type ProviderCompletedBookingsReportFilters,
  type ProviderCompletedBookingsReportPayload,
  type ProviderCompletedBookingsReportRow,
} from "./provider-completed-bookings-report-types";
import {
  isManilaDayInProviderDateWindow,
  normalizeProviderDatePreset,
  normalizeProviderIsoDate,
  PROVIDER_REPORT_RECORD_LIMIT,
  resolveProviderReportDateWindow,
} from "./provider-report-dates";

const COLLECTIONS = {
  providerRequests: "providerRequests",
  mainEvents: "mainEvents",
} as const;

const SAFE_DOCUMENT_ID = /^[A-Za-z0-9_-]{1,160}$/u;
const GET_ALL_CHUNK_SIZE = 300;

export async function getProviderCompletedBookingsReport(
  input: Partial<ProviderCompletedBookingsReportFilters> = {},
): Promise<ProviderCompletedBookingsReportPayload> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const filters = normalizeFilters(input);
  const window = resolveProviderReportDateWindow(filters);

  // Single-field equality query avoids needing a new composite Firestore index
  // and removes the legacy 150-request scan cap.
  const requestDocs = await readBounded(
    adminDb
      .collection(COLLECTIONS.providerRequests)
      .where("providerId", "==", providerId),
  );

  const completedRequestDocs = requestDocs.filter(
    (doc) => doc.data()?.status === "completed",
  );

  const mainEventIds = new Set<string>();
  for (const doc of completedRequestDocs) {
    const data = doc.data() ?? {};
    const mainEventId = optionalDocumentId(data.mainEventId ?? data.bookingId);
    if (mainEventId) mainEventIds.add(mainEventId);
  }

  const mainEvents = await loadDocumentsChunked(COLLECTIONS.mainEvents, [
    ...mainEventIds,
  ]);

  const rows: ProviderCompletedBookingsReportRow[] = [];
  let skippedMalformedCount = 0;

  for (const doc of completedRequestDocs) {
    const request = doc.data() ?? {};
    const providerRequestId = doc.id;
    const storedRequestId = optionalDocumentId(request.providerRequestId);
    const requestProviderId = optionalDocumentId(request.providerId);
    const mainEventId = optionalDocumentId(
      request.mainEventId ?? request.bookingId,
    );
    const customerId = optionalDocumentId(request.customerId);
    const requestType = normalizeProviderRequestType(request.type);

    if (
      requestProviderId !== providerId ||
      (storedRequestId && storedRequestId !== providerRequestId) ||
      !mainEventId ||
      !customerId ||
      !requestType
    ) {
      skippedMalformedCount += 1;
      continue;
    }

    const mainEventSnapshot = mainEvents.get(mainEventId);
    const mainEvent = mainEventSnapshot?.data() ?? null;
    const mainEventStatus = normalizeMainEventStatus(mainEvent?.status);

    if (
      !mainEventSnapshot?.exists ||
      !mainEvent ||
      mainEvent.customerId !== customerId ||
      !mainEventStatus
    ) {
      skippedMalformedCount += 1;
      continue;
    }

    const eventDate = timestampIso(request.eventDate ?? mainEvent.eventDate);
    const createdAt = timestampIso(request.createdAt);
    if (!eventDate || !createdAt) {
      skippedMalformedCount += 1;
      continue;
    }

    if (!isManilaDayInProviderDateWindow(eventDate, window)) {
      continue;
    }

    const packageName = optionalText(request.packageName, 160);
    const serviceNames = normalizeServiceNames(request.services);
    const serviceSummary =
      packageName ??
      (serviceNames.join(", ") ||
        (requestType === "catering" ? "Catering service" : "Event service"));

    const customerDisplayName =
      [
        optionalText(
          request.customerFirstName ?? mainEvent.customerFirstName,
          120,
        ),
        optionalText(
          request.customerLastName ?? mainEvent.customerLastName,
          120,
        ),
      ]
        .filter(Boolean)
        .join(" ") || "FEASTA customer";

    const requestedAmount = nonNegativeMoney(request.amount);
    const acceptedGross = request.acceptedAt
      ? nonNegativeMoney(request.acceptedAmount ?? request.amount)
      : requestedAmount;
    const netMoney = providerNetPesosFromRequestData(request, acceptedGross);

    rows.push({
      providerRequestId,
      mainEventId,
      customerDisplayName,
      eventType:
        optionalText(request.eventType ?? mainEvent.eventType, 100) ?? "Event",
      packageName,
      serviceSummary,
      eventDate,
      eventTime:
        optionalText(request.eventTime, 40) ??
        optionalText(mainEvent.eventTime, 40),
      eventEndTime:
        optionalText(request.eventEndTime, 40) ??
        optionalText(mainEvent.eventEndTime, 40),
      guestCount: nonNegativeInteger(
        request.guestCount ?? mainEvent.guestCount,
      ),
      providerNetAmount: netMoney.providerNetPesos,
      completedAt: timestampIso(request.completedAt),
      createdAt,
    });
  }

  rows.sort((left, right) => {
    const leftMs = Date.parse(left.completedAt ?? left.eventDate ?? left.createdAt);
    const rightMs = Date.parse(
      right.completedAt ?? right.eventDate ?? right.createdAt,
    );
    const safeLeft = Number.isFinite(leftMs) ? leftMs : 0;
    const safeRight = Number.isFinite(rightMs) ? rightMs : 0;
    return (
      safeRight - safeLeft ||
      right.providerRequestId.localeCompare(left.providerRequestId)
    );
  });

  let totalGuests = 0;
  let totalNetCentavos = 0;
  for (const row of rows) {
    totalGuests += row.guestCount;
    totalNetCentavos += Math.round(row.providerNetAmount * 100);
  }

  return {
    generatedAt: new Date().toISOString(),
    periodLabel: window.label,
    filters,
    summary: {
      completedCount: rows.length,
      totalGuests,
      totalNetPesos: totalNetCentavos / 100,
    },
    rows,
    skippedMalformedCount,
  };
}

async function readBounded(
  query: Query<DocumentData>,
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const snapshot = await query.limit(PROVIDER_REPORT_RECORD_LIMIT + 1).get();
  if (snapshot.size > PROVIDER_REPORT_RECORD_LIMIT) {
    throw new Error(
      "This report exceeds the 5,000-record safety limit. Narrow the date range and try again.",
    );
  }
  return snapshot.docs;
}

async function loadDocumentsChunked(
  collection: string,
  documentIds: readonly string[],
): Promise<Map<string, DocumentSnapshot<DocumentData>>> {
  const documents = new Map<string, DocumentSnapshot<DocumentData>>();
  if (documentIds.length === 0) return documents;

  for (let offset = 0; offset < documentIds.length; offset += GET_ALL_CHUNK_SIZE) {
    const chunk = documentIds.slice(offset, offset + GET_ALL_CHUNK_SIZE);
    const snapshots = await adminDb.getAll(
      ...chunk.map((documentId) =>
        adminDb.collection(collection).doc(documentId),
      ),
    );
    for (const snapshot of snapshots) {
      if (!snapshot.exists) continue;
      documents.set(snapshot.id, snapshot);
    }
  }

  return documents;
}

function normalizeFilters(
  input: Partial<ProviderCompletedBookingsReportFilters>,
): ProviderCompletedBookingsReportFilters {
  const datePreset = normalizeProviderDatePreset(
    input.datePreset ?? DEFAULT_PROVIDER_COMPLETED_BOOKINGS_FILTERS.datePreset,
  );
  return {
    datePreset,
    startDate:
      datePreset === "custom" ? normalizeProviderIsoDate(input.startDate) : null,
    endDate:
      datePreset === "custom" ? normalizeProviderIsoDate(input.endDate) : null,
  };
}

function normalizeServiceNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return [];
    }
    const name = optionalText((candidate as Record<string, unknown>).name, 160);
    return name ? [name] : [];
  });
}

function normalizeProviderRequestType(
  value: unknown,
): ProviderRequestType | null {
  return typeof value === "string" &&
    (PROVIDER_REQUEST_TYPES as readonly string[]).includes(value)
    ? (value as ProviderRequestType)
    : null;
}

function normalizeMainEventStatus(value: unknown): MainEventStatus | null {
  return typeof value === "string" &&
    (MAIN_EVENT_STATUSES as readonly string[]).includes(value)
    ? (value as MainEventStatus)
    : null;
}

function requireProviderId(value: unknown): string {
  const id = optionalDocumentId(value);
  if (!id) throw new Error("The approved provider profile is unavailable.");
  return id;
}

function optionalDocumentId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return SAFE_DOCUMENT_ID.test(normalized) ? normalized : null;
}

function optionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/gu, " ");
  return normalized ? normalized.slice(0, maxLength) : null;
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

function nonNegativeMoney(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function timestampIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof value.toDate === "function"
  ) {
    const parsed = value.toDate();
    return parsed instanceof Date && Number.isFinite(parsed.getTime())
      ? parsed.toISOString()
      : null;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  return null;
}
