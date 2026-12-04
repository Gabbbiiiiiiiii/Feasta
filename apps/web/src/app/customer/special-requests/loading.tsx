import {PageHeading} from "@/components/layout/page-heading";

export default function CustomerSpecialRequestsLoading() {
  return (
    <div
      className="mx-auto grid w-full min-w-0 max-w-6xl gap-4 p-4 sm:p-6"
      role="status"
      aria-busy="true"
      aria-label="Loading special requests"
    >
      <PageHeading
        title="My Special Requests"
        description="Track your Drop-Off requests and review price offers."
      />
      <span className="sr-only">Loading special requests…</span>
      {Array.from({length: 3}, (_, index) => (
        <div
          key={index}
          className="h-36 animate-pulse rounded-card border border-border bg-card motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}
