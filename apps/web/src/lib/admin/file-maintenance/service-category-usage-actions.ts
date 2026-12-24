"use server";

import {unstable_rethrow} from "next/navigation";

import type {
  AdminServiceCategoryUsage,
} from "@/lib/admin/file-maintenance/admin-service-category-types";
import {requireAdmin} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

const USAGE_QUERY_LIMIT = 50;

export type ServiceCategoryUsageAction = "delete";

export type ServiceCategoryUsageCheckResult =
  | {
      ok: true;
      usage: AdminServiceCategoryUsage;
    }
  | {
      ok: false;
      error: string;
      usage?: AdminServiceCategoryUsage;
    };

function formatCount(
  count: number,
  singular: string,
  plural: string,
  hasMore?: boolean,
): string {
  const value = hasMore ? `${count}+` : String(count);
  return `${value} ${count === 1 && !hasMore ? singular : plural}`;
}

function formatUsageBlockedMessage(
  usage: AdminServiceCategoryUsage,
): string {
  const parts: string[] = [];

  if (usage.primaryProviders > 0) {
    parts.push(
      formatCount(
        usage.primaryProviders,
        "provider",
        "providers",
        usage.hasMoreProviders,
      ),
    );
  }
  if (usage.services > 0) {
    parts.push(
      formatCount(
        usage.services,
        "service",
        "services",
        usage.hasMoreServices,
      ),
    );
  }
  if (usage.packages > 0) {
    parts.push(
      formatCount(
        usage.packages,
        "draft or published package",
        "draft or published packages",
        usage.hasMorePackages,
      ),
    );
  }

  if (parts.length === 0) {
    return "This service category is currently assigned to a provider, service, or package and cannot be deleted.";
  }

  const assignmentList =
    parts.length === 1
      ? parts[0]
      : parts.length === 2
        ? `${parts[0]} and ${parts[1]}`
        : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;

  return `This service category cannot be deleted because it is still assigned to ${assignmentList}.`;
}

export async function checkServiceCategoryUsage(
  code: string,
  _action: ServiceCategoryUsageAction = "delete",
): Promise<ServiceCategoryUsageCheckResult> {
  void _action;
  await requireAdmin();

  if (typeof code !== "string" || !/^[a-z0-9_]{2,100}$/.test(code)) {
    return {
      ok: false,
      error: "Invalid service category.",
    };
  }

  try {
    // Hard usage only for permanent deletion. Soft deactivation is allowed
    // while in use so new registrations/listings are blocked and historical
    // transactions remain preserved.
    const [primaryProviders, services, packages] = await Promise.all([
      adminDb
        .collection("providers")
        .where("providerCategory", "==", code)
        .limit(USAGE_QUERY_LIMIT)
        .get(),
      adminDb
        .collection("addons")
        .where("category", "==", code)
        .limit(USAGE_QUERY_LIMIT)
        .get(),
      adminDb
        .collection("packages")
        .where("serviceCategoryCode", "==", code)
        .limit(USAGE_QUERY_LIMIT)
        .get(),
    ]);

    const primaryProviderCount = primaryProviders.docs.filter(
      (document) => document.data()?.isDeleted !== true,
    ).length;
    const serviceCount = services.docs.filter(
      (document) => document.data()?.isDeleted !== true,
    ).length;
    const packageCount = packages.docs.filter((document) => {
      const data = document.data() ?? {};
      if (data.isDeleted === true) {
        return false;
      }

      return data.status === "draft" || data.status === "published";
    }).length;

    const usage: AdminServiceCategoryUsage = {
      primaryProviders: primaryProviderCount,
      services: serviceCount,
      packages: packageCount,
      ...(primaryProviders.size === USAGE_QUERY_LIMIT &&
      primaryProviderCount > 0
        ? {hasMoreProviders: true}
        : {}),
      ...(services.size === USAGE_QUERY_LIMIT && serviceCount > 0
        ? {hasMoreServices: true}
        : {}),
      ...(packages.size === USAGE_QUERY_LIMIT && packageCount > 0
        ? {hasMorePackages: true}
        : {}),
    };

    if (
      primaryProviderCount > 0 ||
      serviceCount > 0 ||
      packageCount > 0
    ) {
      return {
        ok: false,
        error: formatUsageBlockedMessage(usage),
        usage,
      };
    }

    return {
      ok: true,
      usage,
    };
  } catch (error: unknown) {
    unstable_rethrow(error);
    console.error("Failed to check service category usage:", error);
    return {
      ok: false,
      error:
        "Could not verify service category usage right now. Please try again.",
    };
  }
}
