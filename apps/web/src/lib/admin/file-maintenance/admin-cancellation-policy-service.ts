import "server-only";

import {
  CANCELLATION_CUTOFF_HOURS_MAX_HARD,
  CANCELLATION_CUTOFF_HOURS_MIN_HARD,
  CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
  CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH,
  CANCELLATION_POLICY_SCHEMA_VERSION,
  CANCELLATION_POLICY_SETTINGS_DOC_ID,
  DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
  formatCancellationCutoffDuration,
  type AdminCancellationPolicyVersionDto,
  type AdminDefaultCancellationPolicyDto,
} from "@feasta/shared-types";
import {Timestamp} from "firebase-admin/firestore";

import {adminDb} from "@/lib/firebase/admin";

export function seededAdminCancellationPolicyDto(): AdminDefaultCancellationPolicyDto {
  return {
    policyVersion: 1,
    defaultCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
    minCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
    maxCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
    guidanceNote: null,
    changeNote: null,
    changeSummary: null,
    updatedAt: null,
    updatedByLabel: null,
    isSeededFallback: true,
  };
}

export async function getAdminDefaultCancellationPolicy(): Promise<AdminDefaultCancellationPolicyDto> {
  const snapshot = await adminDb
    .collection("appSettings")
    .doc(CANCELLATION_POLICY_SETTINGS_DOC_ID)
    .get();

  if (!snapshot.exists) {
    return seededAdminCancellationPolicyDto();
  }

  return parseAdminDefaultCancellationPolicyDto(snapshot.data());
}

export async function getAdminCancellationPolicyHistory(
  currentPolicy?: AdminDefaultCancellationPolicyDto,
): Promise<AdminCancellationPolicyVersionDto[]> {
  const activePolicy = currentPolicy ?? await getAdminDefaultCancellationPolicy();
  const versionsSnap = await adminDb
    .collection("appSettings")
    .doc(CANCELLATION_POLICY_SETTINGS_DOC_ID)
    .collection("versions")
    .orderBy("policyVersion", "desc")
    .limit(50)
    .get();

  const byVersion = new Map<number, AdminCancellationPolicyVersionDto>();
  for (const doc of versionsSnap.docs) {
    const parsed = parseAdminVersionDoc(doc.data(), activePolicy.policyVersion);
    if (parsed) {
      byVersion.set(parsed.policyVersion, parsed);
    }
  }

  // Backfill older versions from adminLogs if the subcollection does not yet
  // cover every historical version (single-field equality query; no composite index needed).
  const needsBackfill =
    !activePolicy.isSeededFallback &&
    (byVersion.size < activePolicy.policyVersion || !byVersion.has(activePolicy.policyVersion));

  if (needsBackfill) {
    try {
      const logsSnap = await adminDb
        .collection("adminLogs")
        .where("action", "==", "cancellation_policy.admin_default_updated")
        .limit(50)
        .get();

      for (const doc of logsSnap.docs) {
        const parsed = parseAdminVersionFromAuditLog(doc.data(), activePolicy.policyVersion);
        if (parsed && !byVersion.has(parsed.policyVersion)) {
          byVersion.set(parsed.policyVersion, parsed);
        }
      }
    } catch {
      // Fall back silently to stored versions + synthesized active version if logs cannot be read.
    }
  }

  if (!activePolicy.isSeededFallback && !byVersion.has(activePolicy.policyVersion)) {
    byVersion.set(activePolicy.policyVersion, {
      policyVersion: activePolicy.policyVersion,
      defaultCutoffHoursBeforeEvent: activePolicy.defaultCutoffHoursBeforeEvent,
      minCutoffHoursBeforeEvent: activePolicy.minCutoffHoursBeforeEvent,
      maxCutoffHoursBeforeEvent: activePolicy.maxCutoffHoursBeforeEvent,
      guidanceNote: activePolicy.guidanceNote,
      changeNote: activePolicy.changeNote ?? null,
      changeSummary:
        activePolicy.changeSummary ??
        `Active platform default (${formatCancellationCutoffDuration(activePolicy.defaultCutoffHoursBeforeEvent)}; allowed range ${formatCancellationCutoffDuration(activePolicy.minCutoffHoursBeforeEvent)}–${formatCancellationCutoffDuration(activePolicy.maxCutoffHoursBeforeEvent)}).`,
      status: "current",
      effectiveAt: activePolicy.updatedAt,
      supersededAt: null,
      updatedBy: null,
      updatedByLabel: activePolicy.updatedByLabel ?? null,
      isBackfilled: true,
    });
  }

  return [...byVersion.values()]
    .map((entry) => ({
      ...entry,
      status:
        !activePolicy.isSeededFallback && entry.policyVersion === activePolicy.policyVersion
          ? ("current" as const)
          : ("superseded" as const),
    }))
    .sort((left, right) => right.policyVersion - left.policyVersion);
}

function optionalBoundedString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function timestampToIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return null;
}

function parseAdminVersionDoc(
  data: Record<string, unknown> | undefined,
  activePolicyVersion: number,
): AdminCancellationPolicyVersionDto | null {
  if (!data) return null;
  const policyVersion = data.policyVersion;
  const defaultHours = data.defaultCutoffHoursBeforeEvent;
  const minHours = data.minCutoffHoursBeforeEvent;
  const maxHours = data.maxCutoffHoursBeforeEvent;

  if (
    typeof policyVersion !== "number" ||
    !Number.isSafeInteger(policyVersion) ||
    policyVersion < 1 ||
    typeof defaultHours !== "number" ||
    !Number.isSafeInteger(defaultHours) ||
    typeof minHours !== "number" ||
    !Number.isSafeInteger(minHours) ||
    typeof maxHours !== "number" ||
    !Number.isSafeInteger(maxHours)
  ) {
    return null;
  }

  return {
    policyVersion,
    defaultCutoffHoursBeforeEvent: defaultHours,
    minCutoffHoursBeforeEvent: minHours,
    maxCutoffHoursBeforeEvent: maxHours,
    guidanceNote: optionalBoundedString(
      data.guidanceNote,
      CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH,
    ),
    changeNote: optionalBoundedString(
      data.changeNote,
      CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
    ),
    changeSummary:
      optionalBoundedString(data.changeSummary, 500) ??
      `Published default cutoff (${formatCancellationCutoffDuration(defaultHours)}).`,
    status: policyVersion === activePolicyVersion ? "current" : "superseded",
    effectiveAt: timestampToIso(data.effectiveAt ?? data.updatedAt),
    supersededAt: timestampToIso(data.supersededAt),
    updatedBy: optionalBoundedString(data.updatedBy, 128),
    updatedByLabel: optionalBoundedString(data.updatedByLabel, 160),
  };
}

function parseAdminVersionFromAuditLog(
  data: Record<string, unknown> | undefined,
  activePolicyVersion: number,
): AdminCancellationPolicyVersionDto | null {
  if (!data || !data.after || typeof data.after !== "object" || Array.isArray(data.after)) {
    return null;
  }
  const after = data.after as Record<string, unknown>;
  const before =
    data.before && typeof data.before === "object" && !Array.isArray(data.before)
      ? (data.before as Record<string, unknown>)
      : null;
  const metadata =
    data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
      ? (data.metadata as Record<string, unknown>)
      : null;

  const policyVersion = after.policyVersion;
  const defaultHours = after.defaultCutoffHoursBeforeEvent;
  const minHours = after.minCutoffHoursBeforeEvent;
  const maxHours = after.maxCutoffHoursBeforeEvent;

  if (
    typeof policyVersion !== "number" ||
    !Number.isSafeInteger(policyVersion) ||
    policyVersion < 1 ||
    typeof defaultHours !== "number" ||
    !Number.isSafeInteger(defaultHours) ||
    typeof minHours !== "number" ||
    !Number.isSafeInteger(minHours) ||
    typeof maxHours !== "number" ||
    !Number.isSafeInteger(maxHours)
  ) {
    return null;
  }

  const storedSummary = optionalBoundedString(after.changeSummary, 500);
  const derivedSummary = storedSummary ?? buildBackfilledAdminSummary(before, {
    defaultHours,
    minHours,
    maxHours,
    guidanceNote: optionalBoundedString(after.guidanceNote, CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH),
  });

  return {
    policyVersion,
    defaultCutoffHoursBeforeEvent: defaultHours,
    minCutoffHoursBeforeEvent: minHours,
    maxCutoffHoursBeforeEvent: maxHours,
    guidanceNote: optionalBoundedString(
      after.guidanceNote,
      CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH,
    ),
    changeNote: optionalBoundedString(
      after.changeNote,
      CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
    ),
    changeSummary: derivedSummary,
    status: policyVersion === activePolicyVersion ? "current" : "superseded",
    effectiveAt: timestampToIso(data.createdAt),
    supersededAt: null,
    updatedBy: optionalBoundedString(data.actorId, 128),
    updatedByLabel: optionalBoundedString(metadata?.updatedByLabel, 160),
    isBackfilled: true,
  };
}

function buildBackfilledAdminSummary(
  before: Record<string, unknown> | null,
  after: {
    defaultHours: number;
    minHours: number;
    maxHours: number;
    guidanceNote: string | null;
  },
): string {
  if (!before) {
    return `Initial default policy published (${formatCancellationCutoffDuration(after.defaultHours)}; allowed range ${formatCancellationCutoffDuration(after.minHours)}–${formatCancellationCutoffDuration(after.maxHours)}).`;
  }
  const parts: string[] = [];
  if (
    typeof before.defaultCutoffHoursBeforeEvent === "number" &&
    before.defaultCutoffHoursBeforeEvent !== after.defaultHours
  ) {
    parts.push(
      `Default cutoff changed from ${formatCancellationCutoffDuration(before.defaultCutoffHoursBeforeEvent)} to ${formatCancellationCutoffDuration(after.defaultHours)}`,
    );
  }
  if (
    typeof before.minCutoffHoursBeforeEvent === "number" &&
    before.minCutoffHoursBeforeEvent !== after.minHours
  ) {
    parts.push(
      `Minimum cutoff changed from ${formatCancellationCutoffDuration(before.minCutoffHoursBeforeEvent)} to ${formatCancellationCutoffDuration(after.minHours)}`,
    );
  }
  if (
    typeof before.maxCutoffHoursBeforeEvent === "number" &&
    before.maxCutoffHoursBeforeEvent !== after.maxHours
  ) {
    parts.push(
      `Maximum cutoff changed from ${formatCancellationCutoffDuration(before.maxCutoffHoursBeforeEvent)} to ${formatCancellationCutoffDuration(after.maxHours)}`,
    );
  }
  const prevNote = optionalBoundedString(
    before.guidanceNote,
    CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH,
  );
  if (prevNote !== after.guidanceNote) {
    if (!prevNote && after.guidanceNote) parts.push("Guidance note added");
    else if (prevNote && !after.guidanceNote) parts.push("Guidance note removed");
    else parts.push("Guidance note updated");
  }
  return parts.length > 0 ? `${parts.join("; ")}.` : "Default cancellation policy updated.";
}

export function parseAdminDefaultCancellationPolicyDto(
  data: Record<string, unknown> | undefined,
): AdminDefaultCancellationPolicyDto {
  if (!data) return seededAdminCancellationPolicyDto();

  const schemaVersion = data.schemaVersion;
  const policyVersion = data.policyVersion;
  const minHours = data.minCutoffHoursBeforeEvent;
  const maxHours = data.maxCutoffHoursBeforeEvent;
  const defaultHours = data.defaultCutoffHoursBeforeEvent;
  const guidanceNote = data.guidanceNote;

  if (
    schemaVersion !== CANCELLATION_POLICY_SCHEMA_VERSION ||
    typeof policyVersion !== "number" ||
    !Number.isSafeInteger(policyVersion) ||
    policyVersion < 1 ||
    typeof minHours !== "number" ||
    !Number.isSafeInteger(minHours) ||
    typeof maxHours !== "number" ||
    !Number.isSafeInteger(maxHours) ||
    typeof defaultHours !== "number" ||
    !Number.isSafeInteger(defaultHours) ||
    minHours < CANCELLATION_CUTOFF_HOURS_MIN_HARD ||
    maxHours > CANCELLATION_CUTOFF_HOURS_MAX_HARD ||
    minHours > defaultHours ||
    defaultHours > maxHours
  ) {
    throw new Error("Stored platform cancellation policy is invalid.");
  }

  if (
    guidanceNote !== undefined &&
    guidanceNote !== null &&
    (typeof guidanceNote !== "string" ||
      guidanceNote.length > CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH)
  ) {
    throw new Error("Stored platform cancellation guidance note is invalid.");
  }

  return {
    policyVersion,
    defaultCutoffHoursBeforeEvent: defaultHours,
    minCutoffHoursBeforeEvent: minHours,
    maxCutoffHoursBeforeEvent: maxHours,
    guidanceNote: typeof guidanceNote === "string" && guidanceNote.trim()
      ? guidanceNote.trim()
      : null,
    changeNote: optionalBoundedString(
      data.changeNote,
      CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
    ),
    changeSummary: optionalBoundedString(data.changeSummary, 500),
    updatedAt: data.updatedAt instanceof Timestamp
      ? data.updatedAt.toDate().toISOString()
      : null,
    updatedByLabel: optionalBoundedString(data.updatedByLabel, 160),
    isSeededFallback: false,
  };
}
