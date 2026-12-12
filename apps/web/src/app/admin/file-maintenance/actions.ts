"use server";

import {revalidatePath} from "next/cache";

import {
  archiveAdminSubscriptionPlan,
  createAdminSubscriptionPlan,
  deleteAdminSubscriptionPlan,
  reactivateAdminSubscriptionPlan,
  updateAdminProviderSubscriptionCatalog,
  updateAdminSubscriptionBillingDefaults,
  updateAdminSubscriptionPlan,
} from "@/lib/admin/file-maintenance/admin-provider-subscription-service";
import type {
  AdminSubscriptionCatalogMutationResult,
  ArchiveAdminSubscriptionPlanInput,
  CreateAdminSubscriptionPlanInput,
  DeleteAdminSubscriptionPlanInput,
  ReactivateAdminSubscriptionPlanInput,
  UpdateAdminProviderSubscriptionCatalogInput,
  UpdateAdminProviderSubscriptionCatalogResult,
  UpdateAdminSubscriptionBillingDefaultsInput,
  UpdateAdminSubscriptionPlanInput,
} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";
import {requireAdmin} from "@/lib/auth/session";

function revalidateSubscriptionPaths() {
  revalidatePath("/admin/file-maintenance");
  revalidatePath("/admin/payments");
  revalidatePath("/provider");
  revalidatePath("/provider/subscription");
  revalidatePath("/provider/packages");
  revalidatePath("/provider/reports");
}

export async function updateAdminProviderSubscriptionCatalogAction(
  input: UpdateAdminProviderSubscriptionCatalogInput,
): Promise<UpdateAdminProviderSubscriptionCatalogResult> {
  await requireAdmin();
  const result = await updateAdminProviderSubscriptionCatalog(input);
  revalidateSubscriptionPaths();
  return result;
}

export async function createAdminSubscriptionPlanAction(
  input: CreateAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  await requireAdmin();
  const result = await createAdminSubscriptionPlan(input);
  revalidateSubscriptionPaths();
  return result;
}

export async function updateAdminSubscriptionPlanAction(
  input: UpdateAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  await requireAdmin();
  const result = await updateAdminSubscriptionPlan(input);
  revalidateSubscriptionPaths();
  return result;
}

export async function archiveAdminSubscriptionPlanAction(
  input: ArchiveAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  await requireAdmin();
  const result = await archiveAdminSubscriptionPlan(input);
  revalidateSubscriptionPaths();
  return result;
}

export async function reactivateAdminSubscriptionPlanAction(
  input: ReactivateAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  await requireAdmin();
  const result = await reactivateAdminSubscriptionPlan(input);
  revalidateSubscriptionPaths();
  return result;
}

export async function deleteAdminSubscriptionPlanAction(
  input: DeleteAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  await requireAdmin();
  const result = await deleteAdminSubscriptionPlan(input);
  revalidateSubscriptionPaths();
  return result;
}

export async function updateAdminSubscriptionBillingDefaultsAction(
  input: UpdateAdminSubscriptionBillingDefaultsInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  await requireAdmin();
  const result = await updateAdminSubscriptionBillingDefaults(input);
  revalidateSubscriptionPaths();
  return result;
}
