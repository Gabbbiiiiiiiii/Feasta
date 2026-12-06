export default function CustomerFavoritesLoading() {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Loading favorite providers"
      className="grid min-w-0 gap-4 sm:gap-6"
    >
      <div className="grid gap-2.5 sm:gap-3">
        <div className="h-3 w-36 animate-pulse rounded bg-skeleton motion-reduce:animate-none" />
        <div className="h-8 w-full max-w-md animate-pulse rounded bg-skeleton motion-reduce:animate-none sm:h-10" />
        <div className="h-5 w-full max-w-xl animate-pulse rounded bg-skeleton motion-reduce:animate-none" />
      </div>
      <div className="grid min-w-0 auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({length: 3}, (_, index) => (
          <div
            key={index}
            aria-hidden="true"
            className="h-80 animate-pulse rounded-2xl border border-border bg-card shadow-card motion-reduce:animate-none"
          />
        ))}
      </div>
      <span className="sr-only">Loading favorite providers.</span>
    </section>
  );
}
