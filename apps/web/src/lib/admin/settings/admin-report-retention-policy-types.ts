export const DEFAULT_REVENUE_REPORT_RETENTION_YEARS = 3;
export const MIN_REVENUE_REPORT_RETENTION_YEARS = 1;
export const MAX_REVENUE_REPORT_RETENTION_YEARS = 10;
export const REVENUE_REPORT_RETENTION_PRESET_YEARS = [3, 5, 7, 10] as const;

export type AdminReportRetentionPolicySettings = {
  defaultRetentionYears: number;
  schemaVersion: 1;
  isPublic: false;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type UpdateAdminReportRetentionPolicyInput = {
  defaultRetentionYears: number;
  internalReason: string;
};

export type UpdateAdminReportRetentionPolicyResult = {
  settings: AdminReportRetentionPolicySettings;
  changed: boolean;
};

export function validateAdminReportRetentionPolicyUpdate(
  input: unknown,
): UpdateAdminReportRetentionPolicyInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid report retention policy update.");
  }
  const record = input as Record<string, unknown>;
  const years = record.defaultRetentionYears;
  if (
    typeof years !== "number" ||
    !Number.isInteger(years) ||
    years < MIN_REVENUE_REPORT_RETENTION_YEARS ||
    years > MAX_REVENUE_REPORT_RETENTION_YEARS
  ) {
    throw new Error(
      `Choose a default retention period between ${MIN_REVENUE_REPORT_RETENTION_YEARS} and ${MAX_REVENUE_REPORT_RETENTION_YEARS} years.`,
    );
  }
  const reason =
    typeof record.internalReason === "string"
      ? record.internalReason.trim()
      : "";
  if (reason.length < 10 || reason.length > 1000) {
    throw new Error(
      "Enter an internal administrative reason of 10 to 1000 characters.",
    );
  }
  return {
    defaultRetentionYears: years,
    internalReason: reason,
  };
}
