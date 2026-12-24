export function PackageDetailLoading({
  label = "Loading package details",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="mx-auto grid w-full max-w-[1240px] min-w-0 gap-5"
    >
      <span className="sr-only">{label}.</span>

      <div className="h-10 w-40 max-w-full animate-pulse rounded-full bg-primary-tint motion-reduce:animate-none" />

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-5">
          <div className="overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white shadow-sm">
            <div className="grid gap-3 border-b border-feasta-border-soft px-5 py-4 sm:px-6">
              <div className="h-8 w-3/4 max-w-md animate-pulse rounded-lg bg-primary-tint-strong motion-reduce:animate-none" />
              <div className="h-4 w-48 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
              <div className="h-4 w-56 animate-pulse rounded bg-primary-tint/70 motion-reduce:animate-none" />
            </div>
            <div className="aspect-[16/10] animate-pulse bg-primary-tint motion-reduce:animate-none sm:aspect-[2/1]" />
            <div className="grid gap-3 border-t border-feasta-border-soft px-5 py-4 sm:grid-cols-3 sm:px-6">
              <div className="h-12 animate-pulse rounded-xl bg-primary-tint/80 motion-reduce:animate-none" />
              <div className="h-12 animate-pulse rounded-xl bg-primary-tint/80 motion-reduce:animate-none" />
              <div className="h-12 animate-pulse rounded-xl bg-primary-tint/80 motion-reduce:animate-none" />
            </div>
          </div>

          <div className="overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white p-5 shadow-sm sm:p-6">
            <div className="h-5 w-48 animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="h-28 animate-pulse rounded-2xl bg-primary-tint motion-reduce:animate-none" />
              <div className="h-28 animate-pulse rounded-2xl bg-primary-tint motion-reduce:animate-none" />
            </div>
          </div>
        </div>

        <aside className="grid min-w-0 gap-4 lg:sticky lg:top-24">
          <div className="overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white p-5 shadow-sm">
            <div className="h-4 w-24 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
            <div className="mt-3 h-8 w-40 animate-pulse rounded-lg bg-primary-tint-strong motion-reduce:animate-none" />
            <div className="mt-4 h-24 animate-pulse rounded-2xl bg-primary-tint/70 motion-reduce:animate-none" />
            <div className="mt-4 h-12 w-full animate-pulse rounded-full bg-primary-tint-strong motion-reduce:animate-none" />
            <div className="mt-3 h-12 w-full animate-pulse rounded-full bg-primary-tint motion-reduce:animate-none" />
          </div>
        </aside>
      </div>
    </div>
  );
}
