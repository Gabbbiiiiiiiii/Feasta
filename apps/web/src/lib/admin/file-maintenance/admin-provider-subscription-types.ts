import type {
  ProviderSubscriptionBillingDefaultsInput,
  ProviderSubscriptionCatalog,
  ProviderSubscriptionCatalogUpdateInput,
  ProviderSubscriptionPlanInput,
} from "@feasta/shared-types";

export type AdminProviderSubscriptionCatalog =
  ProviderSubscriptionCatalog;

export type AdminSubscriptionPlanUsage = {
  activeSubscriberCount: number;
  totalSubscriberCount: number;
  paymentCount: number;
  canDelete: boolean;
};

export type AdminProviderSubscriptionCatalogWithUsage = {
  catalog: AdminProviderSubscriptionCatalog;
  planUsageById: Record<string, AdminSubscriptionPlanUsage>;
};

export type UpdateAdminProviderSubscriptionCatalogInput =
  ProviderSubscriptionCatalogUpdateInput & {
    internalReason: string;
  };

export type UpdateAdminProviderSubscriptionCatalogResult = {
  catalog: AdminProviderSubscriptionCatalog;
  planUsageById?: Record<string, AdminSubscriptionPlanUsage>;
  changed: boolean;
};

export type CreateAdminSubscriptionPlanInput = ProviderSubscriptionPlanInput & {
  internalReason: string;
};

export type UpdateAdminSubscriptionPlanInput = ProviderSubscriptionPlanInput & {
  internalReason: string;
};

export type ArchiveAdminSubscriptionPlanInput = {
  planId: string;
  internalReason: string;
};

export type ReactivateAdminSubscriptionPlanInput = {
  planId: string;
  internalReason: string;
};

export type DeleteAdminSubscriptionPlanInput = {
  planId: string;
  internalReason: string;
};

export type UpdateAdminSubscriptionBillingDefaultsInput =
  ProviderSubscriptionBillingDefaultsInput & {
    internalReason: string;
  };

export type AdminSubscriptionCatalogMutationResult = {
  catalog: AdminProviderSubscriptionCatalog;
  planUsageById: Record<string, AdminSubscriptionPlanUsage>;
  changed: boolean;
};
