import {PageHeading} from "@/components/layout/page-heading";

export default function CustomerMessagesLoading() {
  return (
    <div className="grid min-w-0 gap-4 sm:gap-6" aria-busy="true">
      <PageHeading
        eyebrow="Your events"
        title="Messages"
        description="Communicate with providers connected to your FEASTA events."
        className="pb-3 sm:pb-4 [&>div>h1]:text-2xl sm:[&>div>h1]:text-3xl lg:[&>div>h1]:text-4xl"
      />
      <p className="sr-only" role="status">Loading customer messages</p>
      <div
        aria-hidden="true"
        className="grid h-[calc(100dvh-var(--feasta-marketplace-header-height,7.25rem)-7.25rem)] min-h-[28rem] overflow-hidden rounded-card border border-border bg-card shadow-card lg:h-[calc(100dvh-13rem)] lg:min-h-[36rem] lg:grid-cols-[minmax(18rem,0.85fr)_minmax(0,1.65fr)]"
      >
        <div className="animate-pulse border-b border-border p-5 motion-reduce:animate-none lg:border-b-0 lg:border-r">
          <div className="h-6 w-40 rounded bg-muted" />
          <div className="mt-6 grid gap-4">
            {[1, 2, 3, 4].map((item) => (
              <div key={item} className="h-24 rounded-xl bg-muted" />
            ))}
          </div>
        </div>
        <div className="animate-pulse p-6 motion-reduce:animate-none">
          <div className="h-14 rounded-xl bg-muted" />
          <div className="mt-8 h-80 rounded-xl bg-muted" />
          <div className="mt-6 h-20 rounded-xl bg-muted" />
        </div>
      </div>
    </div>
  );
}
