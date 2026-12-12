import type {
  ProviderSubscriptionAdminOverrideAction,
  ProviderSubscriptionPaymentStatus,
  ProviderSubscriptionStatus,
  ProviderSubscriptionTier,
} from "@feasta/shared-types";

export type AdminSubscriptionPlanOption = {
  planId: string;
  name: string;
  kind: "free_base" | "paid";
  status: "active" | "archived";
  priceInCentavos: number;
  formattedPrice: string;
  isFeatured: boolean;
};

export type AdminSubscriptionCatalogSummary = {
  catalogVersion: number;
  billingPeriodDays: number;
  gracePeriodDays: number;
  basicPriceInCentavos: number;
  formattedBasicPrice: string;
  premiumPriceInCentavos: number;
  formattedPremiumPrice: string;
  premiumIntroPriceInCentavos: number;
  formattedPremiumIntroPrice: string;
  basicMaxPublishedPackages: number | null;
  basicMaxPublishedAddonServices: number | null;
  basicMaxPackageGalleryImages: number;
  premiumMaxPackageGalleryImages: number;
  premiumDiscoveryBoostWeight: number;
  updatedAt: string | null;
  availablePlans?: AdminSubscriptionPlanOption[];
};

export type AdminSubscriptionWalletSummary = {
  currency: "PHP";
  mode: "mock";
  availableBalanceInCentavos: number;
  formattedAvailableBalance: string;
  totalCollectedInCentavos: number;
  formattedTotalCollected: string;
  withdrawnInCentavos: number;
  formattedWithdrawn: string;
  lastCreditedAt: string | null;
  lastWithdrawnAt: string | null;
};

export type AdminSubscriptionWithdrawalRow = {
  withdrawalId: string;
  amountInCentavos: number;
  formattedAmount: string;
  destinationType: "gcash" | "bank";
  accountName: string;
  destinationSummary: string;
  status: string;
  completedAt: string | null;
  withdrawnByAdminUid: string | null;
};

export type AdminSubscriberRow = {
  providerId: string;
  providerName: string;
  ownerUid: string | null;
  providerEmail: string | null;
  effectiveTier: ProviderSubscriptionTier;
  effectiveStatus: ProviderSubscriptionStatus;
  storedTier: ProviderSubscriptionTier;
  storedStatus: ProviderSubscriptionStatus;
  planId?: string;
  planName?: string;
  premiumFeaturesActive: boolean;
  currentPeriodStartAt: string | null;
  currentPeriodEndAt: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  introUsed: boolean;
  publishedPackageCount: number;
  maxPublishedPackages: number | null;
  publishedAddonCount: number;
  maxPublishedAddonServices: number | null;
  maxPackageGalleryImages: number;
  discoveryBoostWeight: number;
  paymentCount: number;
  totalPaidInCentavos: number;
  formattedTotalPaid: string;
  lastPaymentId: string | null;
  lastAdminOverrideAction: ProviderSubscriptionAdminOverrideAction | null;
  lastAdminOverrideReason: string | null;
  lastAdminOverrideAt: string | null;
  lastAdminOverrideBy: string | null;
};

export type AdminSubscriptionPaymentRow = {
  paymentId: string;
  providerId: string;
  providerName: string;
  tier: ProviderSubscriptionTier;
  planId?: string;
  planName?: string;
  usingIntro: boolean;
  amountInCentavos: number;
  formattedAmount: string;
  status: ProviderSubscriptionPaymentStatus;
  gatewayMode: string;
  paymentMethod: string | null;
  periodStartAt: string | null;
  periodEndAt: string | null;
  paidAt: string | null;
  createdAt: string | null;
  creditedToWallet: boolean;
};

export type AdminSubscriptionsBoardStats = {
  totalProviders: number;
  activePremiumCount: number;
  graceCount: number;
  lapsedCount: number;
  basicCount: number;
  paidPaymentCount: number;
  uncreditedPaidCount: number;
};

export type AdminSubscriptionsBoard = {
  catalog: AdminSubscriptionCatalogSummary;
  wallet: AdminSubscriptionWalletSummary;
  stats: AdminSubscriptionsBoardStats;
  subscribers: AdminSubscriberRow[];
  payments: AdminSubscriptionPaymentRow[];
  withdrawals: AdminSubscriptionWithdrawalRow[];
  availableSubscriberTiers: ProviderSubscriptionTier[];
  availableSubscriberStatuses: ProviderSubscriptionStatus[];
  availablePaymentStatuses: ProviderSubscriptionPaymentStatus[];
};

export type AdminSubscriberDetails = {
  subscriber: AdminSubscriberRow;
  catalog: AdminSubscriptionCatalogSummary;
  payments: AdminSubscriptionPaymentRow[];
};

export type GrantComplimentaryPremiumInput = {
  providerId: string;
  planId?: string;
  days: number;
  reason: string;
};

export type RevokePremiumSubscriptionInput = {
  providerId: string;
  reason: string;
};

export type AdminSubscriptionOverrideResult = {
  providerId: string;
  action: ProviderSubscriptionAdminOverrideAction;
  effectiveTier: ProviderSubscriptionTier;
  effectiveStatus: ProviderSubscriptionStatus;
  currentPeriodEndAt: string | null;
  walletCashImpactInCentavos: 0;
};

export type AdminReconcileSubscriptionsResult = {
  creditedCount: number;
  creditedAmountInCentavos: number;
  formattedCreditedAmount: string;
};
