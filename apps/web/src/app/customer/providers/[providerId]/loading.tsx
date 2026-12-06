export default function PublicProviderDetailLoading() {
  return (
    <div
      className="grid min-w-0 gap-5 sm:gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading provider profile"
    >
      <h1 className="sr-only">Provider profile</h1>
      <div className="h-11 w-40 max-w-full animate-pulse rounded-full bg-primary-tint-strong motion-reduce:animate-none" />
      <div className="overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white">
        <div className="h-[clamp(9.5rem,20vw,15rem)] animate-pulse bg-primary-tint motion-reduce:animate-none" />
        <div className="grid min-w-0 items-start gap-4 p-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:p-6">
          <div className="size-20 shrink-0 animate-pulse rounded-[20px] border-4 border-white bg-primary-tint shadow-sm motion-reduce:animate-none sm:size-24" />
          <div className="grid min-w-0 gap-3">
            <div className="h-5 w-48 max-w-full animate-pulse rounded-full bg-primary-tint motion-reduce:animate-none" />
            <div className="h-9 w-2/3 animate-pulse rounded-lg bg-primary-tint-strong motion-reduce:animate-none" />
            <div className="h-5 w-60 max-w-full animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
          </div>
        </div>
      </div>
      <div className="flex gap-2 rounded-[20px] border border-feasta-border-soft bg-white p-1.5">
        <div className="h-11 w-32 animate-pulse rounded-[14px] bg-primary-tint-strong motion-reduce:animate-none" />
        <div className="h-11 w-28 animate-pulse rounded-[14px] bg-primary-tint motion-reduce:animate-none" />
        <div className="h-11 w-24 animate-pulse rounded-[14px] bg-primary-tint motion-reduce:animate-none" />
      </div>
      <div className="rounded-[26px] border border-feasta-border-soft bg-white p-5 sm:p-6">
        <div className="h-6 w-44 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
        <div className="mt-5 grid min-w-0 auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({length: 8}, (_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-[18px] border border-feasta-border-soft bg-white"
            >
              <div className="aspect-[16/10] animate-pulse bg-primary-tint motion-reduce:animate-none" />
              <div className="grid gap-1.5 p-3">
                <div className="h-4 w-4/5 animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
                <div className="mt-1 h-8 animate-pulse rounded-[10px] bg-secondary motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
