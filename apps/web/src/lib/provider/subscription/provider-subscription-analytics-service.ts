import "server-only";

import {
  FieldPath,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import type {ProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

export type ProviderSubscriptionAnalytics = {
  available: boolean;
  level: "basic" | "detailed";
  requestCount: number;
  acceptedCount: number;
  paidOrCompletedCount: number;
  completedCount: number;
  conversionRate: number | null;
  totalEarningsInCentavos: number;
  topPackages: readonly {
    name: string;
    requestCount: number;
    paidCount: number;
  }[];
  earningsTrend: readonly {
    month: string;
    amountInCentavos: number;
  }[];
  bookingsTrend: readonly {
    month: string;
    requestCount: number;
    paidCount: number;
    completedCount: number;
  }[];
};

function requireProviderId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,160}$/u.test(value.trim())) {
    throw new Error("The provider account could not be loaded.");
  }
  return value.trim();
}

function manilaMonthKey(date: Date): string {
  const shifted = new Date(date.getTime() + MANILA_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function readTimestampDate(value: unknown): Date | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as {toDate: () => Date}).toDate === "function"
  ) {
    const parsed = (value as {toDate: () => Date}).toDate();
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  return null;
}

function safeNonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

function resolveEarningNetCentavos(data: DocumentData): number {
  if (data.status === "reversed") return 0;

  if (
    typeof data.earningAmountInCentavos === "number" &&
    Number.isSafeInteger(data.earningAmountInCentavos)
  ) {
    const reversed = safeNonNegativeInt(data.reversedAmountInCentavos);
    return Math.max(0, data.earningAmountInCentavos - reversed);
  }
  if (
    typeof data.netAmountInCentavos === "number" &&
    Number.isSafeInteger(data.netAmountInCentavos) &&
    data.netAmountInCentavos > 0
  ) {
    return data.netAmountInCentavos;
  }
  if (
    typeof data.amountInCentavos === "number" &&
    Number.isSafeInteger(data.amountInCentavos) &&
    data.amountInCentavos > 0
  ) {
    return data.amountInCentavos;
  }
  return 0;
}

export async function getProviderSubscriptionAnalytics(
  workspace: ProviderSubscriptionWorkspace,
): Promise<ProviderSubscriptionAnalytics> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const level = workspace.features.analyticsLevel;

  if (level !== "detailed") {
    return {
      available: false,
      level: "basic",
      requestCount: 0,
      acceptedCount: 0,
      paidOrCompletedCount: 0,
      completedCount: 0,
      conversionRate: null,
      totalEarningsInCentavos: 0,
      topPackages: [],
      earningsTrend: [],
      bookingsTrend: [],
    };
  }

  const documents: QueryDocumentSnapshot<DocumentData>[] = [];
  const base = adminDb
    .collection("providerRequests")
    .where("providerId", "==", providerId)
    .orderBy(FieldPath.documentId());
  let cursor: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    const page = await (cursor ? base.startAfter(cursor) : base).limit(500).get();
    documents.push(...page.docs);
    if (page.docs.length < 500) break;
    cursor = page.docs.at(-1);
  }

  let acceptedCount = 0;
  let paidOrCompletedCount = 0;
  let completedCount = 0;
  const packageStats = new Map<string, {requestCount: number; paidCount: number}>();
  const bookingMonthMap = new Map<
    string,
    {requestCount: number; paidCount: number; completedCount: number}
  >();

  for (const doc of documents) {
    const data = doc.data();
    const status = typeof data.status === "string" ? data.status : "";
    const isCompleted = status === "completed";
    const isPaidOrCompleted =
      status === "confirmed" ||
      status === "in_progress" ||
      status === "completed" ||
      status === "paid" ||
      data.paymentStatus === "paid" ||
      data.paymentStatus === "partially_refunded";
    // Any request that reached payment/completion must have passed acceptance.
    const isAccepted =
      status === "accepted" ||
      status === "awaiting_payment" ||
      status === "waiting_for_down_payment" ||
      status === "payment_processing" ||
      isPaidOrCompleted;

    if (isAccepted) acceptedCount += 1;
    if (isPaidOrCompleted) paidOrCompletedCount += 1;
    if (isCompleted) completedCount += 1;

    const packageName =
      (typeof data.packageName === "string" && data.packageName.trim()) ||
      (typeof data.serviceName === "string" && data.serviceName.trim()) ||
      "Untitled package";
    const currentPkg = packageStats.get(packageName) ?? {
      requestCount: 0,
      paidCount: 0,
    };
    currentPkg.requestCount += 1;
    if (isPaidOrCompleted) currentPkg.paidCount += 1;
    packageStats.set(packageName, currentPkg);

    const requestDate = readTimestampDate(
      data.createdAt ?? data.updatedAt ?? data.eventDate,
    );
    if (requestDate) {
      const key = manilaMonthKey(requestDate);
      const bucket = bookingMonthMap.get(key) ?? {
        requestCount: 0,
        paidCount: 0,
        completedCount: 0,
      };
      bucket.requestCount += 1;
      if (isPaidOrCompleted) bucket.paidCount += 1;
      if (isCompleted) bucket.completedCount += 1;
      bookingMonthMap.set(key, bucket);
    }
  }

  const topPackages = [...packageStats.entries()]
    .map(([name, counts]) => ({
      name,
      requestCount: counts.requestCount,
      paidCount: counts.paidCount,
    }))
    .sort(
      (left, right) =>
        right.requestCount - left.requestCount ||
        right.paidCount - left.paidCount ||
        left.name.localeCompare(right.name),
    )
    .slice(0, 6);

  const earningsSnap = await adminDb
    .collection("providerEarnings")
    .where("providerId", "==", providerId)
    .limit(500)
    .get();

  const trendMap = new Map<string, number>();
  let totalEarningsInCentavos = 0;

  for (const doc of earningsSnap.docs) {
    const data = doc.data();
    const amount = resolveEarningNetCentavos(data);
    if (amount <= 0) continue;

    totalEarningsInCentavos += amount;

    const at = readTimestampDate(
      data.createdAt ?? data.earnedAt ?? data.updatedAt,
    );
    if (!at) continue;
    const key = manilaMonthKey(at);
    trendMap.set(key, (trendMap.get(key) ?? 0) + amount);
  }

  const earningsTrend = [...trendMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-6)
    .map(([month, amountInCentavos]) => ({month, amountInCentavos}));

  const bookingsTrend = [...bookingMonthMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-6)
    .map(([month, counts]) => ({month, ...counts}));

  const requestCount = documents.length;
  const conversionRate =
    requestCount > 0
      ? Math.round((paidOrCompletedCount / requestCount) * 1000) / 10
      : null;

  return {
    available: true,
    level: "detailed",
    requestCount,
    acceptedCount,
    paidOrCompletedCount,
    completedCount,
    conversionRate,
    totalEarningsInCentavos,
    topPackages,
    earningsTrend,
    bookingsTrend,
  };
}
