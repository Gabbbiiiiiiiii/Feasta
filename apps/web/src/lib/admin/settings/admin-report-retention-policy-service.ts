import "server-only";

import {
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
} from "firebase-admin/firestore";
import {FIRESTORE_COLLECTIONS} from "@feasta/shared-types";

import {
  DEFAULT_REVENUE_REPORT_RETENTION_YEARS,
  MAX_REVENUE_REPORT_RETENTION_YEARS,
  MIN_REVENUE_REPORT_RETENTION_YEARS,
  validateAdminReportRetentionPolicyUpdate,
  type AdminReportRetentionPolicySettings,
  type UpdateAdminReportRetentionPolicyResult,
} from "@/lib/admin/settings/admin-report-retention-policy-types";
import {requireAdmin} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

const REPORT_RETENTION_POLICY_DOCUMENT = "reportRetentionPolicy";
const ADMIN_LOGS_COLLECTION = FIRESTORE_COLLECTIONS.adminLogs;

const DEFAULT_POLICY: AdminReportRetentionPolicySettings = {
  defaultRetentionYears: DEFAULT_REVENUE_REPORT_RETENTION_YEARS,
  schemaVersion: 1,
  isPublic: false,
  updatedAt: null,
  updatedBy: null,
};

function policyReference() {
  return adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc(REPORT_RETENTION_POLICY_DOCUMENT);
}

function isoDate(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  return null;
}

function mapPolicy(
  snapshot: DocumentSnapshot<DocumentData>,
): AdminReportRetentionPolicySettings {
  if (!snapshot.exists) return {...DEFAULT_POLICY};
  const data = snapshot.data() ?? {};
  const rawYears = data.defaultRetentionYears;
  const defaultRetentionYears =
    typeof rawYears === "number" &&
    Number.isInteger(rawYears) &&
    rawYears >= MIN_REVENUE_REPORT_RETENTION_YEARS &&
    rawYears <= MAX_REVENUE_REPORT_RETENTION_YEARS
      ? rawYears
      : DEFAULT_REVENUE_REPORT_RETENTION_YEARS;
  return {
    defaultRetentionYears,
    schemaVersion: 1,
    isPublic: false,
    updatedAt: isoDate(data.updatedAt),
    updatedBy:
      typeof data.updatedBy === "string" && data.updatedBy.trim()
        ? data.updatedBy.trim()
        : null,
  };
}

export async function getPlatformDefaultReportRetentionYears(): Promise<number> {
  try {
    const snapshot = await policyReference().get();
    return mapPolicy(snapshot).defaultRetentionYears;
  } catch {
    return DEFAULT_REVENUE_REPORT_RETENTION_YEARS;
  }
}

export async function getAdminReportRetentionPolicy(): Promise<AdminReportRetentionPolicySettings> {
  await requireAdmin();
  const snapshot = await policyReference().get();
  return mapPolicy(snapshot);
}

export async function updateAdminReportRetentionPolicy(
  input: unknown,
): Promise<UpdateAdminReportRetentionPolicyResult> {
  const administrator = await requireAdmin();
  const update = validateAdminReportRetentionPolicyUpdate(input);
  const reference = policyReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const current = mapPolicy(snapshot);
    if (
      snapshot.exists &&
      current.defaultRetentionYears === update.defaultRetentionYears &&
      snapshot.data()?.isPublic === false
    ) {
      return false;
    }

    const timestamp = FieldValue.serverTimestamp();
    const stored = {
      defaultRetentionYears: update.defaultRetentionYears,
      schemaVersion: 1,
      isPublic: false,
      updatedAt: timestamp,
      updatedBy: administrator.uid,
    };

    if (snapshot.exists) {
      transaction.update(reference, stored);
    } else {
      transaction.create(reference, {
        ...stored,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "admin_report_retention_policy_updated",
      description: `Set default revenue report retention period to ${update.defaultRetentionYears} year(s).`,
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: REPORT_RETENTION_POLICY_DOCUMENT,
      source: "web_admin",
      reason: update.internalReason,
      before: snapshot.exists
        ? {defaultRetentionYears: current.defaultRetentionYears}
        : null,
      after: {defaultRetentionYears: update.defaultRetentionYears},
      createdAt: timestamp,
    });

    return true;
  });

  const refreshed = await policyReference().get();
  return {
    settings: mapPolicy(refreshed),
    changed,
  };
}
