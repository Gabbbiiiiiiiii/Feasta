import {
  COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTIONS_DOC_ID,
  companySubscriptionCreditLedgerId,
  companySubscriptionWithdrawalId,
  companySubscriptionWithdrawalLedgerId,
  type CompanySubscriptionWalletSnapshot,
} from "@feasta/shared-types/provider-subscription";

export {
  COMPANY_SUBSCRIPTION_LEDGER_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
  COMPANY_SUBSCRIPTIONS_DOC_ID,
  companySubscriptionCreditLedgerId,
  companySubscriptionWithdrawalId,
  companySubscriptionWithdrawalLedgerId,
  type CompanySubscriptionWalletSnapshot,
};

export const COMPANY_SUBSCRIPTIONS_DOC_PATH = {
  collection: "companyFinance",
  document: COMPANY_SUBSCRIPTIONS_DOC_ID,
} as const;

export const COMPANY_SUBSCRIPTION_LEDGER_COLLECTION =
  "companySubscriptionLedgerEntries" as const;

export const COMPANY_SUBSCRIPTION_WITHDRAWALS_COLLECTION =
  "companySubscriptionWithdrawals" as const;

export function emptyCompanySubscriptionWallet(): CompanySubscriptionWalletSnapshot {
  return {
    schemaVersion: COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
    currency: "PHP",
    availableBalanceInCentavos: 0,
    totalCollectedInCentavos: 0,
    withdrawnInCentavos: 0,
  };
}

export function parseCompanySubscriptionWallet(
  data: Record<string, unknown> | null | undefined,
): CompanySubscriptionWalletSnapshot {
  if (!data) {
    return emptyCompanySubscriptionWallet();
  }

  const available = readNonNegativeCentavos(
    data.availableBalanceInCentavos,
    "company_subscription: Subscription wallet available balance is invalid.",
  );
  const totalCollected = readNonNegativeCentavos(
    data.totalCollectedInCentavos,
    "company_subscription: Subscription wallet collected total is invalid.",
  );
  const withdrawn = readNonNegativeCentavos(
    data.withdrawnInCentavos,
    "company_subscription: Subscription wallet withdrawn total is invalid.",
  );

  if (data.currency !== undefined && data.currency !== "PHP") {
    throw new Error(
      "company_subscription: Subscription wallet currency must be PHP.",
    );
  }

  return {
    schemaVersion: COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
    currency: "PHP",
    availableBalanceInCentavos: available,
    totalCollectedInCentavos: totalCollected,
    withdrawnInCentavos: withdrawn,
  };
}

export function planCompanySubscriptionCredit(input: {
  wallet: CompanySubscriptionWalletSnapshot;
  amountInCentavos: number;
  alreadyCredited: boolean;
}): {
  wallet: CompanySubscriptionWalletSnapshot;
  amountInCentavos: number;
  applied: boolean;
} {
  const amount = requirePositiveCentavos(
    input.amountInCentavos,
    "company_subscription: Subscription credit amount must be greater than zero.",
  );

  if (input.alreadyCredited) {
    return {
      wallet: input.wallet,
      amountInCentavos: amount,
      applied: false,
    };
  }

  const nextAvailable = input.wallet.availableBalanceInCentavos + amount;
  const nextTotalCollected = input.wallet.totalCollectedInCentavos + amount;

  if (
    !Number.isSafeInteger(nextAvailable) ||
    !Number.isSafeInteger(nextTotalCollected)
  ) {
    throw new Error(
      "company_subscription: Subscription wallet balance exceeds safe integer limits.",
    );
  }

  return {
    wallet: {
      schemaVersion: COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
      currency: "PHP",
      availableBalanceInCentavos: nextAvailable,
      totalCollectedInCentavos: nextTotalCollected,
      withdrawnInCentavos: input.wallet.withdrawnInCentavos,
    },
    amountInCentavos: amount,
    applied: true,
  };
}

export function planCompanySubscriptionWithdrawal(input: {
  wallet: CompanySubscriptionWalletSnapshot;
  amountInCentavos: number;
}): {
  wallet: CompanySubscriptionWalletSnapshot;
  amountInCentavos: number;
} {
  const amount = requirePositiveCentavos(
    input.amountInCentavos,
    "company_subscription: Subscription withdrawal amount must be greater than zero.",
  );

  if (amount > input.wallet.availableBalanceInCentavos) {
    throw new Error(
      "company_subscription: Withdrawal amount cannot exceed available subscription funds.",
    );
  }

  const nextAvailable = input.wallet.availableBalanceInCentavos - amount;
  const nextWithdrawn = input.wallet.withdrawnInCentavos + amount;

  if (
    !Number.isSafeInteger(nextAvailable) ||
    nextAvailable < 0 ||
    !Number.isSafeInteger(nextWithdrawn)
  ) {
    throw new Error(
      "company_subscription: Subscription withdrawal balance calculation is invalid.",
    );
  }

  return {
    wallet: {
      schemaVersion: COMPANY_SUBSCRIPTION_WALLET_SCHEMA_VERSION,
      currency: "PHP",
      availableBalanceInCentavos: nextAvailable,
      totalCollectedInCentavos: input.wallet.totalCollectedInCentavos,
      withdrawnInCentavos: nextWithdrawn,
    },
    amountInCentavos: amount,
  };
}

function readNonNegativeCentavos(value: unknown, message: string): number {
  if (value === undefined || value === null) {
    return 0;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(message);
  }
  return value;
}

function requirePositiveCentavos(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(message);
  }
  return value;
}
