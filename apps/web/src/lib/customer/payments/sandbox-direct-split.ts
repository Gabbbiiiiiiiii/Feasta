function centavosValue(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

/**
 * Display projection for direct-provider split checkout (Sandbox Mock Checkout).
 * Mirrors `buildDirectSplitCheckoutMetadata` and `allocateFrontLoadedFixedTotal`:
 * customer-paid FEASTA service fees are 100% front-loaded on the first payment
 * (`minimum` or `full`), and `remaining_balance` carries ₱0.00 FEASTA fee.
 */
export function computeSandboxDirectSplitDisplay(input: {
  financialSnapshot: unknown;
  paymentChoice: string;
  amountInCentavos: number;
}): {
  providerShareInCentavos: number;
  platformFeeInCentavos: number;
  providerShareFormatted: string;
  platformFeeFormatted: string;
} | null {
  if (
    !input.financialSnapshot ||
    typeof input.financialSnapshot !== "object" ||
    Array.isArray(input.financialSnapshot)
  ) {
    return null;
  }

  const snapshot = input.financialSnapshot as Record<string, unknown>;
  const gross = centavosValue(snapshot.grossAmountInCentavos);
  const totalFee = centavosValue(snapshot.platformCommissionTotalInCentavos);
  const isDirectSplit =
    snapshot.settlementRoutingMode === "direct_provider_split_v1" ||
    snapshot.platformCommissionModel === "customer_paid_flat_v1";

  if (
    !isDirectSplit ||
    gross === null ||
    gross <= 0 ||
    totalFee === null ||
    totalFee > gross ||
    !Number.isSafeInteger(input.amountInCentavos) ||
    input.amountInCentavos <= 0 ||
    input.amountInCentavos > gross
  ) {
    return null;
  }

  let platformFee = 0;
  if (input.paymentChoice === "full" || input.paymentChoice === "minimum") {
    platformFee = totalFee;
  } else {
    platformFee = 0;
  }

  if (platformFee > input.amountInCentavos) {
    return null;
  }

  const providerShare = Math.max(0, input.amountInCentavos - platformFee);

  return {
    providerShareInCentavos: providerShare,
    platformFeeInCentavos: platformFee,
    providerShareFormatted: formatPhp(providerShare),
    platformFeeFormatted: formatPhp(platformFee),
  };
}
