import {requirePublicationOpen, recordPublicationAdmission} from "@/lib/firebase/maintenance";
import "server-only";
import { prepareProviderEligibilityAdvance } from "@/lib/admin/provider-eligibility-revision";

import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import {
  parseProviderVerificationStatusStrict,
  parseTaxRegistrationStatus,
} from "@feasta/shared-types";

import { requireAdmin } from "@/lib/auth/session";
import { adminDb } from "@/lib/firebase/admin";
import { countFirestoreQuery } from "@/lib/firebase/count-query";
import { computeTotalPages } from "@/lib/pagination";
import { verificationQueueStatuses } from "./provider-verification-types";
import type {
  ProviderVerificationApplication,
  ProviderVerificationQueueFilters,
  ProviderVerificationQueueItem,
  ProviderVerificationQueuePage,
  ProviderTaxProfileReviewDetail,
  ProviderVerificationQueueSummary,
  ProviderVerificationReviewDetail,
  VerificationActivity,
  VerificationActivityType,
  VerificationApplicationStatus,
  VerificationDocumentData,
  VerificationDocumentStatus,
  VerificationTimelineEntry,
  VerificationTimelineStatus,
} from "./provider-verification-types";

import {getAdminBusinessDocumentTypes} from "@/lib/documents/document-catalog-service";
import {verificationDocumentRequirement} from "@feasta/shared-types/documents";
import {providerDocumentContext} from "@feasta/shared-types/documents";
import {resolveVerificationDocumentPolicy} from "@feasta/shared-types/documents";

const applicationLimit = 50;
export const verificationQueuePageSize = 20;
const ONBOARDING_DRAFT_ID_PREFIX = "onboarding_draft_";
const ONBOARDING_DRAFT_SCAN_LIMIT = 100;
const queueStatuses = verificationQueueStatuses.filter(
  (status): status is Exclude<ProviderVerificationQueueFilters["status"], "all"> =>
    status !== "all",
);

function onboardingDraftStepLabel(data: DocumentData): string {
  const rawStep = typeof data.currentStep === "number" &&
    Number.isInteger(data.currentStep)
    ? Math.min(Math.max(data.currentStep, 1), 6)
    : Array.isArray(data.completedSteps)
      ? Math.min(data.completedSteps.length + 1, 6)
      : 1;
  return `Onboarding step ${rawStep} of 8`;
}

async function loadOnboardingDraftQueueItems(
  filters: ProviderVerificationQueueFilters,
): Promise<Array<{item: ProviderVerificationQueueItem; sortMillis: number}>> {
  if (filters.status !== "all" && filters.status !== "draft") {
    return [];
  }

  const snapshot = await adminDb
    .collection("providerOnboardingDrafts")
    .limit(ONBOARDING_DRAFT_SCAN_LIMIT)
    .get();

  if (snapshot.docs.length === 0) {
    return [];
  }

  const ownerSnapshots = await adminDb.getAll(
    ...snapshot.docs.map((document) =>
      adminDb.collection("users").doc(document.id),
    ),
  );
  const ownersById = new Map(
    ownerSnapshots.map((owner) => [owner.id, documentData(owner)]),
  );

  const searchQuery = filters.search.trim().toLowerCase();
  const entries: Array<{item: ProviderVerificationQueueItem; sortMillis: number}> = [];

  for (const document of snapshot.docs) {
    const data = document.data();
    const owner = ownersById.get(document.id) ?? {};
    if (typeof owner.providerId === "string" && owner.providerId.trim()) {
      continue;
    }

    const categories = stringList(data.serviceCategories);
    const primaryCategory = getString(data.providerCategory);
    const serviceCategories = categories.length > 0
      ? categories
      : primaryCategory
        ? [primaryCategory]
        : [];

    if (
      filters.serviceCategory !== "all" &&
      !serviceCategories.includes(filters.serviceCategory)
    ) {
      continue;
    }

    const ownerName =
      [
        getString(data.ownerFirstName ?? owner.firstName),
        getString(data.ownerLastName ?? owner.lastName),
      ]
        .filter(Boolean)
        .join(" ") || "Unnamed owner";
    const businessName = getString(data.businessName, "Untitled draft");
    const email = getString(data.businessEmail ?? owner.email, "Not provided");

    if (searchQuery) {
      const haystack = [
        businessName,
        ownerName,
        email,
        getString(data.businessPhone),
        getString(data.ownerPhone ?? owner.phoneNumber),
        document.id,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(searchQuery)) {
        continue;
      }
    }

    const sortDate = getDate(data.updatedAt ?? data.createdAt);
    entries.push({
      sortMillis: sortDate?.getTime() ?? 0,
      item: {
        id: `${ONBOARDING_DRAFT_ID_PREFIX}${document.id}`,
        providerId: `onboarding-draft-${document.id}`,
        businessName,
        ownerName,
        email,
        serviceCategories,
        submittedAt: "Not submitted",
        status: "draft",
        taxVerificationStatus: "not_submitted",
        draftOrigin: "onboarding",
        draftProgressLabel: onboardingDraftStepLabel(data),
      },
    });
  }

  return entries.sort((left, right) => right.sortMillis - left.sortMillis);
}

function normalizeSearchToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .replace(/\s+/gu, " ")
    .slice(0, 80);
}

function queueStatus(
  value: unknown,
): Exclude<ProviderVerificationQueueFilters["status"], "all"> {
  return parseProviderVerificationStatusStrict(value) ?? "draft";
}

type QueueCursor = {createdAtMillis: number; id: string; page?: number};

function encodeQueueCursor(
  snapshot: QueryDocumentSnapshot<DocumentData>,
  page?: number,
): string {
  const createdAt = getDate(snapshot.data().createdAt);
  const payload: QueueCursor = {
    createdAtMillis: createdAt?.getTime() ?? 0,
    id: snapshot.id,
    ...(typeof page === "number" && Number.isSafeInteger(page) && page >= 1
      ? {page}
      : {}),
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeQueueCursor(value: string | null): QueueCursor | null {
  if (!value || value.length > 500) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<QueueCursor>;
    const page = typeof parsed.page === "number" &&
      Number.isSafeInteger(parsed.page) &&
      parsed.page >= 1
      ? parsed.page
      : undefined;
    return typeof parsed.createdAtMillis === "number" &&
      Number.isSafeInteger(parsed.createdAtMillis) &&
      typeof parsed.id === "string" &&
      /^[A-Za-z0-9_-]{1,150}$/u.test(parsed.id)
      ? {
          createdAtMillis: parsed.createdAtMillis,
          id: parsed.id,
          ...(page !== undefined ? {page} : {}),
        }
      : null;
  } catch {
    return null;
  }
}

function getString(
  value: unknown,
  fallback = "",
): string {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : fallback;
}

function getNullableString(value: unknown): string | null {
  const result = getString(value);
  return result || null;
}


function getDate(value: unknown): Date | null {
  if (value instanceof Timestamp) {
    return value.toDate();
  }

  if (value instanceof Date) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = new Date(value);

    return Number.isNaN(parsed.getTime())
      ? null
      : parsed;
  }

  return null;
}

function formatDate(value: unknown): string {
  const date = getDate(value);

  if (!date) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function formatDateTime(value: unknown): string {
  const date = getDate(value);

  if (!date) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function mapApplicationStatus(
  value: unknown,
): VerificationApplicationStatus {
  switch (value) {
    case "approved":
      return "approved";

    case "rejected":
    case "resubmission_required":
      return "rejected";

    case "under_review":
      return "under_review";

    case "pending":
    case "submitted":
    case "draft":
    default:
      return "pending";
  }
}

function mapDocumentStatus(
  value: unknown,
): VerificationDocumentStatus {
  switch (value) {
    case "verified":
    case "approved":
      return "verified";

    case "invalid":
    case "rejected":
      return "invalid";

    case "missing":
      return "missing";

    default:
      return "pending";
  }
}

function mapTimelineStatus(
  value: unknown,
): VerificationTimelineStatus {
  switch (value) {
    case "completed":
      return "completed";

    case "in_progress":
    case "under_review":
      return "in_progress";

    case "failed":
    case "rejected":
      return "failed";

    default:
      return "pending";
  }
}

function mapActivityType(
  value: unknown,
): VerificationActivityType {
  switch (value) {
    case "review_started":
      return "review_started";

    case "document_verified":
      return "document_verified";

    case "document_invalid":
      return "document_invalid";

    case "note_updated":
      return "note_updated";

    case "approved":
    case "provider_verification_approved":
      return "approved";

    case "rejected":
    case "provider_verification_rejected":
      return "rejected";

    case "provider_notified":
      return "provider_notified";

    default:
      return "application_submitted";
  }
}

function mapDocument(
  document: QueryDocumentSnapshot<DocumentData>,
  policy: ReturnType<typeof resolveVerificationDocumentPolicy>,
): VerificationDocumentData {
  const data = document.data();

  return {
    id: document.id,
    title: getString(
      data.displayName ?? data.title,
      "Verification document",
    ),
    fileName: getString(
      data.fileName ?? data.originalFileName,
      "Document",
    ),
    fileSize: getString(data.fileSizeLabel, "—"),
    fileUrl: getNullableString(
      data.fileUrl ?? data.downloadUrl,
    ),
    mimeType: getNullableString(data.mimeType),
    reviewNote: getNullableString(
      data.reviewNote ?? data.rejectionReason,
    ),
    uploadedAt: getDate(data.uploadedAt)
      ? formatDateTime(data.uploadedAt)
      : null,
    reviewedAt: getDate(data.reviewedAt)
      ? formatDateTime(data.reviewedAt)
      : null,
    reviewedBy: getNullableString(
      data.reviewedByName ?? data.reviewedByEmail ?? data.reviewedBy,
    ),
    isRequired: policy.requiredAll.includes(getString(data.documentType, document.id)),
    requirementKind: verificationDocumentRequirement(getString(data.documentType, document.id), policy),
    status: mapDocumentStatus(data.status),
  };
}

function mapTimelineEntry(
  document: QueryDocumentSnapshot<DocumentData>,
): VerificationTimelineEntry {
  const data = document.data();
  const timestamp = data.timestamp ?? data.createdAt;

  return {
    id: document.id,
    title: getString(data.title, "Verification update"),
    description: getString(data.description),
    status: mapTimelineStatus(data.status),
    timestamp: getDate(timestamp)
      ? formatDateTime(timestamp)
      : null,
    adminName: getNullableString(
      data.adminName ?? data.actorName,
    ),
  };
}

function mapActivity(
  document: QueryDocumentSnapshot<DocumentData>,
): VerificationActivity {
  const data = document.data();

  return {
    id: document.id,
    type: mapActivityType(data.type ?? data.action),
    title: getString(
      data.title ?? data.action,
      "Verification activity",
    ),
    description: getString(data.description),
    timestamp: formatDateTime(
      data.timestamp ?? data.createdAt,
    ),
    actorName: getNullableString(
      data.actorName ?? data.adminName,
    ),
  };
}

function createFallbackTimeline(
  applicationId: string,
  applicationData: DocumentData,
): VerificationTimelineEntry[] {
  const status = mapApplicationStatus(
    applicationData.status,
  );

  const submittedTimestamp =
    applicationData.submittedAt ??
    applicationData.createdAt;

  const timeline: VerificationTimelineEntry[] = [
    {
      id: `${applicationId}-submitted`,
      title: "Application submitted",
      description:
        "The provider submitted the verification application.",
      status: "completed",
      timestamp: getDate(submittedTimestamp)
        ? formatDateTime(submittedTimestamp)
        : null,
      adminName: null,
    },
  ];

  timeline.push({
    id: `${applicationId}-review`,
    title: "Initial review",
    description:
      status === "pending"
        ? "Waiting for an administrator to begin reviewing the application."
        : "The application has been reviewed.",
    status:
      status === "pending"
        ? "pending"
        : status === "under_review"
          ? "in_progress"
          : "completed",
    timestamp:
      status !== "pending" &&
      getDate(applicationData.reviewedAt)
        ? formatDateTime(applicationData.reviewedAt)
        : null,
    adminName: getNullableString(
      applicationData.reviewedByName,
    ),
  });

  timeline.push({
    id: `${applicationId}-decision`,
    title: "Approval or rejection",
    description:
      status === "approved"
        ? "The application was approved."
        : status === "rejected"
          ? "The application was rejected."
          : "A final decision has not been recorded.",
    status:
      status === "approved"
        ? "completed"
        : status === "rejected"
          ? "failed"
          : "pending",
    timestamp:
      (status === "approved" ||
        status === "rejected") &&
      getDate(applicationData.reviewedAt)
        ? formatDateTime(applicationData.reviewedAt)
        : null,
    adminName: getNullableString(
      applicationData.reviewedByName,
    ),
  });

  return timeline;
}

async function loadNestedVerificationData(
  application: QueryDocumentSnapshot<DocumentData>,
  policy: ReturnType<typeof resolveVerificationDocumentPolicy>,
) {
  const [documentsSnapshot, timelineSnapshot, activitiesSnapshot] =
    await Promise.all([
      application.ref
        .collection("documents")
        .orderBy("createdAt", "asc")
        .get()
        .catch(() =>
          application.ref.collection("documents").get(),
        ),

      application.ref
        .collection("timeline")
        .orderBy("createdAt", "asc")
        .get()
        .catch(() =>
          application.ref.collection("timeline").get(),
        ),

      application.ref
        .collection("activities")
        .orderBy("createdAt", "desc")
        .limit(20)
        .get()
        .catch(() =>
          application.ref
            .collection("activities")
            .limit(20)
            .get(),
        ),
    ]);

  return {
    documents: documentsSnapshot.docs.map((document) => mapDocument(document, policy)),
    timeline: timelineSnapshot.docs.map(mapTimelineEntry),
    activities: activitiesSnapshot.docs.map(mapActivity),
  };
}

function documentData(
  snapshot: DocumentSnapshot<DocumentData> | undefined,
): DocumentData {
  return snapshot?.exists
    ? snapshot.data() ?? {}
    : {};
}

export async function getProviderVerificationQueue(
  filters: ProviderVerificationQueueFilters,
): Promise<ProviderVerificationQueuePage> {
  await requireAdmin();

  let baseQuery: Query<DocumentData> = adminDb
    .collection("providerVerifications");
  baseQuery = filters.status === "all"
    ? baseQuery.where("status", "in", queueStatuses)
    : baseQuery.where("status", "==", filters.status);

  const searchToken = normalizeSearchToken(filters.search);
  // Stored prefixes begin at two characters. One character is not a token,
  // and scanning a fixed 200-row window would omit later matches.
  if (searchToken.length >= 2) {
    baseQuery = baseQuery.where("searchTokens", "array-contains", searchToken);
  }

  baseQuery = baseQuery
    .orderBy("createdAt", "desc")
    .orderBy(FieldPath.documentId(), "desc");

  const cursor = decodeQueueCursor(filters.cursor);
  if (filters.cursor && !cursor) {
    throw new Error("The verification queue cursor is invalid.");
  }

  let documents: QueryDocumentSnapshot<DocumentData>[] = [];
  let hasExtra = false;
  let totalCount: number | null = null;

  if (filters.serviceCategory === "all") {
    let query = baseQuery;
    if (cursor) {
      const values = [
        Timestamp.fromMillis(cursor.createdAtMillis),
        cursor.id,
      ] as const;
      query = filters.direction === "previous"
        ? query.endBefore(...values).limitToLast(verificationQueuePageSize + 1)
        : query.startAfter(...values).limit(verificationQueuePageSize + 1);
    } else {
      query = query.limit(verificationQueuePageSize + 1);
    }

    const [snapshot, counted] = await Promise.all([
      query.get(),
      countFirestoreQuery(baseQuery),
    ]);
    totalCount = counted;
    documents = [...snapshot.docs];
    hasExtra = documents.length > verificationQueuePageSize;
    if (hasExtra) {
      if (filters.direction === "previous") {
        documents = documents.slice(1);
      } else {
        documents = documents.slice(0, verificationQueuePageSize);
      }
    }
  } else {
    const [byCategories, byPrimary] = await Promise.all([
      adminDb
        .collection("providers")
        .where("serviceCategories", "array-contains", filters.serviceCategory)
        .get(),
      adminDb
        .collection("providers")
        .where("providerCategory", "==", filters.serviceCategory)
        .get(),
    ]);
    const matchingProviderIds = new Set<string>([
      ...byCategories.docs.map((doc) => doc.id),
      ...byPrimary.docs.map((doc) => doc.id),
    ]);

    if (matchingProviderIds.size === 0) {
      return {
        items: [],
        previousCursor: null,
        nextCursor: null,
        pageSize: verificationQueuePageSize,
        currentPage: 1,
        totalCount: 0,
        totalPages: 1,
      };
    }

    const batchSize = 50;
    const maxBatches = 10;
    let batchCursor = cursor;
    let collected: QueryDocumentSnapshot<DocumentData>[] = [];

    for (let batch = 0; batch < maxBatches; batch += 1) {
      let query = baseQuery;
      if (batchCursor) {
        const values = [
          Timestamp.fromMillis(batchCursor.createdAtMillis),
          batchCursor.id,
        ] as const;
        query = filters.direction === "previous"
          ? query.endBefore(...values).limitToLast(batchSize)
          : query.startAfter(...values).limit(batchSize);
      } else {
        query = query.limit(batchSize);
      }

      const snapshot = await query.get();
      if (snapshot.docs.length === 0) break;

      const batchMatches = snapshot.docs.filter((doc) =>
        matchingProviderIds.has(getString(doc.data().providerId)),
      );
      collected = filters.direction === "previous"
        ? [...batchMatches, ...collected]
        : [...collected, ...batchMatches];

      if (collected.length > verificationQueuePageSize || snapshot.docs.length < batchSize) {
        break;
      }

      const edgeDoc = filters.direction === "previous"
        ? snapshot.docs[0]
        : snapshot.docs.at(-1);
      if (!edgeDoc) break;
      const edgeCreatedAt = getDate(edgeDoc.data().createdAt);
      batchCursor = {
        createdAtMillis: edgeCreatedAt?.getTime() ?? 0,
        id: edgeDoc.id,
      };
    }

    hasExtra = collected.length > verificationQueuePageSize;
    if (hasExtra) {
      documents = filters.direction === "previous"
        ? collected.slice(collected.length - verificationQueuePageSize)
        : collected.slice(0, verificationQueuePageSize);
    } else {
      documents = collected;
    }

    if (!cursor && !hasExtra) {
      totalCount = collected.length;
    } else if (typeof (baseQuery as {select?: unknown}).select === "function") {
      try {
        const countScan = await baseQuery.select("providerId").limit(500).get();
        if (countScan.docs.length < 500) {
          totalCount = countScan.docs.filter((doc) =>
            matchingProviderIds.has(getString(doc.data().providerId)),
          ).length;
        }
      } catch {
        totalCount = null;
      }
    }
  }

  const providerIds = [...new Set(documents.map((document) =>
    getString(document.data().providerId)
  ).filter(Boolean))];
  const providerSnapshots = providerIds.length > 0
    ? await adminDb.getAll(...providerIds.map((providerId) =>
        adminDb.collection("providers").doc(providerId)
      ))
    : [];
  const providersById = new Map(providerSnapshots.map((provider) => [
    provider.id,
    documentData(provider),
  ]));
  const ownerIds = [...new Set(documents.map((document) => {
    const data = document.data();
    const provider = providersById.get(getString(data.providerId));
    return getString(data.ownerId ?? provider?.ownerId);
  }).filter(Boolean))];
  const ownerSnapshots = ownerIds.length > 0
    ? await adminDb.getAll(...ownerIds.map((ownerId) =>
        adminDb.collection("users").doc(ownerId)
      ))
    : [];
  const ownersById = new Map(ownerSnapshots.map((owner) => [
    owner.id,
    documentData(owner),
  ]));

  // Tax verification is independent of business approval.
  // Fetch only the tax profiles for providers on this queue page.
  const taxSnapshots = providerIds.length > 0
    ? await adminDb.getAll(...providerIds.map((providerId) =>
        adminDb.collection("providerTaxProfiles").doc(providerId)
      ))
    : [];

  const taxByProviderId = new Map(taxSnapshots.map((snapshot) => {
    const providerId = snapshot.id;
    const provider = providersById.get(providerId) ?? {};

    const application = documents.find(
      (document) => getString(document.data().providerId) === providerId
    );

    const ownerId = getString(
      application?.data().ownerId ?? provider.ownerId
    );

    const profile = ownerId
      ? mapProviderTaxProfileReview(snapshot, providerId, ownerId)
      : null;

    const queueTaxStatus =
      profile?.verificationStatus === "verified" && profile.pendingUpdate
        ? "update_pending"
        : (profile?.verificationStatus ?? "not_submitted");

    return [
      providerId,
      queueTaxStatus,
    ] as const;
  }));

  const items: ProviderVerificationQueueItem[] = documents.map((document) => {
    const data = document.data();
    const providerId = getString(data.providerId);
    const provider = providersById.get(providerId) ?? {};
    const ownerId = getString(data.ownerId ?? provider.ownerId);
    const owner = ownersById.get(ownerId) ?? {};
    const ownerName = getString(data.ownerName) || [
      getString(data.ownerFirstName ?? owner.firstName),
      getString(data.ownerLastName ?? owner.lastName),
    ].filter(Boolean).join(" ") || "Unnamed owner";
    const providerCategories = stringList(
      provider.serviceCategories ?? data.serviceCategories,
    );
    const primaryCategory = getString(
      provider.providerCategory ?? data.providerCategory,
    );
    const serviceCategories = providerCategories.length > 0
      ? providerCategories
      : primaryCategory
        ? [primaryCategory]
        : [];
    const rowStatus = queueStatus(data.status);
    return {
      id: document.id,
      providerId,
      businessName: getString(
        data.businessName ?? provider.businessName,
        "Unnamed provider",
      ),
      ownerName,
      email: getString(
        data.businessEmail ?? provider.businessEmail ?? owner.email,
        "Not provided",
      ),
      serviceCategories,
      submittedAt:
        rowStatus === "draft" && !data.submittedAt
          ? "Not submitted"
          : formatDate(data.submittedAt ?? data.createdAt),
      status: rowStatus,
      taxVerificationStatus: taxByProviderId.get(providerId) ?? "not_submitted",
      ...(rowStatus === "draft"
        ? {
            draftOrigin: "verification" as const,
            draftProgressLabel: "Documents & review",
          }
        : {}),
    };
  });

  const onboardingDraftEntries =
    !filters.cursor && (filters.status === "all" || filters.status === "draft")
      ? await loadOnboardingDraftQueueItems(filters)
      : [];

  let combinedItems = items;
  let combinedTotalCount = totalCount;

  if (onboardingDraftEntries.length > 0) {
    const verificationWithMillis = items.map((item, index) => {
      const doc = documents[index];
      const date = doc ? getDate(doc.data().createdAt) : null;
      return {item, sortMillis: date?.getTime() ?? 0};
    });
    const merged = [...onboardingDraftEntries, ...verificationWithMillis].sort(
      (left, right) => right.sortMillis - left.sortMillis,
    );
    combinedItems = merged.map((entry) => entry.item);
    if (combinedTotalCount !== null) {
      combinedTotalCount += onboardingDraftEntries.length;
    }
  }

  const first = documents[0];
  const last = documents.at(-1);
  const hasPrevious = Boolean(
    first && (
      filters.direction === "previous"
        ? hasExtra
        : filters.cursor != null
    ),
  );
  const hasNext = Boolean(
    last && (
      filters.direction === "previous" ? filters.cursor != null : hasExtra
    ),
  );
  const currentPage = !hasPrevious
    ? 1
    : cursor?.page ?? (filters.direction === "previous" ? 1 : 2);
  return {
    items: combinedItems,
    previousCursor: hasPrevious && first
      ? encodeQueueCursor(first, Math.max(1, currentPage - 1))
      : null,
    nextCursor: hasNext && last
      ? encodeQueueCursor(last, currentPage + 1)
      : null,
    pageSize: verificationQueuePageSize,
    currentPage,
    totalCount: combinedTotalCount,
    totalPages: computeTotalPages(combinedTotalCount, verificationQueuePageSize),
  };
}

export async function getProviderVerificationQueueSummary(): Promise<
  ProviderVerificationQueueSummary
> {
  await requireAdmin();
  const now = new Date();
  const approvedTodayStart = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  ) - (8 * 60 * 60 * 1000));
  const collection = adminDb.collection("providerVerifications");
  const [
    draft,
    onboardingDrafts,
    submitted,
    underReview,
    resubmissionRequired,
    approved,
    approvedToday,
    rejected,
    suspended,
  ] = await Promise.all([
    collection.where("status", "==", "draft").count().get(),
    adminDb.collection("providerOnboardingDrafts").count().get(),
    collection.where("status", "==", "submitted").count().get(),
    collection.where("status", "==", "under_review").count().get(),
    collection
      .where("status", "==", "resubmission_required")
      .count()
      .get(),
    collection.where("status", "==", "approved").count().get(),
    collection
      .where("status", "==", "approved")
      .where("approvedAt", ">=", Timestamp.fromDate(approvedTodayStart))
      .count()
      .get(),
    collection.where("status", "==", "rejected").count().get(),
    collection.where("status", "==", "suspended").count().get(),
  ]);
  const totalDraftCount = draft.data().count + onboardingDrafts.data().count;
  const statusCounts = {
    draft: totalDraftCount,
    submitted: submitted.data().count,
    under_review: underReview.data().count,
    resubmission_required: resubmissionRequired.data().count,
    approved: approved.data().count,
    rejected: rejected.data().count,
    suspended: suspended.data().count,
  };
  return {
    draft: totalDraftCount,
    submitted: statusCounts.submitted,
    underReview: statusCounts.under_review,
    approvedToday: approvedToday.data().count,
    needsResubmission: statusCounts.resubmission_required,
    availableStatuses: queueStatuses.filter((status) => statusCounts[status] > 0),
  };
}

export async function getProviderVerificationReview(
  verificationId: string,
): Promise<ProviderVerificationReviewDetail | null> {
  await requireAdmin();
  if (!/^[A-Za-z0-9_-]{1,150}$/u.test(verificationId)) return null;

  if (verificationId.startsWith(ONBOARDING_DRAFT_ID_PREFIX)) {
    const ownerId = verificationId.slice(ONBOARDING_DRAFT_ID_PREFIX.length);
    if (!ownerId) return null;

    const [draftSnapshot, ownerSnapshot] = await Promise.all([
      adminDb.collection("providerOnboardingDrafts").doc(ownerId).get(),
      adminDb.collection("users").doc(ownerId).get(),
    ]);
    if (!draftSnapshot.exists) return null;

    const draftData = draftSnapshot.data() ?? {};
    const owner = ownerSnapshot.data() ?? {};
    const ownerName =
      [
        getString(draftData.ownerFirstName ?? owner.firstName),
        getString(draftData.ownerLastName ?? owner.lastName),
      ]
        .filter(Boolean)
        .join(" ") || "Unnamed owner";

    return {
      id: verificationId,
      providerId: `onboarding-draft-${ownerId}`,
      owner: {
        name: ownerName,
        email: getString(owner.email, "Not provided"),
        phone: getString(
          draftData.ownerPhone ?? owner.phoneNumber,
          "Not provided",
        ),
      },
      business: {
        name: getString(draftData.businessName, "Untitled draft"),
        email: getString(draftData.businessEmail ?? owner.email, "Not provided"),
        phone: getString(draftData.businessPhone, "Not provided"),
        description: getString(
          draftData.description,
          "No description provided.",
        ),
        serviceType: getString(draftData.providerServiceType, "Not configured"),
        address: getString(draftData.address, "Not provided"),
        city: getString(draftData.city, "Not provided"),
        province: getString(draftData.province, "Not provided"),
      },
      operations: {
        serviceCategories: stringList(draftData.serviceCategories),
        eventTypes: stringList(draftData.eventTypesSupported),
        serviceAreas: stringList(draftData.serviceAreas),
        maximumServiceDistance: numericLabel(
          draftData.maxServiceDistanceKm,
          "km",
        ),
        guestCapacity: rangeLabel(
          draftData.minGuestsPerEvent,
          draftData.maxGuestsPerEvent,
          "guests",
        ),
        eventsPerDay: "One event per day",
        staffCount: numericLabel(draftData.availableStaffCount, "staff"),
        equipmentCount: numericLabel(
          draftData.availableEquipmentCount,
          "equipment units",
        ),
        operatingDays: stringList(draftData.operatingDays),
        bookingLeadTime: numericLabel(draftData.bookingLeadTimeDays, "days"),
        unavailableDates: stringList(draftData.unavailableDates),
      },
      media: {
        logoUrl: cloudinaryProviderImageUrl(
          draftData.logoUrl,
          draftData.logoPublicId,
          ownerId,
          "logo",
        ),
        coverImageUrl: cloudinaryProviderImageUrl(
          draftData.coverImageUrl,
          draftData.coverPublicId,
          ownerId,
          "cover",
        ),
      },
      taxProfile: null,
      status: "draft",
      draftOrigin: "onboarding",
      draftProgressLabel: onboardingDraftStepLabel(draftData),
      submittedAt: "Not submitted",
      reviewedAt: "Not available",
      reviewedBy: null,
      remarks: null,
      rejectionReason: null,
      resubmissionReason: null,
      suspensionReason: null,
      termsPolicyVersion: getNullableString(owner.termsPolicyVersion),
      privacyPolicyVersion: getNullableString(owner.privacyPolicyVersion),
      documents: [],
      history: [],
    };
  }

  const verificationSnapshot = await adminDb
    .collection("providerVerifications")
    .doc(verificationId)
    .get();
  if (!verificationSnapshot.exists) return null;

  const verification = verificationSnapshot.data() ?? {};
  const providerId = getString(verification.providerId);
  const status = parseProviderVerificationStatusStrict(verification.status);
  if (!providerId || !status) return null;

  const providerSnapshot = await adminDb
    .collection("providers")
    .doc(providerId)
    .get();
  if (!providerSnapshot.exists) return null;
  const provider = providerSnapshot.data() ?? {};
  const ownerId = getString(provider.ownerId ?? verification.ownerId);
  if (
    !ownerId ||
    (verification.ownerId != null &&
      getString(verification.ownerId) !== ownerId)
  ) {
    return null;
  }

  const [
    ownerSnapshot,
    documentsSnapshot,
    historySnapshot,
    taxProfileSnapshot,
  ] = await Promise.all([
    adminDb
      .collection("users")
      .doc(ownerId)
      .get(),

    verificationSnapshot.ref
      .collection("documents")
      .limit(20)
      .get(),

    verificationSnapshot.ref
      .collection("history")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get(),

    adminDb
      .collection(
        "providerTaxProfiles",
      )
      .doc(providerId)
      .get(),
  ]);

  const owner =
    ownerSnapshot.data() ?? {};

  const taxProfile =
    mapProviderTaxProfileReview(
      taxProfileSnapshot,
      providerId,
      ownerId,
    );
  const policy = resolveVerificationDocumentPolicy(
    await getAdminBusinessDocumentTypes(),
    providerDocumentContext(provider),
  );
  const documents = documentsSnapshot.docs.map((document) => {
    const data = document.data();
    const fileSize = Number(data.fileSize);
    return {
      id: document.id,
      documentType: getString(data.documentType, document.id),
      title: getString(
        data.displayName ?? data.title,
        humanizeValue(getString(data.documentType, document.id)),
      ),
      fileName: getString(
        data.originalFileName ?? data.fileName,
        "Verification document",
      ),
      fileSize: Number.isFinite(fileSize) && fileSize > 0
        ? formatFileSize(fileSize)
        : "Size unavailable",
      contentType: getString(data.contentType, "Unknown type"),
      status: getString(data.status, "pending"),
      isRequired: policy.requiredAll.includes(getString(data.documentType, document.id)),
      requirementKind: verificationDocumentRequirement(
        getString(data.documentType, document.id), policy,
      ),
      reviewNote: getNullableString(
        data.rejectionReason ?? data.reviewNote,
      ),
      uploadedAt: formatDateTime(data.updatedAt ?? data.createdAt),
      viewPath:
        `/api/admin/provider-verifications/${verificationId}/documents/` +
        `${document.id}?disposition=inline`,
      downloadPath:
        `/api/admin/provider-verifications/${verificationId}/documents/` +
        `${document.id}?disposition=attachment`,
    };
  }).sort((left, right) =>
    Number(right.isRequired) - Number(left.isRequired) ||
    left.title.localeCompare(right.title)
  );

  const ownerName = [
    getString(provider.ownerFirstName ?? owner.firstName),
    getString(provider.ownerLastName ?? owner.lastName),
  ].filter(Boolean).join(" ") || getString(
    verification.ownerName,
    "Unnamed owner",
  );
  return {
    id: verificationId,
    providerId,
    owner: {
      name: ownerName,
      email: getString(
        provider.ownerEmail ?? owner.email,
        "Not provided",
      ),
      phone: getString(
        provider.ownerPhone ?? owner.phoneNumber,
        "Not provided",
      ),
    },
    business: {
      name: getString(provider.businessName, "Unnamed provider"),
      email: getString(provider.businessEmail, "Not provided"),
      phone: getString(provider.businessPhone, "Not provided"),
      description: getString(provider.description, "No description provided."),
      serviceType: getString(provider.providerServiceType, "Not configured"),
      address: getString(provider.address, "Not provided"),
      city: getString(provider.city, "Not provided"),
      province: getString(provider.province, "Not provided"),
    },
    operations: {
      serviceCategories: stringList(provider.serviceCategories),
      eventTypes: stringList(
        provider.eventTypesSupported ?? provider.supportedEventTypes,
      ),
      serviceAreas: stringList(
        provider.serviceAreas ?? provider.serviceCoverage,
      ),
      maximumServiceDistance: numericLabel(
        provider.maxServiceDistanceKm,
        "km",
      ),
      guestCapacity: rangeLabel(
        provider.minGuestsPerEvent,
        provider.maxGuestsPerEvent,
        "guests",
      ),
      eventsPerDay: "One event per day",
      staffCount: numericLabel(provider.availableStaffCount, "staff"),
      equipmentCount: numericLabel(
        provider.availableEquipmentCount,
        "equipment units",
      ),
      operatingDays: stringList(provider.operatingDays),
      bookingLeadTime: numericLabel(provider.bookingLeadTimeDays, "days"),
      unavailableDates: stringList(provider.unavailableDates),
    },
    media: {
      logoUrl: cloudinaryProviderImageUrl(
        provider.logoUrl,
        provider.logoPublicId,
        provider.ownerId,
        "logo",
      ),
      coverImageUrl: cloudinaryProviderImageUrl(
        provider.coverImageUrl,
        provider.coverPublicId,
        provider.ownerId,
        "cover",
      ),
    },

    taxProfile,

    status,
    ...(status === "draft"
      ? {
          draftOrigin: "verification" as const,
          draftProgressLabel: "Documents & review",
        }
      : {}),
    submittedAt:
      status === "draft" && !verification.submittedAt
        ? "Not submitted"
        : formatDateTime(
            verification.submittedAt ?? verification.createdAt,
          ),
    reviewedAt: formatDateTime(verification.reviewedAt),
    reviewedBy: getNullableString(
      verification.reviewedByName ??
        verification.reviewedByEmail ??
        verification.reviewedBy,
    ),
    remarks: getNullableString(verification.remarks),
    rejectionReason: getNullableString(verification.rejectionReason),
    resubmissionReason: getNullableString(verification.resubmissionReason),
    suspensionReason: getNullableString(verification.suspensionReason),
    termsPolicyVersion: getNullableString(verification.termsPolicyVersion),
    privacyPolicyVersion: getNullableString(verification.privacyPolicyVersion),
    documents,
    history: historySnapshot.docs.map((entry) => {
      const data = entry.data();
      return {
        id: entry.id,
        eventType: getString(data.eventType, "verification_updated"),
        fromStatus: getNullableString(data.fromStatus),
        toStatus: getNullableString(data.toStatus),
        remarks: getNullableString(data.remarks),
        documentType: getNullableString(data.documentType),
        documentStatus: getNullableString(data.documentStatus),
        actorRole: getString(data.actorRole, "system"),
        actorId: getString(data.actorId, "system"),
        auditLogId: getString(data.auditLogId, "Unavailable"),
        createdAt: formatDateTime(data.createdAt),
      };
    }),
  };
}

function mapProviderTaxProfileReview(
  snapshot:
    DocumentSnapshot<DocumentData>,
  providerId: string,
  ownerId: string,
): ProviderTaxProfileReviewDetail | null {
  if (!snapshot.exists) {
    return null;
  }

  const data =
    snapshot.data() ?? {};

  /*
   * A malformed or cross-linked tax record must
   * never be exposed inside another provider's
   * administrator review.
   */
  if (
    getString(data.providerId) !==
      providerId ||
    getString(data.ownerId) !==
      ownerId
  ) {
    return null;
  }

  const birRegisteredName =
    getString(
      data.birRegisteredName,
    );

  const tin =
    getString(data.tin);

  const taxType =
    parseTaxRegistrationStatus(
      data.taxType,
    );

  const verificationStatus =
    providerTaxReviewStatus(
      data.verificationStatus,
    );

  if (
    birRegisteredName.length < 2 ||
    birRegisteredName.length > 160 ||
    !/^\d{9,15}$/u.test(tin) ||
    !taxType ||
    !verificationStatus
  ) {
    return null;
  }

  return {
    birRegisteredName,
    tin,
    taxType,
    verificationStatus,

    submittedAt:
      formatDateTime(
        data.submittedAt,
      ),

    verifiedAt:
      formatDateTime(
        data.verifiedAt,
      ),

    rejectedAt:
      formatDateTime(
        data.rejectedAt,
      ),

    rejectionReason:
      getNullableString(
        data.rejectionReason,
      ),

    pendingUpdate:
      verificationStatus === "verified"
        ? mapPendingTaxProfileUpdate(data.pendingUpdate)
        : null,

    lastUpdateRejection:
      verificationStatus === "verified"
        ? mapTaxProfileUpdateRejection(data.lastUpdateRejection)
        : null,
  };
}

function mapPendingTaxProfileUpdate(
  value: unknown,
): NonNullable<ProviderTaxProfileReviewDetail["pendingUpdate"]> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const birRegisteredName = getString(record.birRegisteredName);
  const tin = getString(record.tin);
  const taxType = parseTaxRegistrationStatus(record.taxType);
  const reason = getString(record.reason);

  if (
    birRegisteredName.length < 2 ||
    birRegisteredName.length > 160 ||
    !/^\d{9,15}$/u.test(tin) ||
    !taxType ||
    reason.length < 10 ||
    reason.length > 500
  ) {
    return null;
  }

  return {
    birRegisteredName,
    tin,
    taxType,
    reason,
    submittedAt: formatDateTime(record.submittedAt),
  };
}

function mapTaxProfileUpdateRejection(
  value: unknown,
): NonNullable<ProviderTaxProfileReviewDetail["lastUpdateRejection"]> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const birRegisteredName = getString(record.birRegisteredName);
  const tin = getString(record.tin);
  const taxType = parseTaxRegistrationStatus(record.taxType);
  const reason = getString(record.reason);

  if (
    birRegisteredName.length < 2 ||
    birRegisteredName.length > 160 ||
    !/^\d{9,15}$/u.test(tin) ||
    !taxType ||
    reason.length === 0 ||
    reason.length > 1000
  ) {
    return null;
  }

  return {
    birRegisteredName,
    tin,
    taxType,
    reason,
    rejectedAt: formatDateTime(record.rejectedAt),
  };
}

function providerTaxReviewStatus(
  value: unknown,
):
ProviderTaxProfileReviewDetail[
  "verificationStatus"
] | null {
  if (
    value === "pending" ||
    value === "verified" ||
    value === "rejected"
  ) {
    return value;
  }

  return null;
}

function cloudinaryProviderImageUrl(
  urlValue: unknown,
  publicIdValue: unknown,
  ownerIdValue: unknown,
  mediaType: "logo" | "cover",
): string | null {
  const url =
    typeof urlValue === "string"
      ? urlValue.trim()
      : "";

  const publicId =
    typeof publicIdValue === "string"
      ? publicIdValue.trim()
      : "";

  const ownerId =
    typeof ownerIdValue === "string"
      ? ownerIdValue.trim()
      : "";

  if (
    !url ||
    !publicId ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(
      ownerId,
    )
  ) {
    return null;
  }

  const expectedPublicId = [
    "feasta",
    "providers",
    ownerId,
    "onboarding",
    mediaType,
  ].join("/");

  if (publicId !== expectedPublicId) {
    return null;
  }

  try {
    const parsed = new URL(url);

    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !==
        "res.cloudinary.com" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.port !== "" ||
      parsed.search !== "" ||
      parsed.hash !== "" ||
      !parsed.pathname.includes(
        "/image/upload/",
      ) ||
      !parsed.pathname.includes(
        `/${expectedPublicId}.`,
      ) ||
      !/\.(?:jpe?g|png|webp)$/iu.test(
        parsed.pathname,
      )
    ) {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

function stringList(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string =>
        typeof item === "string" && item.trim().length > 0
      ).map((item) => item.trim()).slice(0, 50)
    : [];
}

function humanizeValue(value: string): string {
  return value.split("_")
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`)
    .join(" ");
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function numericLabel(value: unknown, suffix: string): string {
  return typeof value === "number" && Number.isFinite(value)
    ? `${value} ${suffix}`
    : "Not configured";
}

function rangeLabel(
  minimum: unknown,
  maximum: unknown,
  suffix: string,
): string {
  return (
    typeof minimum === "number" &&
    Number.isFinite(minimum) &&
    typeof maximum === "number" &&
    Number.isFinite(maximum)
  ) ? `${minimum}–${maximum} ${suffix}` : "Not configured";
}

export async function getProviderVerificationApplications(): Promise<
  ProviderVerificationApplication[]
> {
  const applicationsSnapshot = await adminDb
    .collection("providerVerifications")
    .orderBy("createdAt", "desc")
    .limit(applicationLimit)
    .get()
    .catch(() =>
      adminDb
        .collection("providerVerifications")
        .limit(applicationLimit)
        .get(),
    );

  if (applicationsSnapshot.empty) {
    return [];
  }

  const providerIds = Array.from(
    new Set(
      applicationsSnapshot.docs
        .map((document) =>
          getString(document.data().providerId),
        )
        .filter(Boolean),
    ),
  );

  const providerSnapshots = providerIds.length
    ? await adminDb.getAll(
        ...providerIds.map((providerId) =>
          adminDb.collection("providers").doc(providerId),
        ),
      )
    : [];

  const providersById = new Map(
    providerSnapshots.map((snapshot) => [
      snapshot.id,
      documentData(snapshot),
    ]),
  );

  const ownerIds = Array.from(
    new Set(
      applicationsSnapshot.docs
        .map((document) => {
          const application = document.data();
          const provider = providersById.get(
            getString(application.providerId),
          );

          return getString(
            application.ownerId ??
              provider?.ownerId ??
              provider?.userId,
          );
        })
        .filter(Boolean),
    ),
  );

  const ownerSnapshots = ownerIds.length
    ? await adminDb.getAll(
        ...ownerIds.map((ownerId) =>
          adminDb.collection("users").doc(ownerId),
        ),
      )
    : [];

  const ownersById = new Map(
    ownerSnapshots.map((snapshot) => [
      snapshot.id,
      documentData(snapshot),
    ]),
  );

  const catalog = await getAdminBusinessDocumentTypes();
  const nestedData = await Promise.all(
    applicationsSnapshot.docs.map((document) => loadNestedVerificationData(
      document,
      resolveVerificationDocumentPolicy(catalog, providerDocumentContext(
        providersById.get(getString(document.data().providerId)) ?? {},
      )),
    )),
  );

  return applicationsSnapshot.docs.map(
    (document, index) => {
      const application = document.data();
      const providerId = getString(
        application.providerId,
      );

      const provider =
        providersById.get(providerId) ?? {};

      const ownerId = getString(
        application.ownerId ??
          provider.ownerId ??
          provider.userId,
      );

      const owner = ownersById.get(ownerId) ?? {};
      const nested = nestedData[index];

      const ownerName =
        getString(application.ownerName) ||
        [
          getString(owner.firstName),
          getString(owner.lastName),
        ]
          .filter(Boolean)
          .join(" ") ||
        "Unnamed owner";

      const location =
        getString(application.location) ||
        [
          getString(provider.city),
          getString(provider.province),
        ]
          .filter(Boolean)
          .join(", ") ||
        getString(provider.address, "Not provided");

      return {
        id: document.id,
        providerId,
        businessName: getString(
          application.businessName ??
            provider.businessName,
          "Unnamed provider",
        ),
        ownerName,
        email: getString(
          application.email ??
            provider.businessEmail ??
            owner.email,
          "Not provided",
        ),
        phone: getString(
          application.phone ??
            provider.businessPhone ??
            owner.phoneNumber,
          "Not provided",
        ),
        location,
        providerType: getString(
          application.providerType ??
            provider.providerServiceType ??
            provider.providerCategory,
          "Provider",
        ),
        businessSince: getString(
          application.businessSince ??
            provider.businessSince,
          formatDate(provider.createdAt),
        ),
        submittedAt: formatDate(
          application.submittedAt ??
            application.createdAt,
        ),
        status: mapApplicationStatus(
          application.status,
        ),
        documents: nested.documents,
        timeline:
          nested.timeline.length > 0
            ? nested.timeline
            : createFallbackTimeline(
                document.id,
                application,
              ),
        activities: nested.activities,
        adminNotes: getNullableString(
          application.adminNotes ??
            application.remarks,
        ),
        rejectionReason: getNullableString(
          application.rejectionReason,
        ),
        reviewedBy: getNullableString(
          application.reviewedByName ??
            application.reviewedBy,
        ),
        reviewedAt: getDate(application.reviewedAt)
          ? formatDateTime(application.reviewedAt)
          : null,
      };
    },
  );
}

type VerificationDecisionInput = {
  verificationId: string;
  providerId: string;
};

type RejectVerificationInput =
  VerificationDecisionInput & {
    reason: string;
  };

function validateDecisionIdentifiers({
  verificationId,
  providerId,
}: VerificationDecisionInput) {
  if (!verificationId.trim()) {
    throw new Error("Verification ID is required.");
  }

  if (!providerId.trim()) {
    throw new Error("Provider ID is required.");
  }
}

export async function approveProviderVerification({
  verificationId,
  providerId,
}: VerificationDecisionInput): Promise<void> {
  validateDecisionIdentifiers({
    verificationId,
    providerId,
  });

  const admin = await requireAdmin();

  const verificationRef = adminDb
    .collection("providerVerifications")
    .doc(verificationId);

  const providerRef = adminDb
    .collection("providers")
    .doc(providerId);

  const documentsQuery =
    verificationRef.collection("documents");

  const logRef = adminDb
    .collection("adminLogs")
    .doc();

  await adminDb.runTransaction(async (transaction) => {
    const verificationSnapshot =
      await transaction.get(verificationRef);

    const providerSnapshot =
      await transaction.get(providerRef);

    const documentsSnapshot =
      await transaction.get(documentsQuery);

    if (!verificationSnapshot.exists) {
      throw new Error(
        "The verification application no longer exists.",
      );
    }

    if (!providerSnapshot.exists) {
      throw new Error(
        "The associated provider no longer exists.",
      );
    }

    const verification =
      verificationSnapshot.data() ?? {};

    if (verification.providerId !== providerId) {
      throw new Error(
        "The verification application does not belong to this provider.",
      );
    }

    const currentStatus = getString(
      verification.status,
    );

    const allowedStatuses = [
      "submitted",
      "pending",
      "under_review",
    ];

    if (!allowedStatuses.includes(currentStatus)) {
      throw new Error(
        `Applications with status "${currentStatus}" cannot be approved.`,
      );
    }

    const requiredDocuments =
      documentsSnapshot.docs.filter(
        (document) =>
          document.data().isRequired !== false,
      );

    if (requiredDocuments.length === 0) {
      throw new Error(
        "At least one required document must be submitted before approval.",
      );
    }

    const unverifiedDocument =
      requiredDocuments.find((document) => {
        const status = getString(
          document.data().status,
        );

        return (
          status !== "verified" &&
          status !== "approved"
        );
      });

    if (unverifiedDocument) {
      const documentName = getString(
        unverifiedDocument.data().displayName ??
          unverifiedDocument.data().title,
        "A required document",
      );

      throw new Error(
        `${documentName} must be verified before approval.`,
      );
    }

    const now = FieldValue.serverTimestamp();

    await requirePublicationOpen(transaction);
    const writeAuthority = await prepareProviderEligibilityAdvance(
      transaction, providerRef, providerSnapshot.data() ?? {},
      {...providerSnapshot.data(), verificationStatus: "approved", isActive: true},
    );
    recordPublicationAdmission(transaction);
    writeAuthority();

    transaction.update(verificationRef, {
      status: "approved",
      reviewedAt: now,
      reviewedBy: admin.uid,
      approvedAt: now,
      rejectedAt: null,
      rejectionReason: null,
      updatedAt: now,
    });

    transaction.update(providerRef, {
      verificationStatus: "approved",
      isActive: true,
      updatedAt: now,
    });

    transaction.set(logRef, {
      action: "provider_verification_approved",
      actorId: admin.uid,
      actorName: admin.email ?? "Administrator",
      entity: "provider",
      entityId: providerId,
      details: {
        verificationId,
        previousStatus: currentStatus,
        newStatus: "approved",
      },
      createdAt: now,
    });
  });
}

export async function rejectProviderVerification({
  verificationId,
  providerId,
  reason,
}: RejectVerificationInput): Promise<void> {
  validateDecisionIdentifiers({
    verificationId,
    providerId,
  });

  const normalizedReason = reason.trim();

  if (normalizedReason.length < 10) {
    throw new Error(
      "Provide a rejection reason with at least 10 characters.",
    );
  }

  if (normalizedReason.length > 500) {
    throw new Error(
      "The rejection reason cannot exceed 500 characters.",
    );
  }

  const admin = await requireAdmin();

  const verificationRef = adminDb
    .collection("providerVerifications")
    .doc(verificationId);

  const providerRef = adminDb
    .collection("providers")
    .doc(providerId);

  const logRef = adminDb
    .collection("adminLogs")
    .doc();

  await adminDb.runTransaction(async (transaction) => {
    const verificationSnapshot =
      await transaction.get(verificationRef);

    const providerSnapshot =
      await transaction.get(providerRef);

    if (!verificationSnapshot.exists) {
      throw new Error(
        "The verification application no longer exists.",
      );
    }

    if (!providerSnapshot.exists) {
      throw new Error(
        "The associated provider no longer exists.",
      );
    }

    const verification =
      verificationSnapshot.data() ?? {};

    if (verification.providerId !== providerId) {
      throw new Error(
        "The verification application does not belong to this provider.",
      );
    }

    const currentStatus = getString(
      verification.status,
    );

    const allowedStatuses = [
      "submitted",
      "pending",
      "under_review",
    ];

    if (!allowedStatuses.includes(currentStatus)) {
      throw new Error(
        `Applications with status "${currentStatus}" cannot be rejected.`,
      );
    }

    const now = FieldValue.serverTimestamp();

    const writeAuthority = await prepareProviderEligibilityAdvance(
      transaction, providerRef, providerSnapshot.data() ?? {},
      {...providerSnapshot.data(), verificationStatus: "rejected", isActive: false},
    );
    writeAuthority();

    transaction.update(verificationRef, {
      status: "rejected",
      rejectionReason: normalizedReason,
      reviewedAt: now,
      reviewedBy: admin.uid,
      rejectedAt: now,
      approvedAt: null,
      updatedAt: now,
    });

    transaction.update(providerRef, {
      verificationStatus: "rejected",
      isActive: false,
      updatedAt: now,
    });

    transaction.set(logRef, {
      action: "provider_verification_rejected",
      actorId: admin.uid,
      actorName: admin.email ?? "Administrator",
      entity: "provider",
      entityId: providerId,
      details: {
        verificationId,
        previousStatus: currentStatus,
        newStatus: "rejected",
        reason: normalizedReason,
      },
      createdAt: now,
    });
  });
}
