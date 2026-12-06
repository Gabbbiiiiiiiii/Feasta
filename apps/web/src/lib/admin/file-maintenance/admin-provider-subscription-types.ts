import type {
  ProviderSubscriptionCatalog,
  ProviderSubscriptionCatalogUpdateInput,
} from "@feasta/shared-types";

export type AdminProviderSubscriptionCatalog =
  ProviderSubscriptionCatalog;

export type UpdateAdminProviderSubscriptionCatalogInput =
  ProviderSubscriptionCatalogUpdateInput & {
    internalReason: string;
  };

export type UpdateAdminProviderSubscriptionCatalogResult = {
  catalog: AdminProviderSubscriptionCatalog;
  changed: boolean;
};
