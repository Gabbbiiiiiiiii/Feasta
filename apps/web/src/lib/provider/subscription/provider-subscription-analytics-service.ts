import "server-only";

import {
  FieldPath,
  type DocumentData,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import type {ProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

export type ProviderSubscriptionAnalytics = {
  available: boolean;
  level: "basic" | "detailed";
  requestCount: number;
  acceptedCount: number;
  paidOrCompletedCount: number;
  conversionRate: number | null;
  topPackages: readonly {
    name: string;
    requestCount: number;
  }[];
  earningsTrend: readonly {
    month: string;
    amountInCentavos: number;
  }[];
};

function requireProviderId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,160}$/u.test(value.trim())) {
    throw new Error("The provider account could not be loaded.");
  }
  return value.trim();
}

function monthKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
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
      conversionRate: null,
      topPackages: [],
      earningsTrend: [],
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
  const packageCounts = new Map<string, number>();

  for (const doc of documents) {
    const data = doc.data();
    const status = typeof data.status === "string" ? data.status : "";
    if (
      status === "accepted" ||
      status === "awaiting_payment" ||
      status === "confirmed" ||
      status === "completed" ||
      status === "paid"
    ) {
      acceptedCount += 1;
    }
    if (
      status === "confirmed" ||
      status === "completed" ||
      status === "paid" ||
      data.paymentStatus === "paid" ||
      data.paymentStatus === "partially_refunded"
    ) {
      paidOrCompletedCount += 1;
    }
    const packageName =
      (typeof data.packageName === "string" && data.packageName.trim()) ||
      (typeof data.serviceName === "string" && data.serviceName.trim()) ||
      "Untitled package";
    packageCounts.set(packageName, (packageCounts.get(packageName) ?? 0) + 1);
  }

  const topPackages = [...packageCounts.entries()]
    .map(([name, requestCount]) => ({name, requestCount}))
    .sort((left, right) => right.requestCount - left.requestCount || left.name.localeCompare(right.name))
    .slice(0, 5);

  const earningsSnap = await adminDb
    .collection("providerEarnings")
    .where("providerId", "==", providerId)
    .limit(500)
    .get();

  const trendMap = new Map<string, number>();
  for (const doc of earningsSnap.docs) {
    const data = doc.data();
    const amount =
      typeof data.netAmountInCentavos === "number"
        ? data.netAmountInCentavos
        : typeof data.amountInCentavos === "number"
          ? data.amountInCentavos
          : 0;
    if (!Number.isSafeInteger(amount) || amount === 0) continue;
    let at: Date | null = null;
    const raw = data.createdAt ?? data.earnedAt ?? data.updatedAt;
    if (raw && typeof raw === "object" && "toDate" in raw) {
      at = (raw as {toDate: () => Date}).toDate();
    } else if (typeof raw === "string") {
      const parsed = Date.parse(raw);
      at = Number.isFinite(parsed) ? new Date(parsed) : null;
    }
    if (!at) continue;
    const key = monthKey(at);
    trendMap.set(key, (trendMap.get(key) ?? 0) + amount);
  }

  const earningsTrend = [...trendMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-6)
    .map(([month, amountInCentavos]) => ({month, amountInCentavos}));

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
    conversionRate,
    topPackages,
    earningsTrend,
  };
}
