import {arrangedPaymentView} from "@/lib/payments/arranged-payment-view";

type StoredRecord = Readonly<Record<string, unknown>>;
type EligibilityProjection =
  | {kind: "legacy"}
  | {kind: "invalid"}
  | {kind: "canonical"; mode: "minimum_or_full" | "minimum_only" | "full_only";
      reason: string; depositMinimumNoticeHours: number | null};

/** Project the server's frozen decision. Never use the browser or checkout clock. */
export function customerInitialPaymentEligibility(request: StoredRecord): EligibilityProjection {
  if (request.initialPaymentEligibilitySchemaVersion == null && request.initialPaymentEligibility == null &&
    request.bookingPaymentPolicySnapshot == null) return {kind: "legacy"};
  const data = request.initialPaymentEligibility as StoredRecord | null;
  const schemaVersion = request.initialPaymentEligibilitySchemaVersion;
  const submissionBasedV2 = schemaVersion === 2;
  const submissionBasedV3 = schemaVersion === 3;
  const submissionBased = submissionBasedV2 || submissionBasedV3;
  const isDepositMode = data?.mode === "minimum_or_full" || data?.mode === "minimum_only";
  if ((!submissionBased && schemaVersion !== 1) || !data ||
    typeof data !== "object" || Array.isArray(data) ||
    (data.mode !== "minimum_or_full" && data.mode !== "minimum_only" && data.mode !== "full_only") ||
    data.depositEligible !== isDepositMode ||
    typeof data.depositAllowed !== "boolean" ||
    !["deposit_eligible", "package_full_payment", "deposit_disabled", "short_notice"].includes(String(data.reason)) ||
    (data.reason === "deposit_eligible") !== data.depositEligible ||
    ((data.reason === "deposit_eligible" || data.reason === "short_notice") && data.depositAllowed !== true) ||
    (data.reason === "deposit_disabled" && data.depositAllowed !== false) ||
    (!submissionBasedV3 && data.reason !== "package_full_payment" &&
      (!Number.isSafeInteger(data.depositMinimumNoticeHours) || (data.depositMinimumNoticeHours as number) <= 0 ||
        (data.depositMinimumNoticeHours as number) > 24 * 365))) {
    return {kind: "invalid"};
  }
  if (submissionBased && (data.authorityTimeSource !== "booking_submission" ||
    data.submittedAt == null || data.evaluatedAt == null)) {
    return {kind: "invalid"};
  }
  if (submissionBasedV2 && data.depositMinimumNoticeHours !== 72) {
    return {kind: "invalid"};
  }
  if (submissionBasedV3 && (data.depositMinimumNoticeHours !== null || data.reason === "short_notice")) {
    return {kind: "invalid"};
  }
  const arrangement = arrangedPaymentView(request.arrangedPaymentOffer);
  if (arrangement?.status === "accepted") {
    const snapshot = request.financialSnapshot as StoredRecord | null;
    if (!submissionBased || data.depositAllowed !== true ||
      snapshot?.grossAmountInCentavos !== arrangement.grossInCentavos ||
      snapshot?.requiredUpfrontAmountInCentavos !== arrangement.upfrontInCentavos ||
      snapshot?.remainingBalanceInCentavos !== arrangement.grossInCentavos - arrangement.upfrontInCentavos) return {kind: "invalid"};
    if (
      arrangement.schemaVersion === 2 &&
      snapshot?.platformCommissionModel === "customer_paid_flat_v1" &&
      (snapshot?.serviceSubtotalInCentavos !== arrangement.serviceSubtotalInCentavos ||
        snapshot?.platformCommissionTotalInCentavos !== arrangement.platformFeeInCentavos)
    ) {
      return {kind: "invalid"};
    }
    const terms = snapshot?.packagePaymentTerms as StoredRecord | null | undefined;
    const mode = terms?.paymentPolicy === "deposit_then_balance" && terms?.fullPaymentAllowed === false
      ? "minimum_only"
      : "minimum_or_full";
    return {kind: "canonical", mode, reason: "arranged_payment",
      depositMinimumNoticeHours: submissionBasedV3 ? null : 72};
  }
  return {kind: "canonical", mode: data.mode, reason: String(data.reason),
    depositMinimumNoticeHours: typeof data.depositMinimumNoticeHours === "number" ? data.depositMinimumNoticeHours : null};
}

export function customerInitialPaymentExplanation(request: StoredRecord): string | null {
  const eligibility = customerInitialPaymentEligibility(request);
  if (eligibility.kind !== "canonical" || eligibility.mode !== "full_only") return null;
  if (eligibility.reason === "deposit_disabled") return "Full payment is required for this booking under its saved payment policy.";
  if (eligibility.reason !== "short_notice" || eligibility.depositMinimumNoticeHours === null) return null;
  const hours = eligibility.depositMinimumNoticeHours;
  const amount = hours % 24 === 0 ? hours / 24 : hours;
  const unit = hours % 24 === 0 ? "day" : "hour";
  if (request.initialPaymentEligibilitySchemaVersion === 2) {
    return "Full payment is required because the booking was submitted fewer than 3 days before the event.";
  }
  return `Full payment is required because fewer than ${amount} ${unit}${amount === 1 ? "" : "s"} remained before the event when this booking was accepted.`;
}
