import {PageHeading} from "@/components/layout/page-heading";
import {LoadingSkeleton} from "@/components/feedback/loading";
import {ProviderPackageResultsSkeleton} from "./provider-package-results-skeleton";

export default function ProviderPackagesLoading() {
  return (
    <div
      className="grid min-w-0 gap-4"
      role="status"
      aria-label="Loading provider packages"
      aria-busy="true"
    >
      <PageHeading
        eyebrow="Provider management"
        title="Packages"
        description="Create and manage the packages customers can discover and book through FEASTA."
      />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        {["Total packages", "Published", "Drafts", "Archived"].map((label) => (
          <div
            key={label}
            className="flex min-h-16 items-center justify-between gap-3 rounded-[16px] border border-feasta-border-soft bg-white px-3.5 py-2.5 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:px-4"
          >
            <p className="text-xs font-semibold text-feasta-text-secondary sm:text-sm">{label}</p>
            <LoadingSkeleton className="h-6 w-10" />
          </div>
        ))}
      </div>
      <div className="grid gap-3 rounded-[18px] border border-feasta-border-soft bg-white p-3.5 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:grid-cols-2 sm:p-4 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        {Array.from({length: 4}, (_, index) => (
          <LoadingSkeleton key={index} className="h-11 w-full" />
        ))}
      </div>
      <ProviderPackageResultsSkeleton />
    </div>
  );
}
