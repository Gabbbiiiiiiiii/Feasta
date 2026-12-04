export function EventCustomizationLoading({
  label = "Loading event customization",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="mx-auto grid w-full max-w-[1240px] min-w-0 gap-4 sm:gap-5"
    >
      <span className="sr-only">{label}.</span>
      <div className="h-11 w-52 max-w-full animate-pulse rounded-full bg-primary-tint-strong motion-reduce:animate-none" />
      <div className="grid gap-2">
        <div className="h-8 w-72 max-w-full animate-pulse rounded-lg bg-primary-tint-strong motion-reduce:animate-none" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
      </div>
      <div className="rounded-[26px] border border-feasta-border-soft bg-white p-5 shadow-sm sm:p-6">
        <div className="h-4 w-28 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
        <div className="mt-3 h-7 w-56 max-w-full animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {Array.from({length: 6}, (_, index) => (
            <div
              key={index}
              className="h-14 animate-pulse rounded-xl bg-primary-tint/80 motion-reduce:animate-none"
            />
          ))}
        </div>
        <div className="mt-6 flex justify-end">
          <div className="h-12 w-40 animate-pulse rounded-full bg-primary-tint-strong motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
