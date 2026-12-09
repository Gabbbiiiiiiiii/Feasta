/** Confirm server acknowledgement before any UI reports a saved package. */
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_DRAFT_RESPONSE");
  return value as Record<string, unknown>;
}
function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
}
type PackageMutationStatus = "draft" | "published" | "archived";
export function validatePackageMutationResponse(
  value: unknown,
  status: PackageMutationStatus | readonly PackageMutationStatus[],
  packageId?: unknown,
): void {
  const result = record(value);
  const allowedStatuses = Array.isArray(status) ? status : [status];
  if (
    result.success !== true ||
    typeof result.status !== "string" ||
    !allowedStatuses.includes(result.status as PackageMutationStatus) ||
    !identifier(result.packageId) ||
    (packageId !== undefined && result.packageId !== packageId)
  ) {
    throw new Error("INVALID_DRAFT_RESPONSE");
  }
}
export function validateV2DraftResponse(value: unknown, expected: {
  kind: "create" | "update" | "complete";
  packageId?: string; revision?: number; editorDraftId?: string; status?: "draft" | "published";
}): void {
  const result = record(value);
  const expectedPackageRevision = expected.kind === "update" ? (expected.revision ?? 0) + 1 : 1;
  const expectedStatus = expected.kind === "update" ? (expected.status ?? "draft") : "draft";
  if (result.status !== expectedStatus || !identifier(result.packageId) || result.packageRevision !== expectedPackageRevision ||
      (expected.packageId !== undefined && result.packageId !== expected.packageId)) throw new Error("INVALID_DRAFT_RESPONSE");
  if (expected.kind === "complete") {
    if (result.editorDraftId !== expected.editorDraftId || result.editorDraftRevision !== (expected.revision ?? 0) + 1) throw new Error("INVALID_DRAFT_RESPONSE");
  } else if (result.success !== true || result.sharedContractVersion !== 2) throw new Error("INVALID_DRAFT_RESPONSE");
}
