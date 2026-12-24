import type {Metadata} from "next";

import {PackageDirectoryShell} from "@/components/customer/packages/package-directory-shell";
import {PackageFilterForm} from "@/components/customer/packages/package-filter-form";
import {PackagePagination} from "@/components/customer/packages/package-pagination";
import {PackageResults} from "@/components/customer/packages/package-results";
import {getPublicPackagePage} from "@/lib/customer/discovery/package-discovery-service";
import {parsePackageDiscoveryFilters} from "@/lib/customer/discovery/package-query";
import {getActiveOccasionOptions} from "@/lib/customer/planning/active-occasion-options-service";

export const metadata: Metadata = {
  title: {absolute: "Packages | FEASTA Marketplace"},
  description: "Compare public event packages from verified FEASTA providers.",
};

export default async function CustomerPackagesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedParams, occasionOptions] = await Promise.all([
    searchParams,
    getActiveOccasionOptions(),
  ]);
  const filters = parsePackageDiscoveryFilters(
    resolvedParams,
    occasionOptions.map((option) => option.id),
  );
  const page = await getPublicPackagePage(filters);

  return (
    <PackageDirectoryShell>
      <PackageFilterForm filters={filters} occasionOptions={occasionOptions} />
      <div className="grid min-w-0 gap-5">
        <PackageResults page={page} filters={filters} />
        <PackagePagination page={page} filters={filters} />
      </div>
    </PackageDirectoryShell>
  );
}
