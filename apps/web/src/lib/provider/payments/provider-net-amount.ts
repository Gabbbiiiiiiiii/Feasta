/**
 * Provider-facing money is the agreed booking gross minus trusted FEASTA
 * commission/fee. For customer-paid bookings, gross = serviceSubtotal +
 * platformFee, so gross - fee = 100% of the provider's listed service subtotal.
 *
 * IMPORTANT: Never substitute partial `grossSettledAmountInCentavos` for the
 * agreed booking gross — partially settled bookings (deposit paid, balance
 * remaining) must still report the full agreed booking total.
 */
export function providerNetPesosFromRequestData(
  data: Readonly<Record<string, unknown>>,
  grossPesos: number,
): {
  providerNetPesos: number;
  commissionPesos: number;
  grossPesos: number;
  isCustomerPaid: boolean;
} {
  const snapshot =
    data.financialSnapshot &&
    typeof data.financialSnapshot === "object" &&
    !Array.isArray(data.financialSnapshot)
      ? (data.financialSnapshot as Record<string, unknown>)
      : null;

  const isCustomerPaid =
    snapshot?.platformCommissionModel === "customer_paid_flat_v1" ||
    data.platformCommissionModel === "customer_paid_flat_v1";

  const snapshotGross =
    Number.isSafeInteger(snapshot?.grossAmountInCentavos) &&
    (snapshot?.grossAmountInCentavos as number) > 0
      ? (snapshot?.grossAmountInCentavos as number)
      : null;
  const grossCentavos =
    snapshotGross ?? Math.round(Math.max(0, grossPesos) * 100);

  const commissionCentavos = Number.isSafeInteger(
    snapshot?.platformCommissionTotalInCentavos,
  )
    ? (snapshot?.platformCommissionTotalInCentavos as number)
    : isCustomerPaid && Number.isSafeInteger(data.platformFeeInCentavos)
      ? (data.platformFeeInCentavos as number)
      : Number.isSafeInteger(data.commissionAccruedInCentavos)
        ? (data.commissionAccruedInCentavos as number)
        : 0;

  const safeCommission = Math.max(
    0,
    Math.min(commissionCentavos, Math.max(0, grossCentavos)),
  );
  const storedServiceSubtotal =
    isCustomerPaid &&
    Number.isSafeInteger(data.serviceSubtotalInCentavos) &&
    (data.serviceSubtotalInCentavos as number) >= 0
      ? (data.serviceSubtotalInCentavos as number)
      : null;
  const netCentavos =
    storedServiceSubtotal !== null
      ? storedServiceSubtotal
      : Math.max(0, grossCentavos - safeCommission);

  return {
    grossPesos: grossCentavos / 100,
    commissionPesos: safeCommission / 100,
    providerNetPesos: netCentavos / 100,
    isCustomerPaid,
  };
}

/**
 * Computes the provider's net share of the required down payment.
 *
 * Under `customer_paid_flat_v1`, the FEASTA service fee is front-loaded onto
 * the customer's upfront payment (`requiredUpfront = serviceDeposit + fee`),
 * so subtracting the fee recovers the exact provider service deposit without
 * proportional distortion (e.g., ₱10,000 @ 50% + ₱20 fee -> ₱5,000.00 exact).
 */
export function providerDownPaymentPesosFromRequestData(
  data: Readonly<Record<string, unknown>>,
  grossPesos: number,
  depositPesos: number,
): number {
  const net = providerNetPesosFromRequestData(data, grossPesos);
  const snapshot =
    data.financialSnapshot &&
    typeof data.financialSnapshot === "object" &&
    !Array.isArray(data.financialSnapshot)
      ? (data.financialSnapshot as Record<string, unknown>)
      : null;

  if (net.isCustomerPaid) {
    const upfrontCentavos =
      Number.isSafeInteger(snapshot?.requiredUpfrontAmountInCentavos) &&
      (snapshot?.requiredUpfrontAmountInCentavos as number) >= 0
        ? (snapshot?.requiredUpfrontAmountInCentavos as number)
        : Math.round(Math.max(0, depositPesos) * 100);
    if (upfrontCentavos <= 0) return 0;
    const feeCentavos = Math.round(net.commissionPesos * 100);
    const serviceDepositCentavos = Math.max(
      0,
      Math.min(
        Math.round(net.providerNetPesos * 100),
        upfrontCentavos - feeCentavos,
      ),
    );
    return serviceDepositCentavos / 100;
  }

  const ratio = grossPesos > 0 ? Math.max(0, depositPesos) / grossPesos : 0;
  return Math.round(net.providerNetPesos * ratio * 100) / 100;
}
