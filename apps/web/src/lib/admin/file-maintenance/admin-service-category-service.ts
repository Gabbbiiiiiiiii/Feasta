import "server-only";

import {
  FIRESTORE_COLLECTIONS,
} from "@feasta/shared-types";

import type {
  AdminServiceCategory,
  AdminServiceCategoryCapacityCapabilities,
  AdminServiceCategoryServiceType,
  AdminServiceCategoryStatus,
  AdminServiceCategoryUsage,
} from "@/lib/admin/file-maintenance/admin-service-category-types";
import {requireAdmin} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

function isServiceType(
  value: unknown,
): value is AdminServiceCategoryServiceType {
  return value === "catering" ||
    value === "addon";
}

function isStatus(
  value: unknown,
): value is AdminServiceCategoryStatus {
  return value === "active" ||
    value === "discontinued";
}

function parseCapacityCapabilities(
  value: unknown,
): AdminServiceCategoryCapacityCapabilities | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return undefined;
  }

  const record = value as Record<string, unknown>;

  if (
    typeof record.requiresGuestCapacity !== "boolean" ||
    typeof record.usesStaffCapacity !== "boolean" ||
    typeof record.usesEquipmentCapacity !== "boolean"
  ) {
    return undefined;
  }

  return {
    requiresGuestCapacity: record.requiresGuestCapacity,
    usesStaffCapacity: record.usesStaffCapacity,
    usesEquipmentCapacity: record.usesEquipmentCapacity,
  };
}

function ensureUsageEntry(
  map: Map<string, AdminServiceCategoryUsage>,
  code: string,
): AdminServiceCategoryUsage {
  let entry = map.get(code);
  if (!entry) {
    entry = {
      primaryProviders: 0,
      services: 0,
      packages: 0,
    };
    map.set(code, entry);
  }
  return entry;
}

export async function getAdminServiceCategories(): Promise<
  AdminServiceCategory[]
> {
  await requireAdmin();

  const [
    snapshot,
    providersSnapshot,
    servicesSnapshot,
    packagesSnapshot,
  ] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.serviceCategories)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providers)
      .select("providerCategory", "isDeleted")
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.addons)
      .select("category", "isDeleted")
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.packages)
      .select("serviceCategoryCode", "status", "isDeleted")
      .get(),
  ]);

  const usageByCode = new Map<string, AdminServiceCategoryUsage>();

  for (const document of providersSnapshot.docs) {
    const data = document.data();
    if (data.isDeleted === true || typeof data.providerCategory !== "string") {
      continue;
    }
    const code = data.providerCategory.trim();
    if (code) {
      ensureUsageEntry(usageByCode, code).primaryProviders += 1;
    }
  }

  for (const document of servicesSnapshot.docs) {
    const data = document.data();
    if (data.isDeleted === true || typeof data.category !== "string") {
      continue;
    }
    const code = data.category.trim();
    if (code) {
      ensureUsageEntry(usageByCode, code).services += 1;
    }
  }

  for (const document of packagesSnapshot.docs) {
    const data = document.data();
    if (
      data.isDeleted === true ||
      (data.status !== "draft" && data.status !== "published") ||
      typeof data.serviceCategoryCode !== "string"
    ) {
      continue;
    }
    const code = data.serviceCategoryCode.trim();
    if (code) {
      ensureUsageEntry(usageByCode, code).packages += 1;
    }
  }

  return snapshot.docs
    .map((document): AdminServiceCategory | null => {
      const data = document.data();

      if (
        typeof data.name !== "string" ||
        !isServiceType(data.serviceType) ||
        !isStatus(data.status)
      ) {
        return null;
      }

      const name = data.name.trim();

      if (!name) {
        return null;
      }

      const usage = usageByCode.get(document.id) ?? {
        primaryProviders: 0,
        services: 0,
        packages: 0,
      };

      return {
        code: document.id,
        name,
        serviceType: data.serviceType,
        ...(parseCapacityCapabilities(
          data.capacityCapabilities,
        )
          ? {
              capacityCapabilities:
                parseCapacityCapabilities(
                  data.capacityCapabilities,
                ),
            }
          : {}),
        status: data.status,
        sortName:
          typeof data.sortName === "string" &&
          data.sortName.trim()
            ? data.sortName.trim()
            : name.toLowerCase(),
        usage,
      } satisfies AdminServiceCategory;
    })
    .filter(
      (category): category is AdminServiceCategory =>
        category !== null,
    )
    .sort((left, right) =>
      left.name.localeCompare(
        right.name,
        undefined,
        {sensitivity: "base"},
      ),
    );
}
