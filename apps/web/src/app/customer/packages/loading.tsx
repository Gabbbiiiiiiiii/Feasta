import {PackageDirectoryShell} from "@/components/customer/packages/package-directory-shell";

export default function CustomerPackagesLoading() {
  return (
    <PackageDirectoryShell>
      <div
        role="status"
        aria-busy="true"
        aria-label="Loading packages"
        className="grid min-w-0 gap-5"
      >
        <span className="sr-only">Loading marketplace packages.</span>
        <div className="h-24 animate-pulse rounded-xl border border-feasta-border-strong bg-white shadow-sm motion-reduce:animate-none" />
        <div className="grid min-w-0 auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({length: 8}, (_, index) => (
            <div key={index} className="overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
              <div className="aspect-[16/10] animate-pulse bg-primary-tint motion-reduce:animate-none" />
              <div className="grid gap-1.5 p-3">
                <div className="h-4 w-4/5 animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
                <div className="h-3 w-3/5 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
                <div className="mt-1 h-3 w-2/5 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
                <div className="mt-1.5 h-8 animate-pulse rounded-[10px] bg-secondary motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </PackageDirectoryShell>
  );
}
