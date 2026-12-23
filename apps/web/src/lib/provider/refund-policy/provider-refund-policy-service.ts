import "server-only";

import {
  CANCELLATION_CUTOFF_HOURS_MAX_HARD,
  CANCELLATION_CUTOFF_HOURS_MIN_HARD,
  CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
  CANCELLATION_POLICY_SCHEMA_VERSION,
  formatCancellationCutoffDuration,
  REFUND_BASIS_POINTS_MAX,
  REFUND_BASIS_POINTS_MIN,
  REFUND_ELIGIBILITY_STAGES,
  REFUND_POLICY_TERMS_MAX_LENGTH,
  REFUND_POLICY_SCHEMA_VERSION,
  type AdminDefaultCancellationPolicyDto,
  type ProviderCancellationPolicyDto,
  type ProviderCancellationPolicyVersionDto,
  type RefundEligibilityStage,
} from "@feasta/shared-types";
import {Timestamp} from "firebase-admin/firestore";

import {getAdminDefaultCancellationPolicy} from "@/lib/admin/file-maintenance/admin-cancellation-policy-service";
import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

import type {
  ProviderRefundPolicyDto,
  ProviderRefundPolicyPageDto,
  ProviderRefundRuleDto,
} from "./provider-refund-policy-types";

export async function getProviderRefundPolicyPage():
Promise<ProviderRefundPolicyPageDto> {
  const account = await requireApprovedProvider();
  const providerId = requireDocumentId(account.providerId, "providerId");

  const [providerSnapshot, adminDefaultCancellationPolicy, versionsSnapshot] =
    await Promise.all([
      adminDb.collection("providers").doc(providerId).get(),
      getAdminDefaultCancellationPolicy(),
      adminDb
        .collection("providers")
        .doc(providerId)
        .collection("cancellationPolicyVersions")
        .orderBy("policyVersion", "desc")
        .limit(50)
        .get(),
    ]);

  if (!providerSnapshot.exists) {
    throw new Error("The Provider account could not be loaded.");
  }

  const providerCancellationPolicy = parseProviderCancellationPolicy(
    providerSnapshot.data()?.cancellationPolicy,
  );
  const cancellationPolicyHistory = buildProviderCancellationPolicyHistory(
    versionsSnapshot.docs.map((doc) => doc.data()),
    providerCancellationPolicy,
    adminDefaultCancellationPolicy,
  );

  return {
    providerPolicy: parsePolicy(
      providerSnapshot.data()?.refundPolicy,
      "provider_default",
    ),
    adminDefaultCancellationPolicy,
    providerCancellationPolicy,
    cancellationPolicyHistory,
  };
}

function optionalBoundedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function optionalPositiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1
    ? value
    : null;
}

function optionalTimestampIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }
  return null;
}

function buildProviderCancellationPolicyHistory(
  rawDocs: readonly Record<string, unknown>[],
  activePolicy: ProviderCancellationPolicyDto | null,
  adminDefault: AdminDefaultCancellationPolicyDto,
): ProviderCancellationPolicyVersionDto[] {
  const byVersion = new Map<number, ProviderCancellationPolicyVersionDto>();
  const activeVersion = activePolicy?.policyVersion ?? null;

  for (const data of rawDocs) {
    const policyVersion = optionalPositiveInt(data.policyVersion);
    const mode = data.mode;
    const effectiveAt = optionalTimestampIso(data.effectiveAt);
    if (
      !policyVersion ||
      (mode !== "admin_default" && mode !== "provider_custom") ||
      !effectiveAt
    ) {
      continue;
    }

    const customHours =
      mode === "provider_custom" &&
        typeof data.cutoffHoursBeforeEvent === "number" &&
        Number.isSafeInteger(data.cutoffHoursBeforeEvent) &&
        data.cutoffHoursBeforeEvent >= CANCELLATION_CUTOFF_HOURS_MIN_HARD &&
        data.cutoffHoursBeforeEvent <= CANCELLATION_CUTOFF_HOURS_MAX_HARD
        ? data.cutoffHoursBeforeEvent
        : null;
    if (mode === "provider_custom" && customHours === null) continue;

    const effectiveHours =
      typeof data.effectiveCutoffHoursBeforeEvent === "number" &&
        Number.isSafeInteger(data.effectiveCutoffHoursBeforeEvent) &&
        data.effectiveCutoffHoursBeforeEvent >= CANCELLATION_CUTOFF_HOURS_MIN_HARD
        ? data.effectiveCutoffHoursBeforeEvent
        : customHours ?? adminDefault.defaultCutoffHoursBeforeEvent;

    const linkedAdminPolicyVersion = optionalPositiveInt(data.linkedAdminPolicyVersion);
    const changeSummary =
      optionalBoundedText(data.changeSummary, 500) ??
      (mode === "provider_custom" && customHours !== null
        ? `Custom cutoff set to ${formatCancellationCutoffDuration(customHours)} before event.`
        : linkedAdminPolicyVersion
          ? `Linked to Admin Default v${linkedAdminPolicyVersion}.`
          : "Linked to Admin Default cancellation policy.");

    byVersion.set(policyVersion, {
      policyVersion,
      mode,
      cutoffHoursBeforeEvent: customHours,
      effectiveCutoffHoursBeforeEvent: effectiveHours,
      linkedAdminPolicyVersion,
      changeNote: optionalBoundedText(
        data.changeNote,
        CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
      ),
      changeSummary,
      status: activeVersion === policyVersion ? "current" : "superseded",
      effectiveAt,
      supersededAt: optionalTimestampIso(data.supersededAt),
      updatedBy: optionalBoundedText(data.updatedBy, 128),
      updatedByLabel: optionalBoundedText(data.updatedByLabel, 160),
    });
  }

  if (activePolicy && !byVersion.has(activePolicy.policyVersion)) {
    const effectiveHours =
      activePolicy.mode === "provider_custom" && activePolicy.cutoffHoursBeforeEvent !== null
        ? activePolicy.cutoffHoursBeforeEvent
        : adminDefault.defaultCutoffHoursBeforeEvent;
    byVersion.set(activePolicy.policyVersion, {
      policyVersion: activePolicy.policyVersion,
      mode: activePolicy.mode,
      cutoffHoursBeforeEvent: activePolicy.cutoffHoursBeforeEvent,
      effectiveCutoffHoursBeforeEvent: effectiveHours,
      linkedAdminPolicyVersion: activePolicy.linkedAdminPolicyVersion ?? null,
      changeNote: activePolicy.changeNote ?? null,
      changeSummary:
        activePolicy.changeSummary ??
        (activePolicy.mode === "provider_custom" && activePolicy.cutoffHoursBeforeEvent !== null
          ? `Custom cutoff set to ${formatCancellationCutoffDuration(activePolicy.cutoffHoursBeforeEvent)} before event.`
          : "Linked to Admin Default cancellation policy."),
      status: "current",
      effectiveAt: activePolicy.effectiveAt,
      supersededAt: null,
      updatedBy: null,
      updatedByLabel: null,
    });
  }

  return [...byVersion.values()]
    .map((entry) => ({
      ...entry,
      status:
        activeVersion === entry.policyVersion
          ? ("current" as const)
          : ("superseded" as const),
    }))
    .sort((left, right) => right.policyVersion - left.policyVersion);
}

function parseProviderCancellationPolicy(
  value: unknown,
): ProviderCancellationPolicyDto | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value) || value.schemaVersion !== CANCELLATION_POLICY_SCHEMA_VERSION) {
    throw new Error("A stored cancellation policy is invalid.");
  }
  if (!Number.isSafeInteger(value.policyVersion) || (value.policyVersion as number) < 1) {
    throw new Error("A stored cancellation policy version is invalid.");
  }
  const effectiveAt = timestampIso(value.effectiveAt);
  const linkedAdminPolicyVersion = optionalPositiveInt(value.linkedAdminPolicyVersion);
  const changeNote = optionalBoundedText(
    value.changeNote,
    CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
  );
  const changeSummary = optionalBoundedText(value.changeSummary, 500);

  if (value.mode === "admin_default") {
    return {
      mode: "admin_default",
      cutoffHoursBeforeEvent: null,
      policyVersion: value.policyVersion as number,
      ...(linkedAdminPolicyVersion !== null ? {linkedAdminPolicyVersion} : {}),
      ...(changeNote !== null ? {changeNote} : {}),
      ...(changeSummary !== null ? {changeSummary} : {}),
      effectiveAt,
    };
  }
  if (value.mode === "provider_custom") {
    const hours = value.cutoffHoursBeforeEvent;
    if (
      typeof hours !== "number" ||
      !Number.isSafeInteger(hours) ||
      hours < CANCELLATION_CUTOFF_HOURS_MIN_HARD ||
      hours > CANCELLATION_CUTOFF_HOURS_MAX_HARD
    ) {
      throw new Error("A stored custom cancellation cutoff is invalid.");
    }
    return {
      mode: "provider_custom",
      cutoffHoursBeforeEvent: hours,
      policyVersion: value.policyVersion as number,
      ...(linkedAdminPolicyVersion !== null ? {linkedAdminPolicyVersion} : {}),
      ...(changeNote !== null ? {changeNote} : {}),
      ...(changeSummary !== null ? {changeSummary} : {}),
      effectiveAt,
    };
  }
  throw new Error("A stored cancellation policy mode is invalid.");
}

function parsePolicy(
  value: unknown,
  source: ProviderRefundPolicyDto["source"],
): ProviderRefundPolicyDto | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value) || value.schemaVersion !== REFUND_POLICY_SCHEMA_VERSION) {
    throw new Error("A stored refund policy is invalid.");
  }

  if (!Number.isSafeInteger(value.policyVersion) || (value.policyVersion as number) < 1) {
    throw new Error("A stored refund policy version is invalid.");
  }

  const rules = parseRules(value.rules);
  const terms = value.terms;
  if (
    terms !== null &&
    (typeof terms !== "string" || terms.length > REFUND_POLICY_TERMS_MAX_LENGTH)
  ) {
    throw new Error("Stored refund policy terms are invalid.");
  }

  return {
    source,
    rules,
    terms,
    version: value.policyVersion as number,
    effectiveAt: timestampIso(value.effectiveAt),
  };
}

function parseRules(value: unknown): readonly ProviderRefundRuleDto[] {
  if (!Array.isArray(value) || value.length !== REFUND_ELIGIBILITY_STAGES.length) {
    throw new Error("A stored refund policy must contain all three stages.");
  }

  const byStage = new Map<RefundEligibilityStage, number>();
  for (const candidate of value) {
    if (!isRecord(candidate) || !isStage(candidate.stage)) {
      throw new Error("A stored refund policy rule is invalid.");
    }
    if (
      !Number.isSafeInteger(candidate.refundBasisPoints) ||
      (candidate.refundBasisPoints as number) < REFUND_BASIS_POINTS_MIN ||
      (candidate.refundBasisPoints as number) > REFUND_BASIS_POINTS_MAX ||
      byStage.has(candidate.stage)
    ) {
      throw new Error("A stored refund percentage is invalid.");
    }
    byStage.set(candidate.stage, candidate.refundBasisPoints as number);
  }

  return REFUND_ELIGIBILITY_STAGES.map((stage) => ({
    stage,
    refundBasisPoints: byStage.get(stage)!,
  }));
}

function timestampIso(value: unknown): string {
  if (!(value instanceof Timestamp)) {
    throw new Error("A stored refund policy date is invalid.");
  }
  return value.toDate().toISOString();
}

function isStage(value: unknown): value is RefundEligibilityStage {
  return typeof value === "string" &&
    REFUND_ELIGIBILITY_STAGES.includes(value as RefundEligibilityStage);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireDocumentId(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`The ${field} is invalid.`);
  const normalized = value.trim();
  if (
    normalized.length < 1 ||
    normalized.length > 128 ||
    normalized.includes("/") ||
    !/^[A-Za-z0-9_-]+$/u.test(normalized)
  ) {
    throw new Error(`The ${field} is invalid.`);
  }
  return normalized;
}
