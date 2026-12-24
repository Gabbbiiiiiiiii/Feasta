import "server-only";

import {
  FieldPath,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {
  DEFAULT_PROVIDER_REPORT_DATE_FILTER,
  isTimestampInProviderDateWindow,
  normalizeProviderDatePreset,
  normalizeProviderIsoDate,
  PROVIDER_REPORT_RECORD_LIMIT,
  resolveProviderReportDateWindow,
  type ProviderReportDateFilter,
} from "@/lib/provider/reports/provider-report-dates";
import type {ProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const BATCH_SIZE = 500;

export type ProviderSubscriptionAnalytics = {
  available: boolean;
  level: "basic" | "detailed";
  periodLabel?: string;
  filters?: ProviderReportDateFilter;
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
  dataTruncated?: boolean;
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

function normalizeDateFilter(
  input?: Partial<ProviderReportDateFilter>,
): ProviderReportDateFilter {
  const datePreset = normalizeProviderDatePreset(
    input?.datePreset ?? DEFAULT_PROVIDER_REPORT_DATE_FILTER.datePreset,
  );
  return {
    datePreset,
    startDate:
      datePreset === "custom" ? normalizeProviderIsoDate(input?.startDate) : null,
    endDate:
      datePreset === "custom" ? normalizeProviderIsoDate(input?.endDate) : null,
  };
}

async function readPaginatedBounded(
  baseQuery: Query<DocumentData>,
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const documents: QueryDocumentSnapshot<DocumentData>[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | undefined;

  for (;;) {
    const remaining = PROVIDER_REPORT_RECORD_LIMIT - documents.length;
    if (remaining <= 0) break;
    const take = Math.min(BATCH_SIZE, remaining);
    const page = await (cursor ? baseQuery.startAfter(cursor) : baseQuery)
      .limit(take)
      .get();
    documents.push(...page.docs);
    if (page.docs.length < take) break;
    cursor = page.docs.at(-1);
  }

  return documents;
}

export async function getProviderSubscriptionAnalytics(
  workspace: ProviderSubscriptionWorkspace,
  dateFilter?: Partial<ProviderReportDateFilter>,
): Promise<ProviderSubscriptionAnalytics> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const level = workspace.features.analyticsLevel;
  const filters = normalizeDateFilter(dateFilter);
  const window = resolveProviderReportDateWindow(filters);

  if (level !== "detailed") {
    return {
      available: false,
      level: "basic",
      periodLabel: window.label,
      filters,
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

  const [requestDocuments, earningDocuments] = await Promise.all([
    readPaginatedBounded(
      adminDb
        .collection("providerRequests")
        .where("providerId", "==", providerId)
        .orderBy(FieldPath.documentId()),
    ),
    readPaginatedBounded(
      adminDb
        .collection("providerEarnings")
        .where("providerId", "==", providerId)
        .orderBy(FieldPath.documentId()),
    ),
  ]);

  let requestCount = 0;
  let acceptedCount = 0;
  let paidOrCompletedCount = 0;
  let completedCount = 0;
  const packageStats = new Map<string, {requestCount: number; paidCount: number}>();
  const bookingMonthMap = new Map<
    string,
    {requestCount: number; paidCount: number; completedCount: number}
  >();

  for (const doc of requestDocuments) {
    const data = doc.data();
    const requestDate = readTimestampDate(
      data.createdAt ?? data.updatedAt ?? data.eventDate,
    );
    if (!isTimestampInProviderDateWindow(requestDate, window)) {
      continue;
    }

    requestCount += 1;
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

  const trendMap = new Map<string, number>();
  let totalEarningsInCentavos = 0;

  for (const doc of earningDocuments) {
    const data = doc.data();
    const at = readTimestampDate(
      data.createdAt ?? data.earnedAt ?? data.updatedAt,
    );
    if (!isTimestampInProviderDateWindow(at, window)) {
      continue;
    }

    const amount = resolveEarningNetCentavos(data);
    if (amount <= 0) continue;

    totalEarningsInCentavos += amount;

    if (!at) continue;
    const key = manilaMonthKey(at);
    trendMap.set(key, (trendMap.get(key) ?? 0) + amount);
  }

  const maxMonths = filters.datePreset === "all_time" ? 12 : 24;

  const earningsTrend = [...trendMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-maxMonths)
    .map(([month, amountInCentavos]) => ({month, amountInCentavos}));

  const bookingsTrend = [...bookingMonthMap.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-maxMonths)
    .map(([month, counts]) => ({month, ...counts}));

  const conversionRate =
    requestCount > 0
      ? Math.round((paidOrCompletedCount / requestCount) * 1000) / 10
      : null;

  const dataTruncated =
    requestDocuments.length >= PROVIDER_REPORT_RECORD_LIMIT ||
    earningDocuments.length >= PROVIDER_REPORT_RECORD_LIMIT;

  return {
    available: true,
    level: "detailed",
    periodLabel: window.label,
    filters,
    requestCount,
    acceptedCount,
    paidOrCompletedCount,
    completedCount,
    conversionRate,
    totalEarningsInCentavos,
    topPackages,
    earningsTrend,
    bookingsTrend,
    dataTruncated,
  };
}
