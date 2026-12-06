"use server";

import {updateAdminProviderSubscriptionCatalog} from "@/lib/admin/file-maintenance/admin-provider-subscription-service";
import type {
  UpdateAdminProviderSubscriptionCatalogInput,
  UpdateAdminProviderSubscriptionCatalogResult,
} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";
import {requireAdmin} from "@/lib/auth/session";

export async function updateAdminProviderSubscriptionCatalogAction(
  input: UpdateAdminProviderSubscriptionCatalogInput,
): Promise<UpdateAdminProviderSubscriptionCatalogResult> {
  await requireAdmin();
  return updateAdminProviderSubscriptionCatalog(input);
}
