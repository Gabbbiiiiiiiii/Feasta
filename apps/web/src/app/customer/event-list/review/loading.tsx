export default function CustomerEventListReviewLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading Event List review"
      className="grid min-w-0 gap-4"
    >
      <span className="sr-only">Loading Event List review.</span>
      <div className="h-24 animate-pulse rounded-[24px] border border-feasta-border-soft bg-white motion-reduce:animate-none" />
      <div className="grid gap-3">
        <div className="h-8 w-64 max-w-full animate-pulse rounded-lg bg-primary-tint-strong motion-reduce:animate-none" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
      </div>
      {Array.from({length: 3}, (_, index) => (
        <div
          key={index}
          className="h-40 animate-pulse rounded-[24px] border border-feasta-border-soft bg-white motion-reduce:animate-none"
        />
      ))}
      <div className="h-14 w-full animate-pulse rounded-full bg-primary-tint-strong motion-reduce:animate-none sm:ml-auto sm:w-56" />
    </div>
  );
}
