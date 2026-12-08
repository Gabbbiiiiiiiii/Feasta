import { requireAdmin } from "@/lib/auth/session";
import { getServiceCategoryOptions } from "@/lib/service-categories/service-category-service";
import { getAdminUserPage } from "@/lib/admin/users/admin-user-service";
import { UserManagementClient } from "@/components/admin/users/user-management-client";
import type { AdminUserFilters } from "@/lib/admin/users/admin-user-types";

type AdminUsersPageProps = {
  searchParams?: Promise<{accountStatus?: string | string[]}>;
};

function resolveAccountStatus(
  value: string | string[] | undefined,
): AdminUserFilters["accountStatus"] {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "active" || raw === "restricted") return raw;
  return "all";
}

export default async function AdminUsersPage({
  searchParams,
}: AdminUsersPageProps = {}) {
  await requireAdmin();

  const resolvedParams = searchParams ? await searchParams : undefined;
  const accountStatus = resolveAccountStatus(resolvedParams?.accountStatus);

  const [initialPage, serviceCategoryOptions] = await Promise.all([
    getAdminUserPage({
      search: "",
      role: "all",
      accountStatus,
      verificationStatus: "all",
      pageSize: 10,
      cursor: null,
    }),
    getServiceCategoryOptions(),
  ]);

  return (
    <UserManagementClient
      initialPage={initialPage}
      serviceCategoryOptions={serviceCategoryOptions}
      initialAccountStatus={accountStatus}
    />
  );
}
