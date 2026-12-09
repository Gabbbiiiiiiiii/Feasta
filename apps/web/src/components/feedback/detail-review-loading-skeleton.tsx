function SkeletonBar({className}: {className: string}) {
  return (
    <div
      aria-hidden="true"
      className={`max-w-full animate-pulse rounded-md bg-skeleton motion-reduce:animate-none ${className}`}
    />
  );
}

export function DetailReviewLoadingSkeleton({
  label = "Loading details…",
  variant = "booking",
}: {
  label?: string;
  variant?: "booking" | "review" | "payment";
}) {
  if (variant === "payment") {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className="grid w-full min-w-0 items-start gap-4 @2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] @2xl:gap-5"
      >
        <span className="sr-only">{label}</span>

        <div className="grid min-w-0 gap-4 @2xl:gap-5">
          <div className="grid min-w-0 gap-4 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-28" />
            <div className="grid min-w-0 gap-3 @sm:grid-cols-2">
              <div className="grid min-w-0 gap-2 rounded-xl border border-feasta-divider bg-feasta-canvas/80 p-4">
                <SkeletonBar className="h-3 w-24" />
                <SkeletonBar className="h-7 w-3/4 max-w-36" />
              </div>
              <div className="grid min-w-0 gap-2 rounded-xl border border-feasta-divider bg-primary-tint/35 p-4">
                <SkeletonBar className="h-3 w-24" />
                <SkeletonBar className="h-7 w-3/4 max-w-36" />
              </div>
            </div>
            <div className="grid min-w-0 gap-3 border-t border-feasta-divider pt-4 @sm:grid-cols-2">
              <div className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-20" />
                <SkeletonBar className="h-4 w-3/4 max-w-28" />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-20" />
                <SkeletonBar className="h-4 w-1/2 max-w-20" />
              </div>
            </div>
          </div>

          <div className="grid min-w-0 gap-3 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-28" />
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="flex items-center justify-between gap-3 rounded-xl border border-feasta-divider px-3.5 py-2.5"
              >
                <SkeletonBar className="h-4 w-28" />
                <SkeletonBar className="h-6 w-20 rounded-full" />
              </div>
            ))}
          </div>
        </div>

        <div className="grid min-w-0 gap-4 @2xl:gap-5">
          <div className="grid min-w-0 gap-4 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-32" />
            <div className="grid min-w-0 gap-3.5 @sm:grid-cols-2">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="grid min-w-0 gap-1.5">
                  <SkeletonBar className="h-3 w-20" />
                  <SkeletonBar className="h-4 w-4/5 max-w-32" />
                </div>
              ))}
            </div>
          </div>

          <div className="grid min-w-0 gap-3 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-24" />
            {[0, 1, 2].map((index) => (
              <div key={index} className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-16" />
                <SkeletonBar className="h-4 w-3/4 max-w-40" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "review") {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className="grid w-full min-w-0 items-start gap-4 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] @2xl:gap-5"
      >
        <span className="sr-only">{label}</span>

        {/* Primary column skeleton: Customer feedback card */}
        <div className="grid min-w-0 gap-4 @2xl:gap-5">
          <div className="grid min-w-0 gap-4 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-28" />

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-feasta-divider pb-4">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <SkeletonBar className="size-10 shrink-0 rounded-full" />
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <SkeletonBar className="h-4 w-3/4 max-w-36" />
                  <SkeletonBar className="h-3 w-1/2 max-w-24" />
                </div>
              </div>
              <SkeletonBar className="h-7 w-28 shrink-0 rounded-full" />
            </div>

            <div className="grid min-w-0 gap-2.5 rounded-xl border border-feasta-divider bg-feasta-canvas/80 p-4">
              <SkeletonBar className="h-3 w-24" />
              <SkeletonBar className="h-4 w-full" />
              <SkeletonBar className="h-4 w-11/12" />
              <SkeletonBar className="h-4 w-2/3" />
            </div>
          </div>
        </div>

        {/* Context column skeleton: Event & service + Visibility & activity */}
        <div className="grid min-w-0 gap-4 @2xl:gap-5">
          <div className="grid min-w-0 gap-4 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-28" />
            <div className="grid min-w-0 gap-4 @sm:grid-cols-2">
              <div className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-20" />
                <SkeletonBar className="h-4 w-3/4 max-w-28" />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-20" />
                <SkeletonBar className="h-4 w-4/5 max-w-32" />
              </div>
            </div>
            <div className="grid min-w-0 gap-1.5 border-t border-feasta-divider pt-4">
              <SkeletonBar className="h-3 w-28" />
              <SkeletonBar className="h-4 w-3/5 max-w-44" />
            </div>
          </div>

          <div className="grid min-w-0 gap-4 overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
            <SkeletonBar className="h-3 w-32" />
            <div className="grid min-w-0 gap-2 border-b border-feasta-divider pb-4">
              <SkeletonBar className="h-6 w-20 rounded-full" />
              <SkeletonBar className="h-3.5 w-5/6" />
            </div>
            <div className="grid min-w-0 gap-3 @sm:grid-cols-2">
              <div className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-16" />
                <SkeletonBar className="h-4 w-4/5 max-w-32" />
              </div>
              <div className="grid min-w-0 gap-1.5">
                <SkeletonBar className="h-3 w-16" />
                <SkeletonBar className="h-4 w-4/5 max-w-32" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="grid w-full min-w-0 items-start gap-5 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"
    >
      <span className="sr-only">{label}</span>

      {/* Left column skeleton: Event Overview + Customer */}
      <div className="grid min-w-0 gap-5">
        <div className="grid min-w-0 gap-5 overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-card">
          <SkeletonBar className="h-3.5 w-28" />
          <div className="grid min-w-0 gap-4 border-b border-border/70 pb-5 @sm:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="grid min-w-0 gap-2">
                <SkeletonBar className="h-3 w-2/3 max-w-20" />
                <SkeletonBar className="h-5 w-4/5 max-w-28" />
                <SkeletonBar className="h-5 w-2/3 max-w-20 rounded-md" />
              </div>
            ))}
          </div>
          <div className="grid min-w-0 gap-2">
            <SkeletonBar className="h-3 w-16" />
            <SkeletonBar className="h-4 w-5/6" />
            <div className="mt-1 flex flex-wrap gap-3">
              <SkeletonBar className="h-3.5 w-24" />
              <SkeletonBar className="h-3.5 w-24" />
            </div>
          </div>
        </div>

        <div className="grid min-w-0 gap-4 overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-card">
          <SkeletonBar className="h-3.5 w-20" />
          <div className="flex min-w-0 items-center gap-3.5">
            <SkeletonBar className="size-11 shrink-0 rounded-full" />
            <div className="grid min-w-0 flex-1 gap-2">
              <SkeletonBar className="h-5 w-3/5 max-w-40" />
              <div className="flex flex-wrap gap-3">
                <SkeletonBar className="h-4 w-3/4 max-w-48" />
                <SkeletonBar className="h-4 w-1/2 max-w-32" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right column skeleton: Net earning + Package + Payment terms */}
      <div className="grid min-w-0 gap-5 overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-card">
        <div className="grid min-w-0 gap-2.5 rounded-xl border border-border/80 bg-secondary/45 p-4">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <SkeletonBar className="h-3 w-1/2 max-w-28" />
            <SkeletonBar className="h-5 w-20 shrink-0 rounded-full" />
          </div>
          <SkeletonBar className="h-8 w-2/3 max-w-32" />
          <SkeletonBar className="h-3.5 w-4/5 max-w-44" />
        </div>

        <div className="grid min-w-0 gap-2">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <SkeletonBar className="h-5 w-3/5 max-w-40" />
            <SkeletonBar className="h-6 w-20 shrink-0 rounded-md" />
          </div>
          <SkeletonBar className="h-3.5 w-4/5 max-w-48" />
          <SkeletonBar className="mt-1 h-10 w-full rounded-xl" />
        </div>

        <div className="grid min-w-0 gap-2.5 border-t border-border pt-4">
          <SkeletonBar className="h-3.5 w-28" />
          <div className="flex min-w-0 items-center justify-between gap-2">
            <SkeletonBar className="h-4 w-3/5 max-w-40" />
            <SkeletonBar className="h-4 w-16 shrink-0" />
          </div>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <SkeletonBar className="h-4 w-1/2 max-w-32" />
            <SkeletonBar className="h-4 w-16 shrink-0" />
          </div>
          <SkeletonBar className="mt-1 h-3.5 w-3/5 max-w-36" />
          <SkeletonBar className="h-3.5 w-full" />
          <SkeletonBar className="mt-2 h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
