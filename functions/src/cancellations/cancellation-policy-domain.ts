import {Timestamp} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";

export const CANCELLATION_POLICY_SCHEMA_VERSION = 1 as const;
export const CANCELLATION_POLICY_SETTINGS_DOC_ID = "cancellationPolicy" as const;

export const CANCELLATION_CUTOFF_HOURS_MIN_HARD = 1;
export const CANCELLATION_CUTOFF_HOURS_MAX_HARD = 24 * 365;

export const DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS = 72;
export const DEFAULT_ADMIN_CANCELLATION_MIN_HOURS = 24;
export const DEFAULT_ADMIN_CANCELLATION_MAX_HOURS = 720;

export const CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH = 1_000;
export const CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH = 300;

export type ProviderCancellationPolicyMode =
  | "admin_default"
  | "provider_custom";

export type EffectiveCancellationPolicySourceKind =
  | "admin_default"
  | "provider_custom";

export type CancellationPolicyVersionStatus =
  | "current"
  | "superseded";

export type AdminDefaultCancellationPolicyDraft = {
  defaultCutoffHoursBeforeEvent: number;
  minCutoffHoursBeforeEvent: number;
  maxCutoffHoursBeforeEvent: number;
  guidanceNote: string | null;
  changeNote?: string | null;
};

export type AdminDefaultCancellationPolicy<TTimestamp = unknown> =
  AdminDefaultCancellationPolicyDraft & {
    schemaVersion: typeof CANCELLATION_POLICY_SCHEMA_VERSION;
    policyVersion: number;
    changeSummary?: string | null;
    updatedAt: TTimestamp | null;
    updatedBy: string | null;
    updatedByLabel?: string | null;
  };

export type ProviderCancellationPolicyDraft =
  | {mode: "admin_default"; changeNote?: string | null}
  | {mode: "provider_custom"; cutoffHoursBeforeEvent: number; changeNote?: string | null};

export type ProviderCancellationPolicy<TTimestamp = unknown> =
  | {
    schemaVersion: typeof CANCELLATION_POLICY_SCHEMA_VERSION;
    mode: "admin_default";
    policyVersion: number;
    linkedAdminPolicyVersion?: number | null;
    changeNote?: string | null;
    changeSummary?: string | null;
    effectiveAt: TTimestamp;
  }
  | {
    schemaVersion: typeof CANCELLATION_POLICY_SCHEMA_VERSION;
    mode: "provider_custom";
    cutoffHoursBeforeEvent: number;
    policyVersion: number;
    linkedAdminPolicyVersion?: number | null;
    changeNote?: string | null;
    changeSummary?: string | null;
    effectiveAt: TTimestamp;
  };

export type EffectiveCancellationPolicy = {
  sourceKind: EffectiveCancellationPolicySourceKind;
  cutoffHoursBeforeEvent: number;
  adminPolicyVersion: number;
  providerPolicyVersion: number | null;
  guidanceNote: string | null;
};

export type CancellationPolicySnapshot<TTimestamp = unknown> = {
  schemaVersion: typeof CANCELLATION_POLICY_SCHEMA_VERSION;
  sourceKind: EffectiveCancellationPolicySourceKind;
  cutoffHoursBeforeEvent: number;
  eventStartAt: TTimestamp;
  cancellationCutoffAt: TTimestamp;
  submittedPastCutoff: boolean;
  adminPolicyVersion: number;
  providerPolicyVersion: number | null;
  capturedAt: TTimestamp;
};

const ADMIN_DRAFT_FIELDS = new Set([
  "defaultCutoffHoursBeforeEvent",
  "minCutoffHoursBeforeEvent",
  "maxCutoffHoursBeforeEvent",
  "guidanceNote",
  "changeNote",
]);

const PROVIDER_DRAFT_FIELDS = new Set([
  "mode",
  "cutoffHoursBeforeEvent",
  "changeNote",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireHoursInteger(
  value: unknown,
  label: string,
  min = CANCELLATION_CUTOFF_HOURS_MIN_HARD,
  max = CANCELLATION_CUTOFF_HOURS_MAX_HARD,
  code: "invalid-argument" | "failed-precondition" = "invalid-argument",
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new HttpsError(code, `${label} must be a whole number of hours.`);
  }
  if (value < min || value > max) {
    throw new HttpsError(
      code,
      `${label} must be between ${min} and ${max} hours before the event.`,
    );
  }
  return value;
}

function parseOptionalPolicyText(
  value: unknown,
  label: string,
  maxLength: number,
  code: "invalid-argument" | "failed-precondition" = "invalid-argument",
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    throw new HttpsError(code, `${label} must be text.`);
  }
  if (
    /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\uFFFD]/u.test(
      value.replace(/\r\n|\n/gu, ""),
    )
  ) {
    throw new HttpsError(
      code,
      `${label} contains invalid control or invisible characters.`,
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) {
    throw new HttpsError(
      code,
      `${label} must be at most ${maxLength} characters.`,
    );
  }
  if (/(?:<\/?[a-zA-Z!/?][^>]*>|javascript\s*:)/iu.test(trimmed)) {
    throw new HttpsError(
      code,
      `${label} cannot contain HTML tags or script content.`,
    );
  }
  if ((trimmed.match(/\p{L}/gu) ?? []).length < 2) {
    throw new HttpsError(
      code,
      `${label} must contain readable words, not only numbers or symbols.`,
    );
  }
  if (/[!@#$%^&*_+=?~|\\:;]{3,}/u.test(trimmed)) {
    throw new HttpsError(
      code,
      `${label} cannot contain repeated special symbols.`,
    );
  }
  if (/(\p{L})\1{3,}/iu.test(trimmed)) {
    throw new HttpsError(
      code,
      `${label} cannot contain four or more repeated letters in a row.`,
    );
  }
  if (/(\d)\1{4,}/u.test(trimmed)) {
    throw new HttpsError(
      code,
      `${label} cannot contain five or more identical digits in a row.`,
    );
  }
  if (
    /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|fdsa|gfds|hgfd|jhgf|kjhg|lkjh|rewq|trew|ytre|uytr|iuyt|oiuy|poiu|vcxz|bvcx|nbvc|mnbv|qazw|wsxe|edcr|rfvt|dsad|sdad|adad)/iu.test(
      trimmed,
    )
  ) {
    throw new HttpsError(
      code,
      `Enter a clear, readable ${label.toLowerCase()}.`,
    );
  }
  return trimmed;
}

function parseOptionalGuidance(
  value: unknown,
  code: "invalid-argument" | "failed-precondition" = "invalid-argument",
): string | null {
  return parseOptionalPolicyText(
    value,
    "Cancellation guidance note",
    CANCELLATION_POLICY_GUIDANCE_MAX_LENGTH,
    code,
  );
}

export function parseOptionalChangeNote(
  value: unknown,
  code: "invalid-argument" | "failed-precondition" = "invalid-argument",
): string | null {
  return parseOptionalPolicyText(
    value,
    "Change note",
    CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
    code,
  );
}

export function formatCutoffDurationSummary(totalHours: number): string {
  const safe = Number.isFinite(totalHours) && totalHours > 0
    ? Math.trunc(totalHours)
    : 0;
  const days = Math.floor(safe / 24);
  const hours = safe % 24;
  const parts: string[] = [];
  if (days > 0) {
    parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  }
  if (hours > 0 || parts.length === 0) {
    parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  }
  return parts.join(" ");
}

export function hasAdminCancellationPolicyChanged(
  current: AdminDefaultCancellationPolicy<unknown>,
  draft: AdminDefaultCancellationPolicyDraft,
): boolean {
  return (
    current.defaultCutoffHoursBeforeEvent !== draft.defaultCutoffHoursBeforeEvent ||
    current.minCutoffHoursBeforeEvent !== draft.minCutoffHoursBeforeEvent ||
    current.maxCutoffHoursBeforeEvent !== draft.maxCutoffHoursBeforeEvent ||
    (current.guidanceNote ?? null) !== (draft.guidanceNote ?? null)
  );
}

export function buildAdminCancellationPolicyChangeSummary(
  previous: AdminDefaultCancellationPolicy<unknown> | null,
  next: AdminDefaultCancellationPolicyDraft,
): string {
  if (!previous) {
    return `Initial default policy published (${formatCutoffDurationSummary(next.defaultCutoffHoursBeforeEvent)}; allowed range ${formatCutoffDurationSummary(next.minCutoffHoursBeforeEvent)}–${formatCutoffDurationSummary(next.maxCutoffHoursBeforeEvent)}).`;
  }

  const changes: string[] = [];
  if (previous.defaultCutoffHoursBeforeEvent !== next.defaultCutoffHoursBeforeEvent) {
    changes.push(
      `Default cutoff changed from ${formatCutoffDurationSummary(previous.defaultCutoffHoursBeforeEvent)} to ${formatCutoffDurationSummary(next.defaultCutoffHoursBeforeEvent)}`,
    );
  }
  if (previous.minCutoffHoursBeforeEvent !== next.minCutoffHoursBeforeEvent) {
    changes.push(
      `Minimum cutoff changed from ${formatCutoffDurationSummary(previous.minCutoffHoursBeforeEvent)} to ${formatCutoffDurationSummary(next.minCutoffHoursBeforeEvent)}`,
    );
  }
  if (previous.maxCutoffHoursBeforeEvent !== next.maxCutoffHoursBeforeEvent) {
    changes.push(
      `Maximum cutoff changed from ${formatCutoffDurationSummary(previous.maxCutoffHoursBeforeEvent)} to ${formatCutoffDurationSummary(next.maxCutoffHoursBeforeEvent)}`,
    );
  }

  const prevNote = previous.guidanceNote ?? null;
  const nextNote = next.guidanceNote ?? null;
  if (prevNote !== nextNote) {
    if (!prevNote && nextNote) {
      changes.push("Guidance note added");
    } else if (prevNote && !nextNote) {
      changes.push("Guidance note removed");
    } else {
      changes.push("Guidance note updated");
    }
  }

  return changes.length > 0
    ? `${changes.join("; ")}.`
    : "Default cancellation policy updated.";
}

export function hasProviderCancellationPolicyChanged(
  current: ProviderCancellationPolicy<unknown>,
  draft: ProviderCancellationPolicyDraft,
): boolean {
  if (current.mode !== draft.mode) return true;
  if (current.mode === "admin_default" && draft.mode === "admin_default") {
    return false;
  }
  if (current.mode === "provider_custom" && draft.mode === "provider_custom") {
    return current.cutoffHoursBeforeEvent !== draft.cutoffHoursBeforeEvent;
  }
  return true;
}

export function buildProviderCancellationPolicyChangeSummary(
  previous: ProviderCancellationPolicy<unknown> | null,
  next: ProviderCancellationPolicyDraft,
  adminPolicy: AdminDefaultCancellationPolicy<unknown>,
): string {
  const adminDuration = formatCutoffDurationSummary(
    adminPolicy.defaultCutoffHoursBeforeEvent,
  );
  if (next.mode === "admin_default") {
    if (!previous) {
      return `Linked to Admin Default v${adminPolicy.policyVersion} (${adminDuration} before event).`;
    }
    if (previous.mode === "provider_custom") {
      return `Switched from custom cutoff (${formatCutoffDurationSummary(previous.cutoffHoursBeforeEvent)}) to Admin Default v${adminPolicy.policyVersion} (${adminDuration} before event).`;
    }
    return `Linked to Admin Default v${adminPolicy.policyVersion} (${adminDuration} before event).`;
  }

  const nextDuration = formatCutoffDurationSummary(next.cutoffHoursBeforeEvent);
  if (!previous) {
    return `Set custom cutoff to ${nextDuration} before event.`;
  }
  if (previous.mode === "admin_default") {
    return `Switched from Admin Default to custom cutoff (${nextDuration} before event).`;
  }
  return `Custom cutoff changed from ${formatCutoffDurationSummary(previous.cutoffHoursBeforeEvent)} to ${nextDuration} before event.`;
}

export function seededAdminCancellationPolicy(): AdminDefaultCancellationPolicy<Timestamp> {
  return {
    schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
    policyVersion: 1,
    defaultCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
    minCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
    maxCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
    guidanceNote: null,
    updatedAt: null,
    updatedBy: null,
  };
}

export function parseAdminCancellationPolicyDraft(
  value: unknown,
): AdminDefaultCancellationPolicyDraft {
  if (!isRecord(value)) {
    throw new HttpsError("invalid-argument", "Cancellation policy details are required.");
  }
  for (const key of Object.keys(value)) {
    if (!ADMIN_DRAFT_FIELDS.has(key)) {
      throw new HttpsError("invalid-argument", `Unsupported cancellation policy field: ${key}.`);
    }
  }

  const minCutoffHoursBeforeEvent = requireHoursInteger(
    value.minCutoffHoursBeforeEvent,
    "Minimum cancellation cutoff",
  );
  const maxCutoffHoursBeforeEvent = requireHoursInteger(
    value.maxCutoffHoursBeforeEvent,
    "Maximum cancellation cutoff",
  );
  if (minCutoffHoursBeforeEvent > maxCutoffHoursBeforeEvent) {
    throw new HttpsError(
      "invalid-argument",
      "Minimum cancellation cutoff cannot exceed maximum cancellation cutoff.",
    );
  }

  const defaultCutoffHoursBeforeEvent = requireHoursInteger(
    value.defaultCutoffHoursBeforeEvent,
    "Suggested default cancellation cutoff",
    minCutoffHoursBeforeEvent,
    maxCutoffHoursBeforeEvent,
  );

  const changeNote = parseOptionalChangeNote(value.changeNote);

  return {
    defaultCutoffHoursBeforeEvent,
    minCutoffHoursBeforeEvent,
    maxCutoffHoursBeforeEvent,
    guidanceNote: parseOptionalGuidance(value.guidanceNote),
    ...(changeNote !== null ? {changeNote} : {}),
  };
}

export function parseStoredAdminCancellationPolicy(
  value: unknown,
): AdminDefaultCancellationPolicy<Timestamp> {
  if (value === undefined || value === null) {
    return seededAdminCancellationPolicy();
  }
  if (!isRecord(value) || value.schemaVersion !== CANCELLATION_POLICY_SCHEMA_VERSION) {
    throw new HttpsError(
      "failed-precondition",
      "Stored platform cancellation policy is invalid.",
    );
  }
  if (!Number.isSafeInteger(value.policyVersion) || (value.policyVersion as number) < 1) {
    throw new HttpsError(
      "failed-precondition",
      "Stored platform cancellation policy version is invalid.",
    );
  }

  const minCutoffHoursBeforeEvent = requireHoursInteger(
    value.minCutoffHoursBeforeEvent,
    "Stored minimum cancellation cutoff",
    CANCELLATION_CUTOFF_HOURS_MIN_HARD,
    CANCELLATION_CUTOFF_HOURS_MAX_HARD,
    "failed-precondition",
  );
  const maxCutoffHoursBeforeEvent = requireHoursInteger(
    value.maxCutoffHoursBeforeEvent,
    "Stored maximum cancellation cutoff",
    CANCELLATION_CUTOFF_HOURS_MIN_HARD,
    CANCELLATION_CUTOFF_HOURS_MAX_HARD,
    "failed-precondition",
  );
  if (minCutoffHoursBeforeEvent > maxCutoffHoursBeforeEvent) {
    throw new HttpsError(
      "failed-precondition",
      "Stored platform cancellation policy bounds are invalid.",
    );
  }
  const defaultCutoffHoursBeforeEvent = requireHoursInteger(
    value.defaultCutoffHoursBeforeEvent,
    "Stored default cancellation cutoff",
    minCutoffHoursBeforeEvent,
    maxCutoffHoursBeforeEvent,
    "failed-precondition",
  );

  const updatedAt = value.updatedAt instanceof Timestamp ? value.updatedAt : null;
  const updatedBy = typeof value.updatedBy === "string" && value.updatedBy.trim()
    ? value.updatedBy.trim()
    : null;
  const updatedByLabel = typeof value.updatedByLabel === "string" && value.updatedByLabel.trim()
    ? value.updatedByLabel.trim().slice(0, 160)
    : null;
  const changeNote = value.changeNote !== undefined
    ? parseOptionalChangeNote(value.changeNote, "failed-precondition")
    : undefined;
  const changeSummary = typeof value.changeSummary === "string" && value.changeSummary.trim()
    ? value.changeSummary.trim().slice(0, 500)
    : undefined;

  return {
    schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
    policyVersion: value.policyVersion as number,
    defaultCutoffHoursBeforeEvent,
    minCutoffHoursBeforeEvent,
    maxCutoffHoursBeforeEvent,
    guidanceNote: parseOptionalGuidance(value.guidanceNote, "failed-precondition"),
    ...(changeNote !== undefined ? {changeNote} : {}),
    ...(changeSummary !== undefined ? {changeSummary} : {}),
    updatedAt,
    updatedBy,
    ...(updatedByLabel !== null ? {updatedByLabel} : {}),
  };
}

export function parseProviderCancellationPolicyDraft(
  value: unknown,
  adminPolicy: AdminDefaultCancellationPolicy<unknown>,
): ProviderCancellationPolicyDraft {
  if (!isRecord(value)) {
    throw new HttpsError("invalid-argument", "Provider cancellation policy is required.");
  }
  for (const key of Object.keys(value)) {
    if (!PROVIDER_DRAFT_FIELDS.has(key)) {
      throw new HttpsError("invalid-argument", `Unsupported cancellation policy field: ${key}.`);
    }
  }

  const changeNote = parseOptionalChangeNote(value.changeNote);

  if (value.mode === "admin_default") {
    if (value.cutoffHoursBeforeEvent !== undefined && value.cutoffHoursBeforeEvent !== null) {
      throw new HttpsError(
        "invalid-argument",
        "Custom cancellation hours must not be provided when applying the Admin default.",
      );
    }
    return {
      mode: "admin_default",
      ...(changeNote !== null ? {changeNote} : {}),
    };
  }

  if (value.mode === "provider_custom") {
    const cutoffHoursBeforeEvent = requireHoursInteger(
      value.cutoffHoursBeforeEvent,
      "Custom cancellation cutoff",
      adminPolicy.minCutoffHoursBeforeEvent,
      adminPolicy.maxCutoffHoursBeforeEvent,
    );
    return {
      mode: "provider_custom",
      cutoffHoursBeforeEvent,
      ...(changeNote !== null ? {changeNote} : {}),
    };
  }

  throw new HttpsError(
    "invalid-argument",
    "Cancellation policy mode must be admin_default or provider_custom.",
  );
}

export function parseStoredProviderCancellationPolicy(
  value: unknown,
): ProviderCancellationPolicy<Timestamp> | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || value.schemaVersion !== CANCELLATION_POLICY_SCHEMA_VERSION) {
    throw new HttpsError(
      "failed-precondition",
      "Stored Provider cancellation policy is invalid.",
    );
  }
  if (!Number.isSafeInteger(value.policyVersion) || (value.policyVersion as number) < 1) {
    throw new HttpsError(
      "failed-precondition",
      "Stored Provider cancellation policy version is invalid.",
    );
  }
  if (!(value.effectiveAt instanceof Timestamp)) {
    throw new HttpsError(
      "failed-precondition",
      "Stored Provider cancellation policy timestamp is invalid.",
    );
  }

  const linkedAdminPolicyVersion =
    typeof value.linkedAdminPolicyVersion === "number" &&
      Number.isSafeInteger(value.linkedAdminPolicyVersion) &&
      value.linkedAdminPolicyVersion >= 1
      ? value.linkedAdminPolicyVersion
      : undefined;
  const changeNote = value.changeNote !== undefined
    ? parseOptionalChangeNote(value.changeNote, "failed-precondition")
    : undefined;
  const changeSummary = typeof value.changeSummary === "string" && value.changeSummary.trim()
    ? value.changeSummary.trim().slice(0, 500)
    : undefined;

  if (value.mode === "admin_default") {
    return {
      schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
      mode: "admin_default",
      policyVersion: value.policyVersion as number,
      ...(linkedAdminPolicyVersion !== undefined ? {linkedAdminPolicyVersion} : {}),
      ...(changeNote !== undefined ? {changeNote} : {}),
      ...(changeSummary !== undefined ? {changeSummary} : {}),
      effectiveAt: value.effectiveAt,
    };
  }

  if (value.mode === "provider_custom") {
    const cutoffHoursBeforeEvent = requireHoursInteger(
      value.cutoffHoursBeforeEvent,
      "Stored Provider cancellation cutoff",
      CANCELLATION_CUTOFF_HOURS_MIN_HARD,
      CANCELLATION_CUTOFF_HOURS_MAX_HARD,
      "failed-precondition",
    );
    return {
      schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
      mode: "provider_custom",
      cutoffHoursBeforeEvent,
      policyVersion: value.policyVersion as number,
      ...(linkedAdminPolicyVersion !== undefined ? {linkedAdminPolicyVersion} : {}),
      ...(changeNote !== undefined ? {changeNote} : {}),
      ...(changeSummary !== undefined ? {changeSummary} : {}),
      effectiveAt: value.effectiveAt,
    };
  }

  throw new HttpsError(
    "failed-precondition",
    "Stored Provider cancellation policy mode is invalid.",
  );
}

export function resolveEffectiveCancellationPolicy(
  providerPolicy: ProviderCancellationPolicy<unknown> | null,
  adminPolicy: AdminDefaultCancellationPolicy<unknown>,
): EffectiveCancellationPolicy {
  if (providerPolicy?.mode === "provider_custom") {
    return {
      sourceKind: "provider_custom",
      cutoffHoursBeforeEvent: providerPolicy.cutoffHoursBeforeEvent,
      adminPolicyVersion: adminPolicy.policyVersion,
      providerPolicyVersion: providerPolicy.policyVersion,
      guidanceNote: adminPolicy.guidanceNote,
    };
  }

  return {
    sourceKind: "admin_default",
    cutoffHoursBeforeEvent: adminPolicy.defaultCutoffHoursBeforeEvent,
    adminPolicyVersion: adminPolicy.policyVersion,
    providerPolicyVersion: providerPolicy?.policyVersion ?? null,
    guidanceNote: adminPolicy.guidanceNote,
  };
}

export function buildCancellationPolicySnapshot(input: {
  effective: EffectiveCancellationPolicy;
  eventStartAt: Date | Timestamp;
  submittedAt: Date | Timestamp;
  capturedAt: Timestamp;
}): CancellationPolicySnapshot<Timestamp> {
  const eventStartTs = input.eventStartAt instanceof Timestamp
    ? input.eventStartAt
    : Timestamp.fromDate(input.eventStartAt);
  const submittedMs = input.submittedAt instanceof Timestamp
    ? input.submittedAt.toMillis()
    : input.submittedAt.getTime();

  const cutoffMs =
    eventStartTs.toMillis() - input.effective.cutoffHoursBeforeEvent * 3_600_000;
  const cancellationCutoffAt = Timestamp.fromMillis(cutoffMs);

  return {
    schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
    sourceKind: input.effective.sourceKind,
    cutoffHoursBeforeEvent: input.effective.cutoffHoursBeforeEvent,
    eventStartAt: eventStartTs,
    cancellationCutoffAt,
    submittedPastCutoff: submittedMs >= cutoffMs,
    adminPolicyVersion: input.effective.adminPolicyVersion,
    providerPolicyVersion: input.effective.providerPolicyVersion,
    capturedAt: input.capturedAt,
  };
}

export function parseStoredCancellationPolicySnapshot(
  value: unknown,
): CancellationPolicySnapshot<Timestamp> | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || value.schemaVersion !== CANCELLATION_POLICY_SCHEMA_VERSION) {
    throw new HttpsError(
      "failed-precondition",
      "Stored booking cancellation cutoff snapshot is invalid.",
    );
  }
  const sourceKind = value.sourceKind;
  if (sourceKind !== "admin_default" && sourceKind !== "provider_custom") {
    throw new HttpsError(
      "failed-precondition",
      "Stored booking cancellation cutoff source is invalid.",
    );
  }
  const cutoffHoursBeforeEvent = requireHoursInteger(
    value.cutoffHoursBeforeEvent,
    "Stored booking cancellation cutoff",
    CANCELLATION_CUTOFF_HOURS_MIN_HARD,
    CANCELLATION_CUTOFF_HOURS_MAX_HARD,
    "failed-precondition",
  );
  if (
    !(value.eventStartAt instanceof Timestamp) ||
    !(value.cancellationCutoffAt instanceof Timestamp) ||
    !(value.capturedAt instanceof Timestamp) ||
    typeof value.submittedPastCutoff !== "boolean" ||
    !Number.isSafeInteger(value.adminPolicyVersion) ||
    (value.adminPolicyVersion as number) < 1
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Stored booking cancellation cutoff timestamps are invalid.",
    );
  }
  const providerPolicyVersion =
    value.providerPolicyVersion === null
      ? null
      : Number.isSafeInteger(value.providerPolicyVersion) &&
          (value.providerPolicyVersion as number) >= 1
        ? (value.providerPolicyVersion as number)
        : null;

  return {
    schemaVersion: CANCELLATION_POLICY_SCHEMA_VERSION,
    sourceKind,
    cutoffHoursBeforeEvent,
    eventStartAt: value.eventStartAt,
    cancellationCutoffAt: value.cancellationCutoffAt,
    submittedPastCutoff: value.submittedPastCutoff,
    adminPolicyVersion: value.adminPolicyVersion as number,
    providerPolicyVersion,
    capturedAt: value.capturedAt,
  };
}
