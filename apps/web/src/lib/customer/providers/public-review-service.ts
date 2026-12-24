import "server-only";

import {FieldPath, Timestamp, type DocumentData, type DocumentSnapshot} from "firebase-admin/firestore";
import {adminDb} from "@/lib/firebase/admin";
import {loadReviewRelations, mapProviderReview} from "@/lib/provider/reviews/provider-review-service";
import {normalizePublicProvider} from "./provider-normalization";
import {isPublicProviderId} from "./provider-route-policy";
import type {PublicReview, PublicReviewPage} from "./public-review-types";

const PAGE_SIZE = 5;
const PUBLIC_REVIEWER_FALLBACK_NAME = "Verified customer";
const GENERIC_REVIEWER_NAMES = new Set([
  "customer",
  "feasta customer",
  "verified customer",
  "user",
  "guest",
]);
type Cursor = {providerId: string; id: string; seconds: number; nanoseconds: number};

export function decodePublicReviewCursor(value: string, providerId: string): Cursor {
  try {
    if (value.length > 1000 || !/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error();
    const cursor = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Cursor;
    if (cursor.providerId !== providerId || typeof cursor.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,160}$/u.test(cursor.id) ||
      !Number.isSafeInteger(cursor.seconds) || !Number.isSafeInteger(cursor.nanoseconds) ||
      cursor.nanoseconds < 0 || cursor.nanoseconds > 999999999) throw new Error();
    new Timestamp(cursor.seconds, cursor.nanoseconds);
    return cursor;
  } catch {
    throw new Error("Invalid review cursor.");
  }
}

export async function getPublicReviewPage(providerId: string, cursorValue?: string): Promise<PublicReviewPage | null> {
  if (!isPublicProviderId(providerId)) return null;
  const cursor = cursorValue ? decodePublicReviewCursor(cursorValue, providerId) : null;
  const providerSnapshot = await adminDb.collection("providers").doc(providerId).get();
  const data = providerSnapshot.data() ?? {};
  if (!providerSnapshot.exists || typeof data.ownerId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(data.ownerId)) return null;
  const owner = await adminDb.collection("users").doc(data.ownerId).get();
  if (!normalizePublicProvider(providerId, data, owner.exists ? owner.data() ?? {} : {})) return null;

  // Matches the existing providerId/isDeleted/createdAt/__name__ index.
  // Scan only five candidates per request; excluded candidates still advance the cursor.
  let query = adminDb.collection("reviews")
    .where("providerId", "==", providerId)
    .where("isDeleted", "==", false)
    .orderBy("createdAt", "desc").orderBy(FieldPath.documentId(), "desc");
  if (cursor) query = query.startAfter(new Timestamp(cursor.seconds, cursor.nanoseconds), cursor.id);
  const snapshot = await query.limit(PAGE_SIZE + 1).get();
  const candidates = snapshot.docs.slice(0, PAGE_SIZE);
  const published = candidates.filter((document) => {
    const review = document.data();
    return review.providerId === providerId && review.moderationStatus === "published" &&
      review.isVisible === true && review.isDeleted === false && Object.hasOwn(review, "providerRequestId");
  });
  const relations = await loadReviewRelations(published, providerId, true);
  const verifiedEntries = published.flatMap((document) => {
    const mapped = mapProviderReview(document, providerId, relations);
    return mapped ? [{document, mapped}] : [];
  });

  const fallbackCustomerIds = new Set<string>();
  for (const {document} of verifiedEntries) {
    const customerId = documentId(document.data().customerId);
    if (!customerId) continue;
    const userSnapshot = relations.users.get(customerId);
    const userData = userSnapshot?.exists ? userSnapshot.data() ?? {} : null;
    if (userData && userData.isDeleted === true) continue;
    const activeUser = userData && userData.role === "customer" ? userData : null;
    if (!activeUser || !publicPersonName(activeUser) || !safePublicReviewerAvatarUrl(activeUser.profileImageUrl)) {
      fallbackCustomerIds.add(customerId);
    }
  }
  const customerProfiles = await loadCustomerProfiles(fallbackCustomerIds);

  const reviews: PublicReview[] = verifiedEntries.map(({document, mapped}) => {
    const rawReview = document.data();
    const customerId = documentId(rawReview.customerId);
    const profile = resolvePublicReviewerProfile({
      customerId,
      reviewData: rawReview,
      userSnapshot: customerId ? relations.users.get(customerId) : undefined,
      customerSnapshot: customerId ? customerProfiles.get(customerId) : undefined,
      providerRequestData: relationData(relations.providerRequests, rawReview.providerRequestId),
      mainEventData: relationData(relations.mainEvents, rawReview.mainEventId),
    });
    return {
      id: mapped.id,
      rating: mapped.rating,
      comment: mapped.comment,
      createdAt: mapped.createdAt,
      providerReply: mapped.providerReply,
      reviewerName: profile.reviewerName,
      reviewerAvatarUrl: profile.reviewerAvatarUrl,
    };
  });
  const last = candidates.at(-1);
  const timestamp: unknown = last?.data().createdAt;
  const nextCursor = snapshot.docs.length > PAGE_SIZE && last && timestamp instanceof Timestamp
    ? Buffer.from(JSON.stringify({providerId, id: last.id, seconds: timestamp.seconds,
      nanoseconds: timestamp.nanoseconds} satisfies Cursor)).toString("base64url") : null;
  return {reviews, nextCursor};
}

export function safePublicReviewerAvatarUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.port !== ""
    ) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    const trusted =
      host === "firebasestorage.googleapis.com" ||
      host === "storage.googleapis.com" ||
      host === "res.cloudinary.com" ||
      host === "lh3.googleusercontent.com" ||
      /^[a-z0-9-]+\.googleusercontent\.com$/u.test(host);
    return trusted ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function loadCustomerProfiles(
  customerIds: ReadonlySet<string>,
): Promise<Map<string, DocumentSnapshot<DocumentData>>> {
  if (customerIds.size === 0) return new Map();
  const snapshots = await adminDb.getAll(
    ...[...customerIds].map((customerId) =>
      adminDb.collection("customers").doc(customerId),
    ),
  );
  return new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
}

function resolvePublicReviewerProfile(input: {
  customerId: string | null;
  reviewData: DocumentData;
  userSnapshot?: DocumentSnapshot<DocumentData>;
  customerSnapshot?: DocumentSnapshot<DocumentData>;
  providerRequestData: DocumentData | null;
  mainEventData: DocumentData | null;
}): {reviewerName: string; reviewerAvatarUrl: string | null} {
  const userData = input.userSnapshot?.exists ? input.userSnapshot.data() ?? null : null;
  if (userData && userData.isDeleted === true) {
    return {reviewerName: PUBLIC_REVIEWER_FALLBACK_NAME, reviewerAvatarUrl: null};
  }
  const activeUser = userData && userData.role === "customer" ? userData : null;
  const customerData = input.customerSnapshot?.exists ? input.customerSnapshot.data() ?? null : null;
  const activeCustomer = customerData && customerData.isDeleted !== true ? customerData : null;

  const reviewerName =
    publicPersonName(activeUser) ??
    publicPersonName(activeCustomer) ??
    publicPersonName(input.reviewData) ??
    publicPersonName(input.providerRequestData) ??
    publicPersonName(input.mainEventData) ??
    PUBLIC_REVIEWER_FALLBACK_NAME;

  const reviewerAvatarUrl =
    safePublicReviewerAvatarUrl(activeUser?.profileImageUrl) ??
    safePublicReviewerAvatarUrl(activeCustomer?.profileImageUrl) ??
    null;

  return {reviewerName, reviewerAvatarUrl};
}

function publicPersonName(data: DocumentData | null | undefined): string | null {
  if (!data) return null;
  const first = safeNamePart(data.firstName ?? data.customerFirstName, 80);
  const last = safeNamePart(data.lastName ?? data.customerLastName, 80);
  const combined = [first, last].filter(Boolean).join(" ").trim();
  const candidate = combined || safeNamePart(data.displayName, 120);
  if (!candidate) return null;
  if (candidate.includes("@")) return null;
  if (GENERIC_REVIEWER_NAMES.has(candidate.toLowerCase())) return null;
  return candidate.slice(0, 120);
}

function safeNamePart(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/gu, " ");
  return normalized && normalized.length <= maxLength ? normalized : null;
}

function documentId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9_-]{1,160}$/u.test(trimmed) ? trimmed : null;
}

function relationData(
  map: ReadonlyMap<string, DocumentSnapshot<DocumentData>>,
  rawId: unknown,
): DocumentData | null {
  const id = documentId(rawId);
  if (!id) return null;
  const snapshot = map.get(id);
  return snapshot?.exists ? snapshot.data() ?? null : null;
}
