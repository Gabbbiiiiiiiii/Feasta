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
    if ("toDate" in value && typeof (value as {toDate?: unknown}).toDate === "function") {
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
      collection: (subName: string) => makeCollectionRef(`${docPath}/${subName}`),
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
    requireAdmin: vi.fn(),
    getAdminReportModule: vi.fn(),
    getAdminReportRetentionPolicy: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({requireAdmin: store.requireAdmin}));
vi.mock("@/lib/firebase/admin", () => ({adminDb: store.adminDb}));
vi.mock("@/lib/admin/reports/admin-report-modules-service", () => ({
  getAdminReportModule: store.getAdminReportModule,
}));
vi.mock(
  "@/lib/admin/settings/admin-report-retention-policy-service",
  () => ({
    getAdminReportRetentionPolicy: store.getAdminReportRetentionPolicy,
  }),
);

import {
  ARCHIVE_ROW_CHUNK_SIZE,
  chunkArchiveRows,
  createAdminReportArchive,
  deleteAdminReportArchive,
  getAdminReportArchiveDetail,
  listAdminReportArchives,
} from "@/lib/admin/reports/admin-report-archive-service";
import {DEFAULT_SERVICE_FEES_FILTERS} from "@/lib/admin/reports/admin-report-modules-types";

describe("Admin report archive service", () => {
  beforeEach(() => {
    store.reset();
    vi.clearAllMocks();
    store.requireAdmin.mockResolvedValue({
      uid: "admin_1",
      email: "admin@feasta.ph",
    });
    store.getAdminReportRetentionPolicy.mockResolvedValue({
      defaultRetentionYears: 3,
      schemaVersion: 1,
      isPublic: false,
      updatedAt: null,
      updatedBy: null,
    });
  });

  it("chunks large revenue snapshots, reassembles rows cleanly, and enforces retention locks until expiry", async () => {
    const rowCount = ARCHIVE_ROW_CHUNK_SIZE + 12;
    const rows = Array.from({length: rowCount}, (_, index) => ({
      id: `pay_${index + 1}`,
      dateLabel: "Dec 1, 2026",
      bookingCode: `BK-${1000 + index}`,
      customerName: `Customer ${index + 1}`,
      providerName: "Emerald Catering",
      paymentTypeLabel: "Full payment",
      customerPaidInCentavos: 110000,
      feeEarnedInCentavos: 10000,
      feeRefundedInCentavos: 0,
      netFeeInCentavos: 10000,
      customerPaidFormatted: "₱1,100.00",
      feeEarnedFormatted: "₱100.00",
      feeRefundedFormatted: "₱0.00",
      netFeeFormatted: "₱100.00",
      statusLabel: "Paid",
    }));

    store.getAdminReportModule.mockResolvedValue({
      module: "service_fees",
      generatedAt: "2026-12-11T08:00:00.000Z",
      periodLabel: "Nov 12, 2026 – Dec 11, 2026",
      filters: DEFAULT_SERVICE_FEES_FILTERS,
      availableStatuses: ["paid"],
      summary: {
        recordCount: rowCount,
        grossFeeEarnedInCentavos: rowCount * 10000,
        grossFeeEarnedFormatted: "₱26,200.00",
        feeRefundedInCentavos: 0,
        feeRefundedFormatted: "₱0.00",
        netFeeInCentavos: rowCount * 10000,
        netFeeFormatted: "₱26,200.00",
      },
      rows,
    });

    const archivedAt = new Date("2026-12-11T08:00:00.000Z");
    const created = await createAdminReportArchive(
      {
        module: "service_fees",
        filters: DEFAULT_SERVICE_FEES_FILTERS,
        title: "December 2026 Service Fees",
        notes: "Monthly accounting closeout",
        retention: {mode: "preset_years", years: 3},
      },
      archivedAt,
    );

    expect(created.module).toBe("service_fees");
    expect(created.rowCount).toBe(rowCount);
    expect(created.chunkCount).toBe(2);
    expect(created.retainUntilDateKey).toBe("2029-12-11");
    expect(created.retentionStatus).toBe("protected");
    expect(created.canDelete).toBe(false);

    // Reassembled detail has all rows in exact order across chunks
    const detail = await getAdminReportArchiveDetail(
      created.archiveId,
      archivedAt,
    );
    expect(detail.payload.rows).toHaveLength(rowCount);
    expect(detail.payload.rows[0]?.id).toBe("pay_1");
    expect(detail.payload.rows[rowCount - 1]?.id).toBe(`pay_${rowCount}`);

    // Listing reflects protected summary
    const listBefore = await listAdminReportArchives({}, archivedAt);
    expect(listBefore.summary).toEqual({
      totalCount: 1,
      protectedCount: 1,
      eligibleCount: 0,
    });

    // Server strictly blocks deletion before retainUntil
    await expect(
      deleteAdminReportArchive(
        created.archiveId,
        new Date("2029-12-10T15:59:59.000Z"),
      ),
    ).rejects.toThrow(/protected until/i);
    expect(store.docs.has(`adminReportArchives/${created.archiveId}`)).toBe(
      true,
    );

    // Once retainUntil passes, archive becomes eligible and deletion succeeds atomically
    const afterExpiry = new Date("2029-12-10T16:00:00.000Z");
    const listAfter = await listAdminReportArchives({}, afterExpiry);
    expect(listAfter.summary.eligibleCount).toBe(1);
    expect(listAfter.rows[0]?.canDelete).toBe(true);

    const deleted = await deleteAdminReportArchive(
      created.archiveId,
      afterExpiry,
    );
    expect(deleted.deletedArchiveId).toBe(created.archiveId);
    expect(store.docs.has(`adminReportArchives/${created.archiveId}`)).toBe(
      false,
    );
    expect(
      store.docs.has(`adminReportArchives/${created.archiveId}/chunks/0000`),
    ).toBe(false);
    expect(
      store.docs.has(`adminReportArchives/${created.archiveId}/chunks/0001`),
    ).toBe(false);

    // Verify immutable adminLogs recorded both archive creation and deletion
    const auditActions = [...store.docs.entries()]
      .filter(([key]) => key.startsWith("adminLogs/"))
      .map(([, doc]) => doc.action);
    expect(auditActions).toContain("admin_report_archive_created");
    expect(auditActions).toContain("admin_report_archive_deleted");
  });

  it("chunks empty row lists cleanly into zero chunks", () => {
    expect(chunkArchiveRows([])).toEqual([]);
  });

  it("keeps adminReportArchives server-only in Firestore rules and indexed by module + archivedAt", () => {
    const repoRoot = path.resolve(process.cwd(), "../..");
    const rules = readFileSync(
      path.join(repoRoot, "firebase/firestore.rules"),
      "utf8",
    );
    expect(rules).toMatch(
      /match \/adminReportArchives\/\{archiveId\}\s*\{\s*allow read, create, update, delete: if false;/u,
    );
    expect(rules).toMatch(
      /match \/chunks\/\{chunkId\}\s*\{\s*allow read, create, update, delete: if false;/u,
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
      (idx) => idx.collectionGroup === "adminReportArchives",
    );
    expect(archiveIndex).toBeTruthy();
    expect(
      archiveIndex?.fields.map((f) => `${f.fieldPath}:${f.order}`),
    ).toEqual(["module:ASCENDING", "archivedAt:DESCENDING"]);
  });
});
