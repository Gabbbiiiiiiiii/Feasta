export function ProviderPackageResultsSkeleton({
  label = "Loading package results",
  count = 8,
}: {
  label?: string;
  count?: number;
}) {
  return (
    <section
      role="status"
      aria-label={label}
      aria-busy="true"
      className="grid min-w-0 auto-rows-fr grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4"
    >
      {Array.from({length: count}, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="flex flex-col overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
        >
          <div className="aspect-[16/10] animate-pulse bg-primary-tint motion-reduce:animate-none" />
          <div className="grid flex-1 gap-1.5 p-3">
            <div className="h-4 w-4/5 animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
            <div className="h-3 w-3/5 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
            <div className="mt-0.5 h-3 w-2/5 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
            <div className="mt-2 border-t border-feasta-divider pt-2">
              <div className="flex items-end justify-between gap-2">
                <div className="grid gap-1">
                  <div className="h-2.5 w-16 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
                  <div className="h-5 w-20 animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
                </div>
                <div className="h-3.5 w-20 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
              </div>
              <div className="mt-2 h-4 w-32 animate-pulse rounded-full bg-secondary motion-reduce:animate-none" />
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 border-t border-feasta-divider pt-2">
              <div className="h-8 w-20 animate-pulse rounded-lg bg-secondary motion-reduce:animate-none" />
              <div className="size-8 animate-pulse rounded-lg bg-secondary motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      ))}
    </section>
  );
}
