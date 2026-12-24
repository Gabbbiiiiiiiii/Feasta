import type {DocumentData} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {authorizeProviderForPackageManagement} from "../packages/package-domain.js";
import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {createIdempotencyKey, executeIdempotently} from "../shared/idempotency.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireString} from "../shared/validation.js";
import {
  buildNextRefundPolicy,
  buildUnifiedCutoffRefundRules,
  parseStoredRefundPolicy,
} from "../refund-policies/refund-policy-domain.js";
import {
  buildAdminCancellationPolicyChangeSummary,
  buildProviderCancellationPolicyChangeSummary,
  CANCELLATION_POLICY_SCHEMA_VERSION,
  CANCELLATION_POLICY_SETTINGS_DOC_ID,
  formatCutoffDurationSummary,
  hasAdminCancellationPolicyChanged,
  hasProviderCancellationPolicyChanged,
  parseAdminCancellationPolicyDraft,
  parseProviderCancellationPolicyDraft,
  parseStoredAdminCancellationPolicy,
  parseStoredProviderCancellationPolicy,
  type AdminDefaultCancellationPolicyDraft,
} from "./cancellation-policy-domain.js";

const ADMIN_INPUT_FIELDS = new Set([
  "policy",
  "idempotencyKey",
]);

const PROVIDER_INPUT_FIELDS = new Set([
  "policy",
  "idempotencyKey",
]);

const SAFE_DOCUMENT_ID = /^[A-Za-z0-9_-]{1,128}$/u;

function requireInputObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpsError("invalid-argument", "Request payload must be an object.");
  }
  return value as Record<string, unknown>;
}

function rejectUnknownFields(
  input: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): void {
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) {
      throw new HttpsError("invalid-argument", `Unsupported field: ${key}.`);
    }
  }
}

function requireCanonicalProviderId(userData: DocumentData | undefined): string {
  const providerId = typeof userData?.providerId === "string"
    ? userData.providerId.trim()
    : "";
  if (!providerId || !SAFE_DOCUMENT_ID.test(providerId)) {
    throw new HttpsError(
      "failed-precondition",
      "Your Provider account is not linked to an active business profile.",
    );
  }
  return providerId;
}

export const updateAdminDefaultCancellationPolicy = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.admin]);
    await enforceCallableRateLimit(request, {
      scope: "cancellationPolicy.updateAdminDefault",
      limit: 30,
      windowSeconds: 60 * 60,
    });

    const input = requireInputObject(request.data);
    rejectUnknownFields(input, ADMIN_INPUT_FIELDS);

    const draft = parseAdminCancellationPolicyDraft(input.policy);
    const clientIdempotencyKey = requireString(input.idempotencyKey, "idempotencyKey", {
      minLength: 8,
      maxLength: 200,
    });

    const executionKey = createIdempotencyKey({
      operation: "updateAdminDefaultCancellationPolicy",
      actorId: actor.uid,
      clientKey: clientIdempotencyKey,
      payload: {policy: draft},
    });

    const execution = await executeIdempotently({
      key: executionKey,
      operation: "updateAdminDefaultCancellationPolicy",
      actorId: actor.uid,
      handler: () => saveAdminDefaultPolicy({actorUid: actor.uid, draft}),
    });

    return {
      ...execution.result,
      idempotentReplay: execution.replayed,
    };
  },
);

export const saveProviderCancellationPolicy = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "cancellationPolicy.saveProviderPolicy",
      limit: 30,
      windowSeconds: 60 * 60,
    });

    const input = requireInputObject(request.data);
    rejectUnknownFields(input, PROVIDER_INPUT_FIELDS);

    const clientIdempotencyKey = requireString(input.idempotencyKey, "idempotencyKey", {
      minLength: 8,
      maxLength: 200,
    });

    const executionKey = createIdempotencyKey({
      operation: "saveProviderCancellationPolicy",
      actorId: actor.uid,
      clientKey: clientIdempotencyKey,
      payload: {policy: input.policy ?? null},
    });

    const execution = await executeIdempotently({
      key: executionKey,
      operation: "saveProviderCancellationPolicy",
      actorId: actor.uid,
      handler: () =>
        persistProviderCancellationPolicy({
          actorUid: actor.uid,
          rawPolicy: input.policy,
        }),
    });

    return {
      ...execution.result,
      idempotentReplay: execution.replayed,
    };
  },
);

function actorDisplayLabel(
  userData: DocumentData | undefined,
  fallbackLabel?: string | null,
): string | null {
  const fullName = typeof userData?.fullName === "string" ? userData.fullName.trim() : "";
  if (fullName) return fullName.slice(0, 160);
  const first = typeof userData?.firstName === "string" ? userData.firstName.trim() : "";
  const last = typeof userData?.lastName === "string" ? userData.lastName.trim() : "";
  const combined = [first, last].filter(Boolean).join(" ").trim();
  if (combined) return combined.slice(0, 160);
  const email = typeof userData?.email === "string" ? userData.email.trim() : "";
  if (email) return email.slice(0, 160);
  const fallback = typeof fallbackLabel === "string" ? fallbackLabel.trim() : "";
  return fallback ? fallback.slice(0, 160) : null;
}

async function saveAdminDefaultPolicy(input: {
  actorUid: string;
  draft: AdminDefaultCancellationPolicyDraft;
}): Promise<Record<string, unknown>> {
  const settingsRef = db
    .collection("appSettings")
    .doc(CANCELLATION_POLICY_SETTINGS_DOC_ID);
  const actorRef = db.collection("users").doc(input.actorUid);

  return db.runTransaction(async (transaction) => {
    const [existingSnap, actorSnap] = await transaction.getAll(
      settingsRef,
      actorRef,
    );
    const current = existingSnap.exists
      ? parseStoredAdminCancellationPolicy(existingSnap.data())
      : null;

    if (current && !hasAdminCancellationPolicyChanged(current, input.draft)) {
      throw new HttpsError(
        "invalid-argument",
        "No changes detected. Update the cutoff hours, allowed range, or guidance note before saving a new version.",
      );
    }

    const currentVersionRef = current
      ? settingsRef.collection("versions").doc(String(current.policyVersion))
      : null;
    const currentVersionSnap = currentVersionRef
      ? await transaction.get(currentVersionRef)
      : null;

    const nextVersion = current ? current.policyVersion + 1 : 1;
    const timestamp = serverTimestamp();
    const updatedByLabel = actorDisplayLabel(actorSnap.data());
    const changeNote = input.draft.changeNote ?? null;
    const changeSummary = buildAdminCancellationPolicyChangeSummary(
      current,
      input.draft,
    );

    const nextDoc = {
      schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
      policyVersion: nextVersion,
      defaultCutoffHoursBeforeEvent: input.draft.defaultCutoffHoursBeforeEvent,
      minCutoffHoursBeforeEvent: input.draft.minCutoffHoursBeforeEvent,
      maxCutoffHoursBeforeEvent: input.draft.maxCutoffHoursBeforeEvent,
      guidanceNote: input.draft.guidanceNote,
      changeNote,
      changeSummary,
      isPublic: false,
      updatedAt: timestamp,
      updatedBy: input.actorUid,
      updatedByLabel,
    };

    const nextVersionRef = settingsRef
      .collection("versions")
      .doc(String(nextVersion));

    if (current && currentVersionRef) {
      if (currentVersionSnap?.exists) {
        transaction.update(currentVersionRef, {
          status: "superseded",
          supersededAt: timestamp,
        });
      } else {
        transaction.set(currentVersionRef, {
          schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
          policyVersion: current.policyVersion,
          defaultCutoffHoursBeforeEvent: current.defaultCutoffHoursBeforeEvent,
          minCutoffHoursBeforeEvent: current.minCutoffHoursBeforeEvent,
          maxCutoffHoursBeforeEvent: current.maxCutoffHoursBeforeEvent,
          guidanceNote: current.guidanceNote,
          changeNote: current.changeNote ?? null,
          changeSummary:
            current.changeSummary ??
            `Recorded policy snapshot (${formatCutoffDurationSummary(current.defaultCutoffHoursBeforeEvent)}; allowed range ${formatCutoffDurationSummary(current.minCutoffHoursBeforeEvent)}–${formatCutoffDurationSummary(current.maxCutoffHoursBeforeEvent)}).`,
          status: "superseded",
          effectiveAt: current.updatedAt ?? timestamp,
          supersededAt: timestamp,
          updatedBy: current.updatedBy,
          updatedByLabel: current.updatedByLabel ?? null,
        });
      }
    }

    transaction.set(settingsRef, nextDoc);
    transaction.set(nextVersionRef, {
      schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
      policyVersion: nextVersion,
      defaultCutoffHoursBeforeEvent: input.draft.defaultCutoffHoursBeforeEvent,
      minCutoffHoursBeforeEvent: input.draft.minCutoffHoursBeforeEvent,
      maxCutoffHoursBeforeEvent: input.draft.maxCutoffHoursBeforeEvent,
      guidanceNote: input.draft.guidanceNote,
      changeNote,
      changeSummary,
      status: "current",
      effectiveAt: timestamp,
      supersededAt: null,
      updatedBy: input.actorUid,
      updatedByLabel,
    });

    writeAuditLogInTransaction(transaction, {
      actorId: input.actorUid,
      actorRole: "admin",
      action: "cancellation_policy.admin_default_updated",
      targetCollection: "appSettings",
      targetId: CANCELLATION_POLICY_SETTINGS_DOC_ID,
      before: current
        ? {
            policyVersion: current.policyVersion,
            defaultCutoffHoursBeforeEvent: current.defaultCutoffHoursBeforeEvent,
            minCutoffHoursBeforeEvent: current.minCutoffHoursBeforeEvent,
            maxCutoffHoursBeforeEvent: current.maxCutoffHoursBeforeEvent,
            guidanceNote: current.guidanceNote,
          }
        : null,
      after: {
        policyVersion: nextVersion,
        defaultCutoffHoursBeforeEvent: input.draft.defaultCutoffHoursBeforeEvent,
        minCutoffHoursBeforeEvent: input.draft.minCutoffHoursBeforeEvent,
        maxCutoffHoursBeforeEvent: input.draft.maxCutoffHoursBeforeEvent,
        guidanceNote: input.draft.guidanceNote,
        changeNote,
        changeSummary,
      },
      metadata: {
        updatedByLabel,
      },
    });

    return {
      success: true,
      policyVersion: nextVersion,
      defaultCutoffHoursBeforeEvent: input.draft.defaultCutoffHoursBeforeEvent,
      minCutoffHoursBeforeEvent: input.draft.minCutoffHoursBeforeEvent,
      maxCutoffHoursBeforeEvent: input.draft.maxCutoffHoursBeforeEvent,
      guidanceNote: input.draft.guidanceNote,
      changeNote,
      changeSummary,
      updatedByLabel,
      updatedAt: new Date().toISOString(),
    };
  });
}

async function persistProviderCancellationPolicy(input: {
  actorUid: string;
  rawPolicy: unknown;
}): Promise<Record<string, unknown>> {
  const userRef = db.collection("users").doc(input.actorUid);
  const adminPolicyRef = db
    .collection("appSettings")
    .doc(CANCELLATION_POLICY_SETTINGS_DOC_ID);

  return db.runTransaction(async (transaction) => {
    const [userSnap, adminPolicySnap] = await transaction.getAll(
      userRef,
      adminPolicyRef,
    );

    const providerId = requireCanonicalProviderId(userSnap.data());
    const providerRef = db.collection("providers").doc(providerId);
    const providerSnap = await transaction.get(providerRef);

    const provider = authorizeProviderForPackageManagement({
      actorUid: input.actorUid,
      providerSnapshot: providerSnap,
    });

    const adminPolicy = parseStoredAdminCancellationPolicy(
      adminPolicySnap.exists ? adminPolicySnap.data() : null,
    );

    const draft = parseProviderCancellationPolicyDraft(input.rawPolicy, adminPolicy);
    const current = parseStoredProviderCancellationPolicy(
      provider.providerData.cancellationPolicy,
    );

    if (current && !hasProviderCancellationPolicyChanged(current, draft)) {
      throw new HttpsError(
        "invalid-argument",
        draft.mode === "admin_default"
          ? "Your account is already using the Admin Default cancellation policy."
          : "No changes detected. Update your custom cancellation cutoff before saving a new version.",
      );
    }

    const currentVersionRef = current
      ? providerRef
          .collection("cancellationPolicyVersions")
          .doc(String(current.policyVersion))
      : null;
    const currentVersionSnap = currentVersionRef
      ? await transaction.get(currentVersionRef)
      : null;

    const nextVersion = current ? current.policyVersion + 1 : 1;
    const timestamp = serverTimestamp();
    const updatedByLabel = actorDisplayLabel(
      userSnap.data(),
      typeof provider.providerData.businessName === "string"
        ? provider.providerData.businessName
        : null,
    );
    const changeNote = draft.changeNote ?? null;
    const changeSummary = buildProviderCancellationPolicyChangeSummary(
      current,
      draft,
      adminPolicy,
    );

    const nextPolicy = draft.mode === "admin_default"
      ? {
          schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
          mode: "admin_default" as const,
          policyVersion: nextVersion,
          linkedAdminPolicyVersion: adminPolicy.policyVersion,
          changeNote,
          changeSummary,
          effectiveAt: timestamp,
        }
      : {
          schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
          mode: "provider_custom" as const,
          cutoffHoursBeforeEvent: draft.cutoffHoursBeforeEvent,
          policyVersion: nextVersion,
          linkedAdminPolicyVersion: adminPolicy.policyVersion,
          changeNote,
          changeSummary,
          effectiveAt: timestamp,
        };

    const effectiveCutoffHoursBeforeEvent =
      nextPolicy.mode === "provider_custom"
        ? nextPolicy.cutoffHoursBeforeEvent
        : adminPolicy.defaultCutoffHoursBeforeEvent;

    const existingRefundPolicy = parseStoredRefundPolicy(
      provider.providerData.refundPolicy,
      "Provider refund policy",
    );

    const providerUpdates: Record<string, unknown> = {
      cancellationPolicy: nextPolicy,
      updatedAt: timestamp,
    };

    if (existingRefundPolicy) {
      const syncedRules = buildUnifiedCutoffRefundRules({
        beforeCutoffBasisPoints:
          existingRefundPolicy.rules[0].refundBasisPoints,
        effectiveCutoffHoursBeforeEvent,
      });
      const rulesChanged = syncedRules.some(
        (rule, index) =>
          existingRefundPolicy.rules[index]?.refundBasisPoints !==
            rule.refundBasisPoints,
      );
      if (rulesChanged) {
        providerUpdates.refundPolicy = buildNextRefundPolicy({
          currentPolicyVersion: existingRefundPolicy.policyVersion,
          draft: {
            rules: syncedRules,
            terms: existingRefundPolicy.terms,
          },
          effectiveAt: timestamp,
        });
      }
    }

    const nextVersionRef = providerRef
      .collection("cancellationPolicyVersions")
      .doc(String(nextVersion));

    if (current && currentVersionRef) {
      if (currentVersionSnap?.exists) {
        transaction.update(currentVersionRef, {
          status: "superseded",
          supersededAt: timestamp,
        });
      } else {
        const priorEffectiveHours = current.mode === "provider_custom"
          ? current.cutoffHoursBeforeEvent
          : adminPolicy.defaultCutoffHoursBeforeEvent;
        transaction.set(currentVersionRef, {
          schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
          policyVersion: current.policyVersion,
          mode: current.mode,
          cutoffHoursBeforeEvent:
            current.mode === "provider_custom"
              ? current.cutoffHoursBeforeEvent
              : null,
          effectiveCutoffHoursBeforeEvent: priorEffectiveHours,
          linkedAdminPolicyVersion: current.linkedAdminPolicyVersion ?? null,
          changeNote: current.changeNote ?? null,
          changeSummary:
            current.changeSummary ??
            (current.mode === "provider_custom"
              ? `Recorded custom cutoff (${formatCutoffDurationSummary(current.cutoffHoursBeforeEvent)} before event).`
              : "Linked to Admin Default cancellation policy."),
          status: "superseded",
          effectiveAt: current.effectiveAt,
          supersededAt: timestamp,
          updatedBy: input.actorUid,
          updatedByLabel,
        });
      }
    }

    transaction.update(providerRef, providerUpdates);
    transaction.set(nextVersionRef, {
      schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
      policyVersion: nextVersion,
      mode: nextPolicy.mode,
      cutoffHoursBeforeEvent:
        nextPolicy.mode === "provider_custom"
          ? nextPolicy.cutoffHoursBeforeEvent
          : null,
      effectiveCutoffHoursBeforeEvent,
      linkedAdminPolicyVersion: adminPolicy.policyVersion,
      changeNote,
      changeSummary,
      status: "current",
      effectiveAt: timestamp,
      supersededAt: null,
      updatedBy: input.actorUid,
      updatedByLabel,
    });

    writeAuditLogInTransaction(transaction, {
      actorId: input.actorUid,
      actorRole: "provider",
      action: "cancellation_policy.provider_updated",
      targetCollection: "providers",
      targetId: provider.providerId,
      before: current
        ? {
            mode: current.mode,
            cutoffHoursBeforeEvent:
              current.mode === "provider_custom"
                ? current.cutoffHoursBeforeEvent
                : null,
            policyVersion: current.policyVersion,
          }
        : null,
      after: {
        mode: nextPolicy.mode,
        cutoffHoursBeforeEvent:
          nextPolicy.mode === "provider_custom"
            ? nextPolicy.cutoffHoursBeforeEvent
            : null,
        policyVersion: nextVersion,
        linkedAdminPolicyVersion: adminPolicy.policyVersion,
        changeNote,
        changeSummary,
      },
      metadata: {
        providerId: provider.providerId,
        adminPolicyVersion: adminPolicy.policyVersion,
        updatedByLabel,
      },
    });

    return {
      success: true,
      providerId: provider.providerId,
      mode: nextPolicy.mode,
      cutoffHoursBeforeEvent:
        nextPolicy.mode === "provider_custom"
          ? nextPolicy.cutoffHoursBeforeEvent
          : null,
      effectiveCutoffHoursBeforeEvent,
      policyVersion: nextVersion,
      linkedAdminPolicyVersion: adminPolicy.policyVersion,
      changeNote,
      changeSummary,
    };
  });
}
