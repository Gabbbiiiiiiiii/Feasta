import "server-only";

import {FIRESTORE_COLLECTIONS} from "@feasta/shared-types";
import {
  FieldPath,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {getServiceCategoryOptions} from "@/lib/service-categories/service-category-service";

import {adminDb} from "@/lib/firebase/admin";
import {countFirestoreQuery} from "@/lib/firebase/count-query";
import {computeTotalPages} from "@/lib/pagination";

import {normalizePublicProvider} from "./provider-normalization";
import {normalizedSearchToken} from "./provider-query";
import type {
  ProviderCursor,
  ProviderDiscoveryFilters,
  ProviderDiscoveryPage,
} from "./provider-types";

export const PROVIDER_PAGE_SIZE = 12;
export const PROVIDER_READ_LIMIT = PROVIDER_PAGE_SIZE + 1;

export async function getPublicProviderPage(
  filters: ProviderDiscoveryFilters,
  pageSize = PROVIDER_PAGE_SIZE,
): Promise<ProviderDiscoveryPage> {
  const safePageSize = Math.min(Math.max(Math.trunc(pageSize), 1), PROVIDER_PAGE_SIZE);
  const cursor = decodeProviderCursor(filters.cursor);
  // Validate against the managed catalog, not just the category code syntax.
  const requestedCategories = filters.categories?.length
    ? [...new Set(filters.categories)]
    : filters.category !== "all" ? [filters.category] : [];
  const catalog = requestedCategories.length ? await getServiceCategoryOptions() : [];
  const categories = requestedCategories.filter((code) =>
    catalog.some((option) => option.code === code && option.status === "active"),
  );
  if (requestedCategories.length && (!categories.length || requestedCategories.length > 30)) {
    return {
      providers: [],
      previousCursor: null,
      nextCursor: null,
      pageSize: safePageSize,
      currentPage: 1,
      totalCount: 0,
      totalPages: 1,
    };
  }
  // Ten categories keep even the full search + service query within Firestore's
  // 100 DNF filter/order terms. At most three bounded reads use existing indexes.
  const groups: string[][] = [];
  for (let offset = 0; offset < categories.length; offset += 10) {
    groups.push(categories.slice(offset, offset + 10));
  }
  if (!groups.length) groups.push([]);
  const groupResults = await Promise.all(groups.map(async (categoryGroup) => {
    let query: Query<DocumentData> = adminDb
      .collection(FIRESTORE_COLLECTIONS.providers)
      .where("verificationStatus", "==", "approved")
      .where("publiclyVisible", "==", true)
      .where("isActive", "==", true)
      .where("isSuspended", "==", false)
      .where("isDeleted", "==", false);

    if (filters.serviceType !== "all") {
      query = query.where("providerServiceType", "==", filters.serviceType);
    }
    if (categoryGroup.length > 1) {
      query = query.where(
        "providerCategory",
        "in",
        categoryGroup,
      );
    } else if (categoryGroup.length === 1) {
      query = query.where("providerCategory", "==", categoryGroup[0]);
    }
    const searchToken = normalizedSearchToken(filters.search);
    // Prefix tokens are stored from two characters upward. A one-character
    // array-contains query cannot match "bagong", and a 200-document sample
    // would drop later matches, so text search starts at two characters.
    if (searchToken.length >= 2) {
      query = query.where("searchTokens", "array-contains", searchToken);
    }

    query = query
      .orderBy("favoriteCount", "desc")
      .orderBy(FieldPath.documentId(), "desc");

    const countQuery = query;

    if (cursor) {
      query = cursor.direction === "previous"
        ? query
          .endBefore(cursor.favoriteCount, cursor.providerId)
          .limitToLast(safePageSize + 1)
        : query
          .startAfter(cursor.favoriteCount, cursor.providerId)
          .limit(safePageSize + 1);
    } else {
      query = query.limit(safePageSize + 1);
    }

    const [snapshot, count] = await Promise.all([
      query.get(),
      countFirestoreQuery(countQuery),
    ]);
    return {snapshot, count};
  }));
  const snapshots = groupResults.map((result) => result.snapshot);
  const groupCounts = groupResults.map((result) => result.count);
  const totalCount = groupCounts.every((count): count is number => count !== null)
    ? groupCounts.reduce((sum, count) => sum + count, 0)
    : null;
  const documents = [...new Map(snapshots.flatMap((snapshot) =>
    snapshot.docs.map((document) => [document.id, document] as const),
  )).values()].sort((left, right) =>
    nonnegativeNumber(right.data().subscriptionDiscoveryBoost) -
      nonnegativeNumber(left.data().subscriptionDiscoveryBoost) ||
    nonnegativeNumber(right.data().favoriteCount) - nonnegativeNumber(left.data().favoriteCount) ||
    Buffer.compare(Buffer.from(right.id), Buffer.from(left.id)),
  );
  const rawDocuments = cursor?.direction === "previous"
    ? documents.slice(-(safePageSize + 1))
    : documents.slice(0, safePageSize + 1);
  const hasDirectionalExtra = rawDocuments.length > safePageSize;
  const pageDocuments = cursor?.direction === "previous"
    ? rawDocuments.slice(hasDirectionalExtra ? 1 : 0)
    : rawDocuments.slice(0, safePageSize);
  const ownerIds = [...new Set(pageDocuments
    .map((document) => stringValue(document.data().ownerId))
    .filter((value): value is string => value !== null))];
  const ownerSnapshots = ownerIds.length > 0
    ? await adminDb.getAll(...ownerIds.map((ownerId) =>
      adminDb.collection(FIRESTORE_COLLECTIONS.users).doc(ownerId)
    ))
    : [];
  const owners = new Map(ownerSnapshots.map((owner) => [
    owner.id,
    owner.exists ? owner.data() ?? {} : {},
  ]));
  const providers = pageDocuments.flatMap((document) => {
    const data = document.data();
    const ownerId = stringValue(data.ownerId);
    const provider = normalizePublicProvider(
      document.id,
      data,
      ownerId ? owners.get(ownerId) ?? {} : {},
    );
    return provider ? [provider] : [];
  });

  const firstDocument = pageDocuments[0] ?? null;
  const lastDocument = pageDocuments.at(-1) ?? null;
  const hasPrevious = cursor?.direction === "next"
    ? true
    : cursor?.direction === "previous" && hasDirectionalExtra;
  const hasNext = cursor?.direction === "previous"
    ? true
    : hasDirectionalExtra;
  const currentPage = !hasPrevious
    ? 1
    : cursor?.page ?? (cursor?.direction === "previous" ? 1 : 2);

  return {
    providers,
    previousCursor: hasPrevious && firstDocument
      ? encodeDocumentCursor("previous", firstDocument, Math.max(1, currentPage - 1))
      : null,
    nextCursor: hasNext && lastDocument
      ? encodeDocumentCursor("next", lastDocument, currentPage + 1)
      : null,
    pageSize: safePageSize,
    currentPage,
    totalCount,
    totalPages: computeTotalPages(totalCount, safePageSize),
  };
}

function encodeDocumentCursor(
  direction: ProviderCursor["direction"],
  document: QueryDocumentSnapshot<DocumentData>,
  page?: number,
): string {
  return Buffer.from(JSON.stringify({
    direction,
    favoriteCount: nonnegativeNumber(document.data().favoriteCount),
    providerId: document.id,
    ...(typeof page === "number" && Number.isSafeInteger(page) && page >= 1
      ? {page}
      : {}),
  } satisfies ProviderCursor), "utf8").toString("base64url");
}

function decodeProviderCursor(value: string | null): ProviderCursor | null {
  if (!value) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<ProviderCursor>;
    if (
      (decoded.direction !== "next" && decoded.direction !== "previous") ||
      typeof decoded.favoriteCount !== "number" ||
      !Number.isFinite(decoded.favoriteCount) ||
      decoded.favoriteCount < 0 ||
      typeof decoded.providerId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(decoded.providerId)
    ) return null;
    const page = typeof decoded.page === "number" &&
      Number.isSafeInteger(decoded.page) &&
      decoded.page >= 1
      ? decoded.page
      : undefined;
    return {
      direction: decoded.direction,
      favoriteCount: decoded.favoriteCount,
      providerId: decoded.providerId,
      ...(page !== undefined ? {page} : {}),
    };
  } catch {
    return null;
  }
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim().slice(0, 128)
    : null;
}

function nonnegativeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}
