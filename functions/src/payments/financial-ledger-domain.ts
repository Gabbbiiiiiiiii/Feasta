import {
  allocateCumulativeFixedTotal,
  allocateFrontLoadedFixedTotal,
  isCustomerPaidCommissionModel,
  parsePlatformCommissionModel,
  type PlatformCommissionModel,
} from "./platform-commission-policy.js";

const BASIS_POINTS_SCALE = 10_000;

export const FINANCIAL_LEDGER_SCHEMA_VERSION = 1;

/*
 * Capstone provider-VAT default.
 *
 * Provider VAT is treated as a component already contained
 * in the provider's gross service price. It is never added
 * again to the customer's authoritative booking amount.
 */
export const DEFAULT_PROVIDER_VAT_RATE_BPS = 1_200;

export const COMMISSION_BASE_POLICY =
  "gross_collected_v1" as const;

export const PROVIDER_VAT_POLICY =
  "vat_inclusive_component_v1" as const;

export const PLATFORM_VAT_POLICY =
  "commission_vat_v1" as const;

export const WITHHOLDING_POLICY =
  "not_applied_v1" as const;

type UnknownRecord =
  Readonly<Record<string, unknown>>;

type TaxRegistrationStatus =
  | "non_vat"
  | "vat_registered";

type ProviderTaxVerificationStatus =
  | "pending"
  | "verified"
  | "rejected";

type FinancialSnapshot = {
  schemaVersion: 1;
  currency: "PHP";

  serviceSubtotalInCentavos:
    number | null;

  grossAmountInCentavos: number;

  platformCommissionRateBps: number;

  /*
   * Present on new customer-paid or tiered capped snapshots.
   * Absent on legacy flat-bps snapshots.
   */
  platformCommissionModel:
    PlatformCommissionModel | null;

  platformCommissionTotalInCentavos:
    number | null;

  platformTaxStatus:
    TaxRegistrationStatus;

  platformVatRateBps: number;

  financialPolicyVersion: number;

  providerTaxType:
    TaxRegistrationStatus | null;

  providerTaxVerificationStatus:
    ProviderTaxVerificationStatus | null;
};

export type SuccessfulPaymentFinancialAllocation = {
  schemaVersion: 1;
  currency: "PHP";

  grossForPaymentInCentavos: number;

  grossSettledBeforeInCentavos: number;

  grossSettledAfterInCentavos: number;

  commissionRateBps: number;

  commissionAccruedForPaymentInCentavos:
    number;

  commissionAccruedBeforeInCentavos:
    number;

  commissionAccruedAfterInCentavos:
    number;

  commissionReversedInCentavos:
    number;

  commissionEarnedAfterInCentavos:
    number;

  providerVatApplicable: boolean;

  providerVatRateBps: number;

  providerVatForPaymentInCentavos:
    number;

  providerVatAccruedBeforeInCentavos:
    number;

  providerVatAccruedAfterInCentavos:
    number;

  platformVatApplicable: boolean;

  platformVatRateBps: number;

  platformVatForPaymentInCentavos:
    number;

  platformVatAccruedBeforeInCentavos:
    number;

  platformVatAccruedAfterInCentavos:
    number;

  withholdingStatus: "not_applied";

  withholdingForPaymentInCentavos:
    0;

  withholdingAccruedInCentavos:
    0;

  calculationSnapshot: {
    schemaVersion: 1;

    financialPolicyVersion:
      number;

    commissionBasePolicy:
      typeof COMMISSION_BASE_POLICY;

    providerVatPolicy:
      typeof PROVIDER_VAT_POLICY;

    platformVatPolicy:
      typeof PLATFORM_VAT_POLICY;

    withholdingPolicy:
      typeof WITHHOLDING_POLICY;

    providerTaxType:
      TaxRegistrationStatus | null;

    providerTaxVerificationStatus:
      ProviderTaxVerificationStatus | null;

    platformTaxStatus:
      TaxRegistrationStatus;

    commissionRateBps:
      number;

    platformCommissionModel:
      PlatformCommissionModel | null;

    platformCommissionTotalInCentavos:
      number | null;

    providerVatRateBps:
      number;

    platformVatRateBps:
      number;
  };
};

export function buildSuccessfulPaymentFinancialAllocation(
  input: {
    providerRequest:
      UnknownRecord;

    paymentAmountInCentavos:
      number;
  },
): SuccessfulPaymentFinancialAllocation {
  const financial =
    requireFinancialSnapshot(
      input.providerRequest
        .financialSnapshot,
    );

  const paymentAmount =
    positiveSafeInteger(
      input.paymentAmountInCentavos,
      "Payment amount",
    );

  const settledBefore =
    optionalNonNegativeSafeInteger(
      input.providerRequest
        .grossSettledAmountInCentavos,
      0,
      "Gross settled amount",
    );

  const settledAfter =
    settledBefore +
    paymentAmount;

  if (
    !Number.isSafeInteger(
      settledAfter,
    ) ||
    settledAfter >
      financial
        .grossAmountInCentavos
  ) {
    throw financialAllocationInvalid(
      "Payment settlement exceeds the provider-request gross amount.",
    );
  }

  const {
    commissionBefore,
    commissionAfter,
    commissionForPayment,
  } = allocateCommissionForSettlement({
    financial,
    settledBefore,
    settledAfter,
  });

  const commissionReversed =
    optionalNonNegativeSafeInteger(
      input.providerRequest
        .commissionReversedInCentavos,
      0,
      "Commission reversed amount",
    );

  if (
    commissionReversed >
      commissionAfter
  ) {
    throw financialAllocationInvalid(
      "Commission reversal exceeds accrued commission.",
    );
  }

  const commissionEarnedAfter =
    commissionAfter -
    commissionReversed;

  const isCustomerPaid =
    isCustomerPaidCommissionModel(
      financial.platformCommissionModel,
    );

  const providerVatApplicable =
    financial
      .providerTaxVerificationStatus ===
        "verified" &&
    financial.providerTaxType ===
      "vat_registered";

  const providerVatRateBps =
    providerVatApplicable
      ? DEFAULT_PROVIDER_VAT_RATE_BPS
      : 0;

  /*
   * For customer_paid_flat_v1, Provider VAT is strictly extracted from the
   * provider's settled service share (settledGross - commission), never on
   * FEASTA's platform service fee.
   */
  const providerVatBaseBefore =
    isCustomerPaid
      ? settledBefore - commissionBefore
      : settledBefore;

  const providerVatBaseAfter =
    isCustomerPaid
      ? settledAfter - commissionAfter
      : settledAfter;

  const providerVatBefore =
    providerVatApplicable
      ? inclusiveTaxComponent(
          providerVatBaseBefore,
          providerVatRateBps,
        )
      : 0;

  const providerVatAfter =
    providerVatApplicable
      ? inclusiveTaxComponent(
          providerVatBaseAfter,
          providerVatRateBps,
        )
      : 0;

  const providerVatForPayment =
    providerVatAfter -
    providerVatBefore;

  const platformVatApplicable =
    financial.platformTaxStatus ===
      "vat_registered";

  /*
   * For customer_paid_flat_v1, FEASTA Platform VAT (when VAT-registered) is
   * extracted inclusively from FEASTA's service fee (commission * rate / (100% + rate))
   * so customer totals stay exact without adding extra tax on top.
   * Legacy models preserve their historical exclusive formula.
   */
  const platformVatBefore =
    platformVatApplicable
      ? (isCustomerPaid
          ? inclusiveTaxComponent(
              commissionBefore,
              financial.platformVatRateBps,
            )
          : applyBasisPoints(
              commissionBefore,
              financial.platformVatRateBps,
            ))
      : 0;

  const platformVatAfter =
    platformVatApplicable
      ? (isCustomerPaid
          ? inclusiveTaxComponent(
              commissionAfter,
              financial.platformVatRateBps,
            )
          : applyBasisPoints(
              commissionAfter,
              financial.platformVatRateBps,
            ))
      : 0;

  const platformVatForPayment =
    platformVatAfter -
    platformVatBefore;

  return {
    schemaVersion:
      FINANCIAL_LEDGER_SCHEMA_VERSION,

    currency: "PHP",

    grossForPaymentInCentavos:
      paymentAmount,

    grossSettledBeforeInCentavos:
      settledBefore,

    grossSettledAfterInCentavos:
      settledAfter,

    commissionRateBps:
      financial
        .platformCommissionRateBps,

    commissionAccruedForPaymentInCentavos:
      commissionForPayment,

    commissionAccruedBeforeInCentavos:
      commissionBefore,

    commissionAccruedAfterInCentavos:
      commissionAfter,

    commissionReversedInCentavos:
      commissionReversed,

    commissionEarnedAfterInCentavos:
      commissionEarnedAfter,

    providerVatApplicable,

    providerVatRateBps,

    providerVatForPaymentInCentavos:
      providerVatForPayment,

    providerVatAccruedBeforeInCentavos:
      providerVatBefore,

    providerVatAccruedAfterInCentavos:
      providerVatAfter,

    platformVatApplicable,

    platformVatRateBps:
      platformVatApplicable
        ? financial
            .platformVatRateBps
        : 0,

    platformVatForPaymentInCentavos:
      platformVatForPayment,

    platformVatAccruedBeforeInCentavos:
      platformVatBefore,

    platformVatAccruedAfterInCentavos:
      platformVatAfter,

    withholdingStatus:
      "not_applied",

    withholdingForPaymentInCentavos:
      0,

    withholdingAccruedInCentavos:
      0,

    calculationSnapshot: {
      schemaVersion: 1,

      financialPolicyVersion:
        financial
          .financialPolicyVersion,

      commissionBasePolicy:
        COMMISSION_BASE_POLICY,

      providerVatPolicy:
        PROVIDER_VAT_POLICY,

      platformVatPolicy:
        PLATFORM_VAT_POLICY,

      withholdingPolicy:
        WITHHOLDING_POLICY,

      providerTaxType:
        financial.providerTaxType,

      providerTaxVerificationStatus:
        financial
          .providerTaxVerificationStatus,

      platformTaxStatus:
        financial
          .platformTaxStatus,

      commissionRateBps:
        financial
          .platformCommissionRateBps,

      platformCommissionModel:
        financial
          .platformCommissionModel,

      platformCommissionTotalInCentavos:
        financial
          .platformCommissionTotalInCentavos,

      providerVatRateBps,

      platformVatRateBps:
        platformVatApplicable
          ? financial
              .platformVatRateBps
          : 0,
    },
  };
}

function allocateCommissionForSettlement(
  input: {
    financial: FinancialSnapshot;
    settledBefore: number;
    settledAfter: number;
  },
): {
  commissionBefore: number;
  commissionAfter: number;
  commissionForPayment: number;
} {
  const {
    financial,
    settledBefore,
    settledAfter,
  } = input;

  if (
    financial.platformCommissionModel &&
    financial
      .platformCommissionTotalInCentavos !==
      null
  ) {
    if (
      isCustomerPaidCommissionModel(
        financial.platformCommissionModel,
      )
    ) {
      const commissionForPayment =
        allocateFrontLoadedFixedTotal({
          totalInCentavos:
            financial
              .platformCommissionTotalInCentavos,
          settledBeforeInCentavos: settledBefore,
          settledAfterInCentavos: settledAfter,
        });

      const commissionBefore =
        settledBefore === 0
          ? 0
          : financial
              .platformCommissionTotalInCentavos;
      const commissionAfter =
        commissionBefore + commissionForPayment;

      return {
        commissionBefore,
        commissionAfter,
        commissionForPayment,
      };
    }

    const commissionBefore =
      settledBefore === 0
        ? 0
        : allocateCumulativeFixedTotal({
            totalInCentavos:
              financial
                .platformCommissionTotalInCentavos,
            grossAmountInCentavos:
              financial
                .grossAmountInCentavos,
            cumulativeBaseAfterInCentavos:
              settledBefore,
          });

    const commissionAfter =
      allocateCumulativeFixedTotal({
        totalInCentavos:
          financial
            .platformCommissionTotalInCentavos,
        grossAmountInCentavos:
          financial
            .grossAmountInCentavos,
        cumulativeBaseAfterInCentavos:
          settledAfter,
      });

    if (
      commissionAfter <
        commissionBefore
    ) {
      throw financialAllocationInvalid(
        "Capped commission allocation decreased after settlement.",
      );
    }

    return {
      commissionBefore,
      commissionAfter,
      commissionForPayment:
        commissionAfter -
        commissionBefore,
    };
  }

  const commissionBefore =
    applyBasisPoints(
      settledBefore,
      financial
        .platformCommissionRateBps,
    );

  const commissionAfter =
    applyBasisPoints(
      settledAfter,
      financial
        .platformCommissionRateBps,
    );

  return {
    commissionBefore,
    commissionAfter,
    commissionForPayment:
      commissionAfter -
      commissionBefore,
  };
}

/*
 * Extracts the tax component from an amount that already
 * includes that tax.
 *
 * Example:
 * VAT component =
 * gross * rate / (100% + rate)
 *
 * Integer half-up rounding keeps calculations deterministic.
 */
export function inclusiveTaxComponent(
  amountInCentavos: number,
  rateBps: number,
): number {
  const amount =
    nonNegativeSafeInteger(
      amountInCentavos,
      "Tax-inclusive amount",
    );

  const rate =
    basisPointRate(
      rateBps,
      "Tax rate",
    );

  if (rate === 0) {
    return 0;
  }

  const denominator =
    BASIS_POINTS_SCALE +
    rate;

  const product =
    amount *
    rate;

  if (
    !Number.isSafeInteger(
      product,
    )
  ) {
    throw financialAllocationInvalid(
      "Tax calculation exceeds the safe integer range.",
    );
  }

  return Math.floor(
    (
      product +
      Math.floor(
        denominator / 2,
      )
    ) /
      denominator,
  );
}

function applyBasisPoints(
  amountInCentavos: number,
  rateBps: number,
): number {
  const amount =
    nonNegativeSafeInteger(
      amountInCentavos,
      "Basis-point amount",
    );

  const rate =
    basisPointRate(
      rateBps,
      "Basis-point rate",
    );

  const product =
    amount *
    rate;

  if (
    !Number.isSafeInteger(
      product,
    )
  ) {
    throw financialAllocationInvalid(
      "Basis-point calculation exceeds the safe integer range.",
    );
  }

  return Math.floor(
    (
      product +
      BASIS_POINTS_SCALE / 2
    ) /
      BASIS_POINTS_SCALE,
  );
}

function requireFinancialSnapshot(
  value: unknown,
): FinancialSnapshot {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw financialAllocationInvalid(
      "Provider-request financial snapshot is missing.",
    );
  }

  const snapshot =
    value as UnknownRecord;

  if (
    snapshot.schemaVersion !== 1 ||
    snapshot.currency !== "PHP"
  ) {
    throw financialAllocationInvalid(
      "Provider-request financial snapshot is unsupported.",
    );
  }

  const providerTaxType =
    optionalTaxStatus(
      snapshot.providerTaxType,
    );

  const providerTaxVerificationStatus =
    optionalProviderTaxVerificationStatus(
      snapshot
        .providerTaxVerificationStatus,
    );

  const platformCommissionModel =
    optionalPlatformCommissionModel(
      snapshot
        .platformCommissionModel,
    );

  const platformCommissionTotalInCentavos =
    optionalPlatformCommissionTotal(
      snapshot
        .platformCommissionTotalInCentavos,
    );

  if (
    (
      platformCommissionModel ===
        null
    ) !==
    (
      platformCommissionTotalInCentavos ===
        null
    )
  ) {
    throw financialAllocationInvalid(
      "Provider-request commission model and total must both be present or both absent.",
    );
  }

  const grossAmountInCentavos =
    positiveSafeInteger(
      snapshot
        .grossAmountInCentavos,
      "Financial gross amount",
    );

  const serviceSubtotalInCentavos =
    snapshot.serviceSubtotalInCentavos === undefined ||
    snapshot.serviceSubtotalInCentavos === null
      ? null
      : positiveSafeInteger(
          snapshot.serviceSubtotalInCentavos,
          "Financial service subtotal",
        );

  if (
    isCustomerPaidCommissionModel(platformCommissionModel) &&
    serviceSubtotalInCentavos !== null &&
    platformCommissionTotalInCentavos !== null &&
    serviceSubtotalInCentavos + platformCommissionTotalInCentavos !==
      grossAmountInCentavos
  ) {
    throw financialAllocationInvalid(
      "Customer-paid financial snapshot subtotal and fee do not equal gross amount.",
    );
  }

  return {
    schemaVersion: 1,
    currency: "PHP",

    serviceSubtotalInCentavos,

    grossAmountInCentavos,

    platformCommissionRateBps:
      basisPointRate(
        snapshot
          .platformCommissionRateBps,
        "Platform commission rate",
      ),

    platformCommissionModel,

    platformCommissionTotalInCentavos,

    platformTaxStatus:
      requiredTaxStatus(
        snapshot.platformTaxStatus,
        "Platform tax status",
      ),

    platformVatRateBps:
      basisPointRate(
        snapshot
          .platformVatRateBps,
        "Platform VAT rate",
      ),

    financialPolicyVersion:
      positiveSafeInteger(
        snapshot
          .financialPolicyVersion,
        "Financial policy version",
      ),

    providerTaxType,

    providerTaxVerificationStatus,
  };
}

function optionalPlatformCommissionModel(
  value: unknown,
): PlatformCommissionModel | null {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  const model =
    parsePlatformCommissionModel(
      value,
    );

  if (!model) {
    throw financialAllocationInvalid(
      "Platform commission model is unsupported.",
    );
  }

  return model;
}

function optionalPlatformCommissionTotal(
  value: unknown,
): number | null {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  return nonNegativeSafeInteger(
    value,
    "Platform commission total",
  );
}

function requiredTaxStatus(
  value: unknown,
  label: string,
): TaxRegistrationStatus {
  if (
    value === "non_vat" ||
    value === "vat_registered"
  ) {
    return value;
  }

  throw financialAllocationInvalid(
    `${label} is invalid.`,
  );
}

function optionalTaxStatus(
  value: unknown,
): TaxRegistrationStatus | null {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  return requiredTaxStatus(
    value,
    "Provider tax type",
  );
}

function optionalProviderTaxVerificationStatus(
  value: unknown,
): ProviderTaxVerificationStatus | null {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  if (
    value === "pending" ||
    value === "verified" ||
    value === "rejected"
  ) {
    return value;
  }

  throw financialAllocationInvalid(
    "Provider tax verification status is invalid.",
  );
}

function basisPointRate(
  value: unknown,
  label: string,
): number {
  if (
    Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <=
      BASIS_POINTS_SCALE
  ) {
    return value as number;
  }

  throw financialAllocationInvalid(
    `${label} is invalid.`,
  );
}

function positiveSafeInteger(
  value: unknown,
  label: string,
): number {
  const parsed =
    nonNegativeSafeInteger(
      value,
      label,
    );

  if (parsed === 0) {
    throw financialAllocationInvalid(
      `${label} must be greater than zero.`,
    );
  }

  return parsed;
}

function optionalNonNegativeSafeInteger(
  value: unknown,
  fallback: number,
  label: string,
): number {
  if (
    value === undefined ||
    value === null
  ) {
    return fallback;
  }

  return nonNegativeSafeInteger(
    value,
    label,
  );
}

function nonNegativeSafeInteger(
  value: unknown,
  label: string,
): number {
  if (
    Number.isSafeInteger(value) &&
    (value as number) >= 0
  ) {
    return value as number;
  }

  throw financialAllocationInvalid(
    `${label} is invalid.`,
  );
}

function financialAllocationInvalid(
  message: string,
): Error {
  return new Error(
    `Financial allocation invalid: ${message}`,
  );
}
export function allocateCumulativeProportionalReversal(
  input: {
    totalComponentInCentavos:
      number;

    originalAmountInCentavos:
      number;

    cumulativeRefundBeforeInCentavos:
      number;

    currentRefundInCentavos:
      number;

    alreadyReversedInCentavos:
      number;
  },
): {
  reversalForCurrentInCentavos:
    number;

  reversedAfterInCentavos:
    number;
} {
  const totalComponent =
    nonNegativeSafeInteger(
      input.totalComponentInCentavos,
      "Reversal component total",
    );

  const originalAmount =
    positiveSafeInteger(
      input.originalAmountInCentavos,
      "Original payment amount",
    );

  const refundBefore =
    nonNegativeSafeInteger(
      input.cumulativeRefundBeforeInCentavos,
      "Previous refunded amount",
    );

  const currentRefund =
    positiveSafeInteger(
      input.currentRefundInCentavos,
      "Current refund amount",
    );

  const alreadyReversed =
    nonNegativeSafeInteger(
      input.alreadyReversedInCentavos,
      "Previously reversed component",
    );

  const refundAfter =
    refundBefore +
    currentRefund;

  if (
    !Number.isSafeInteger(
      refundAfter,
    ) ||
    refundAfter >
      originalAmount
  ) {
    throw financialAllocationInvalid(
      "Cumulative refund exceeds the original payment.",
    );
  }

  const targetBefore =
    proportionalComponent(
      totalComponent,
      refundBefore,
      originalAmount,
    );

  if (
    alreadyReversed !==
      targetBefore
  ) {
    throw financialAllocationInvalid(
      "Stored financial reversal does not match previous refund accounting.",
    );
  }

  const targetAfter =
    proportionalComponent(
      totalComponent,
      refundAfter,
      originalAmount,
    );

  if (
    targetAfter <
      alreadyReversed
  ) {
    throw financialAllocationInvalid(
      "Financial reversal moved backwards.",
    );
  }

  return {
    reversalForCurrentInCentavos:
      targetAfter -
      alreadyReversed,

    reversedAfterInCentavos:
      targetAfter,
  };
}

function proportionalComponent(
  componentInCentavos:
    number,

  refundedAmountInCentavos:
    number,

  originalAmountInCentavos:
    number,
): number {
  const product =
    componentInCentavos *
    refundedAmountInCentavos;

  if (
    !Number.isSafeInteger(
      product,
    )
  ) {
    throw financialAllocationInvalid(
      "Proportional reversal exceeds the safe integer range.",
    );
  }

  return Math.floor(
    (
      product +
      Math.floor(
        originalAmountInCentavos /
          2,
      )
    ) /
      originalAmountInCentavos,
  );
}