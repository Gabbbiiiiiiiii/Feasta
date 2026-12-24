import {readFileSync} from "node:fs";
import path from "node:path";

import {beforeEach, describe, expect, it, vi} from "vitest";

type StoredDoc = Record<string, unknown>;

const store = vi.hoisted(() => {
  const docs = new Map<string, StoredDoc>();
  let idCounter = 0;

  function cloneValue<T>(value: T): T {
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Date) return new Date(value.getTime()) as T;
    if (
      "toDate" in value &&
      typeof (value as {toDate?: unknown}).toDate === "function"
    ) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => cloneValue(item)) as T;
    }
    const copy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      copy[k] = cloneValue(v);
    }
    return copy as T;
  }

  function makeDocRef(docPath: string) {
    return {
      path: docPath,
      id: docPath.split("/").at(-1) ?? "",
      collection: (subName: string) =>
        makeCollectionRef(`${docPath}/${subName}`),
      get: async () => {
        const data = docs.get(docPath);
        return {
          id: docPath.split("/").at(-1) ?? "",
          exists: Boolean(data),
          ref: makeDocRef(docPath),
          data: () => (data ? cloneValue(data) : undefined),
        };
      },
    };
  }

  function makeCollectionRef(colPath: string) {
    const filters: Array<{field: string; value: unknown}> = [];
    let orderField: string | null = null;
    let orderDir: "asc" | "desc" = "asc";
    let maxDocs: number | null = null;

    const queryObj = {
      path: colPath,
      doc: (id?: string) =>
        makeDocRef(`${colPath}/${id ?? `auto_${++idCounter}`}`),
      where: (field: string, _op: string, value: unknown) => {
        filters.push({field, value});
        return queryObj;
      },
      orderBy: (field: string, dir: "asc" | "desc" = "asc") => {
        orderField = field;
        orderDir = dir;
        return queryObj;
      },
      limit: (n: number) => {
        maxDocs = n;
        return queryObj;
      },
      get: async () => {
        const prefix = `${colPath}/`;
        const matched = [...docs.entries()]
          .filter(([key]) => {
            if (!key.startsWith(prefix)) return false;
            const remainder = key.slice(prefix.length);
            return !remainder.includes("/");
          })
          .filter(([, data]) =>
            filters.every((filter) => data[filter.field] === filter.value),
          );

        if (orderField) {
          const field = orderField;
          matched.sort(([, left], [, right]) => {
            const a = toSortable(left[field]);
            const b = toSortable(right[field]);
            return orderDir === "desc" ? b - a : a - b;
          });
        }
        const sliced = maxDocs !== null ? matched.slice(0, maxDocs) : matched;
        return {
          docs: sliced.map(([key, data]) => ({
            id: key.split("/").at(-1) ?? "",
            ref: makeDocRef(key),
            data: () => cloneValue(data),
          })),
        };
      },
    };
    return queryObj;
  }

  function toSortable(value: unknown): number {
    if (typeof value === "number") return value;
    if (value && typeof value === "object" && "toMillis" in value) {
      return (value as {toMillis: () => number}).toMillis();
    }
    if (value instanceof Date) return value.getTime();
    return 0;
  }

  return {
    docs,
    reset: () => {
      docs.clear();
      idCounter = 0;
    },
    adminDb: {
      collection: (name: string) => makeCollectionRef(name),
      batch: () => {
        const ops: Array<() => void> = [];
        return {
          create: (ref: {path: string}, data: StoredDoc) => {
            ops.push(() => docs.set(ref.path, cloneValue(data)));
          },
          delete: (ref: {path: string}) => {
            ops.push(() => docs.delete(ref.path));
          },
          commit: async () => {
            for (const op of ops) op();
          },
        };
      },
      runTransaction: async <T,>(
        callback: (tx: {
          get: (target: {get: () => Promise<unknown>}) => Promise<unknown>;
          create: (ref: {path: string}, data: StoredDoc) => void;
          delete: (ref: {path: string}) => void;
        }) => Promise<T>,
      ): Promise<T> => {
        const ops: Array<() => void> = [];
        const tx = {
          get: (target: {get: () => Promise<unknown>}) => target.get(),
          create: (ref: {path: string}, data: StoredDoc) => {
            ops.push(() => docs.set(ref.path, cloneValue(data)));
          },
          delete: (ref: {path: string}) => {
            ops.push(() => docs.delete(ref.path));
          },
        };
        const result = await callback(tx);
        for (const op of ops) op();
        return result;
      },
    },
    requireApprovedProvider: vi.fn(),
    getProviderPaymentsReport: vi.fn(),
    getPlatformDefaultReportRetentionYears: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({
  requireApprovedProvider: store.requireApprovedProvider,
}));
vi.mock("@/lib/firebase/admin", () => ({adminDb: store.adminDb}));
vi.mock("@/lib/provider/reports/provider-payments-report-service", () => ({
  getProviderPaymentsReport: store.getProviderPaymentsReport,
}));
vi.mock(
  "@/lib/admin/settings/admin-report-retention-policy-service",
  () => ({
    getPlatformDefaultReportRetentionYears:
      store.getPlatformDefaultReportRetentionYears,
  }),
);

import {DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS} from "@/lib/provider/reports/provider-payments-report-types";
import {validateCreateProviderArchiveInput} from "@/lib/provider/reports/provider-report-archive-policy";
import {
  PROVIDER_ARCHIVE_ROW_CHUNK_SIZE,
  chunkProviderArchiveRows,
  createProviderReportArchive,
  deleteProviderReportArchive,
  getProviderReportArchiveDetail,
  listProviderReportArchives,
} from "@/lib/provider/reports/provider-report-archive-service";

function buildPaymentRows(count: number) {
  return Array.from({length: count}, (_, index) => ({
    paymentId: `pay_${index + 1}`,
    providerRequestId: `req_${index + 1}`,
    mainEventId: `evt_${index + 1}`,
    customerDisplayName: `Customer ${index + 1}`,
    eventType: "wedding",
    eventDate: "2026-11-20T09:00:00.000Z",
    eventTime: "10:00",
    serviceSummary: "Grand Wedding Buffet",
    amount: 1000,
    amountInCentavos: 100000,
    formattedAmount: "₱1,000.00",
    commissionAmountInCentavos: 0,
    formattedCommissionAmount: "₱0.00",
    providerNetAmountInCentavos: 100000,
    formattedProviderNetAmount: "₱1,000.00",
    currency: "PHP",
    paymentType: "provider_down_payment",
    paymentChoice: "full",
    status: "paid",
    refundStatus: null,
    createdAt: "2026-11-01T08:00:00.000Z",
    updatedAt: "2026-11-01T08:05:00.000Z",
    paidAt: "2026-11-01T08:05:00.000Z",
    failedAt: null,
    expiredAt: null,
    refundedAt: null,
    activityDate: "2026-11-01T08:05:00.000Z",
    providerEarnedInCentavos: 100000,
    providerReversedInCentavos: 0,
    providerNetAfterReversalsInCentavos: 100000,
  }));
}

describe("Provider report archive service", () => {
  beforeEach(() => {
    store.reset();
    vi.clearAllMocks();
    store.requireApprovedProvider.mockResolvedValue({
      uid: "provider_user_1",
      providerId: "prov_1",
      email: "owner@emerald.ph",
    });
    store.getPlatformDefaultReportRetentionYears.mockResolvedValue(3);
  });

  it("chunks large payment snapshots, reassembles rows cleanly, and enforces retention locks until expiry", async () => {
    const rowCount = PROVIDER_ARCHIVE_ROW_CHUNK_SIZE + 15;
    const rows = buildPaymentRows(rowCount);

    store.getProviderPaymentsReport.mockResolvedValue({
      generatedAt: "2026-12-11T08:00:00.000Z",
      periodLabel: "Nov 12, 2026 – Dec 11, 2026",
      filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
      availableStatuses: ["paid"],
      summary: {
        paymentCount: rowCount,
        grossCustomerPaidInCentavos: rowCount * 100000,
        providerEarnedInCentavos: rowCount * 100000,
        providerReversedInCentavos: 0,
        providerNetInCentavos: rowCount * 100000,
        refundAwaitingConfirmation: 0,
      },
      rows,
      skippedMalformedCount: 0,
    });

    const archivedAt = new Date("2026-12-11T08:00:00.000Z");
    const created = await createProviderReportArchive(
      {
        module: "payments",
        filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
        title: "December 2026 Payments Closeout",
        notes: "Bookkeeping archive",
        retention: {mode: "preset_years", years: 3},
      },
      archivedAt,
    );

    expect(created.providerId).toBe("prov_1");
    expect(created.module).toBe("payments");
    expect(created.rowCount).toBe(rowCount);
    expect(created.chunkCount).toBe(2);
    expect(created.retainUntilDateKey).toBe("2029-12-11");
    expect(created.retentionStatus).toBe("protected");
    expect(created.canDelete).toBe(false);

    // Reassembled detail preserves all rows across chunks
    const detail = await getProviderReportArchiveDetail(
      created.archiveId,
      archivedAt,
    );
    expect(detail.payload.rows).toHaveLength(rowCount);
    expect(detail.payload.rows[0]?.paymentId).toBe("pay_1");
    expect(detail.payload.rows[rowCount - 1]?.paymentId).toBe(
      `pay_${rowCount}`,
    );

    // Listing reflects protected summary
    const listBefore = await listProviderReportArchives({}, archivedAt);
    expect(listBefore.summary).toEqual({
      totalCount: 1,
      protectedCount: 1,
      eligibleCount: 0,
    });

    // Strictly blocks deletion before retainUntil
    await expect(
      deleteProviderReportArchive(
        created.archiveId,
        new Date("2029-12-10T15:59:59.000Z"),
      ),
    ).rejects.toThrow(/protected until/i);
    expect(store.docs.has(`providerReportArchives/${created.archiveId}`)).toBe(
      true,
    );

    // After retainUntil passes, archive becomes eligible and deletes atomically
    const afterExpiry = new Date("2029-12-10T16:00:00.000Z");
    const listAfter = await listProviderReportArchives({}, afterExpiry);
    expect(listAfter.summary.eligibleCount).toBe(1);
    expect(listAfter.rows[0]?.canDelete).toBe(true);

    const deleted = await deleteProviderReportArchive(
      created.archiveId,
      afterExpiry,
    );
    expect(deleted.deletedArchiveId).toBe(created.archiveId);
    expect(store.docs.has(`providerReportArchives/${created.archiveId}`)).toBe(
      false,
    );
    expect(
      store.docs.has(
        `providerReportArchives/${created.archiveId}/chunks/0000`,
      ),
    ).toBe(false);
    expect(
      store.docs.has(
        `providerReportArchives/${created.archiveId}/chunks/0001`,
      ),
    ).toBe(false);

    const auditActions = [...store.docs.entries()]
      .filter(([key]) => key.startsWith("adminLogs/"))
      .map(([, doc]) => doc.action);
    expect(auditActions).toContain("provider_report_archive_created");
    expect(auditActions).toContain("provider_report_archive_deleted");
  });

  it("isolates archives strictly by providerId so another provider cannot list, inspect, or delete them", async () => {
    store.getProviderPaymentsReport.mockResolvedValue({
      generatedAt: "2026-12-11T08:00:00.000Z",
      periodLabel: "All time",
      filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
      availableStatuses: ["paid"],
      summary: {
        paymentCount: 1,
        grossCustomerPaidInCentavos: 100000,
        providerEarnedInCentavos: 100000,
        providerReversedInCentavos: 0,
        providerNetInCentavos: 100000,
        refundAwaitingConfirmation: 0,
      },
      rows: buildPaymentRows(1),
      skippedMalformedCount: 0,
    });

    const archivedAt = new Date("2026-12-11T08:00:00.000Z");
    const created = await createProviderReportArchive(
      {
        filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
        title: "Provider 1 Archive",
        retention: {mode: "preset_years", years: 1},
      },
      archivedAt,
    );

    // Switch authenticated user to a different provider
    store.requireApprovedProvider.mockResolvedValue({
      uid: "provider_user_2",
      providerId: "prov_2",
      email: "other@provider.ph",
    });

    const otherList = await listProviderReportArchives({}, archivedAt);
    expect(otherList.rows).toHaveLength(0);
    expect(otherList.summary.totalCount).toBe(0);

    await expect(
      getProviderReportArchiveDetail(created.archiveId, archivedAt),
    ).rejects.toThrow(/could not be found/i);

    const afterExpiry = new Date("2027-12-11T00:00:00.000Z");
    await expect(
      deleteProviderReportArchive(created.archiveId, afterExpiry),
    ).rejects.toThrow(/could not be found/i);

    // Original provider's archive remains untouched
    expect(store.docs.has(`providerReportArchives/${created.archiveId}`)).toBe(
      true,
    );
  });

  it("validates archive inputs and chunks empty rows into zero chunks", () => {
    expect(chunkProviderArchiveRows([])).toEqual([]);
    const now = new Date("2026-12-11T08:00:00.000Z");

    expect(() =>
      validateCreateProviderArchiveInput(
        {
          module: "completed",
          filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
          retention: {mode: "preset_years", years: 3},
        },
        now,
      ),
    ).toThrow(/only the payments report/i);

    expect(() =>
      validateCreateProviderArchiveInput(
        {
          filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
          title: "ab",
          retention: {mode: "preset_years", years: 3},
        },
        now,
      ),
    ).toThrow(/between 3 and 140 characters/i);

    expect(() =>
      validateCreateProviderArchiveInput(
        {
          filters: DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
          retention: {mode: "custom_date", retainUntilDate: "2026-12-11"},
        },
        now,
      ),
    ).toThrow(/after today/i);
  });

  it("keeps providerReportArchives server-only in Firestore rules and indexed by providerId + archivedAt", () => {
    const repoRoot = path.resolve(process.cwd(), "../..");
    const rules = readFileSync(
      path.join(repoRoot, "firebase/firestore.rules"),
      "utf8",
    );
    expect(rules).toMatch(
      /match \/providerReportArchives\/\{archiveId\}\s*\{\s*allow read, create, update, delete: if false;/u,
    );

    const indexes = JSON.parse(
      readFileSync(
        path.join(repoRoot, "firebase/firestore.indexes.json"),
        "utf8",
      ),
    ) as {
      indexes: Array<{
        collectionGroup: string;
        fields: Array<{fieldPath: string; order?: string}>;
      }>;
    };
    const archiveIndex = indexes.indexes.find(
      (idx) => idx.collectionGroup === "providerReportArchives",
    );
    expect(archiveIndex).toBeTruthy();
    expect(
      archiveIndex?.fields.map((f) => `${f.fieldPath}:${f.order}`),
    ).toEqual(["providerId:ASCENDING", "archivedAt:DESCENDING"]);
  });
});
