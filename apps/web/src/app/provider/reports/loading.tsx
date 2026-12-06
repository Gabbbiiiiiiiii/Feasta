import {PageHeading} from "@/components/layout/page-heading";

export default function ProviderReportsLoading() {
  return (
    <div className="grid min-w-0 gap-6" aria-busy="true">
      <PageHeading
        title="Reports"
        description="Track customer payments, review completed bookings, and monitor storefront performance."
      />

      <p className="sr-only" role="status">
        Loading provider reports
      </p>

      <div
        className="flex h-13 w-full max-w-md animate-pulse rounded-card border border-border bg-card p-1.5 motion-reduce:animate-none"
        aria-hidden="true"
      >
        <div className="h-full w-1/3 rounded-xl bg-muted" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
        {["One", "Two", "Three", "Four"].map((label) => (
          <section
            key={label}
            className="min-h-32 animate-pulse rounded-card border border-border bg-card p-5 shadow-card motion-reduce:animate-none"
          >
            <div className="h-4 w-32 rounded bg-muted" />
            <div className="mt-4 h-8 w-28 rounded bg-muted" />
          </section>
        ))}
      </div>

      <section
        className="min-h-72 animate-pulse rounded-card border border-border bg-card p-5 shadow-card motion-reduce:animate-none"
        aria-hidden="true"
      >
        <div className="h-10 w-full rounded bg-muted" />
        <div className="mt-4 h-52 w-full rounded bg-muted" />
      </section>
    </div>
  );
}
