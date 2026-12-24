"use client";

export function EventListDrawerCardSkeleton({
  label = "Removing selection from Event List",
}: {
  label?: string;
}) {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-testid="event-list-deleting-skeleton"
      className="rounded-[20px] border border-feasta-border-soft bg-white p-4 shadow-[0_2px_10px_rgb(9_59_38/0.04)]"
    >
      <span className="sr-only">{label}…</span>

      {/* Provider header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="size-9 shrink-0 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="h-3.5 w-28 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
              <div className="h-4 w-16 animate-pulse rounded-full bg-primary-tint/70 motion-reduce:animate-none" />
            </div>
            <div className="h-3 w-40 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-feasta-canvas px-2 py-0.5 text-[11px] font-semibold text-feasta-text-tertiary">
          Removing…
        </span>
      </div>

      {/* Package / service row */}
      <div className="mt-3.5 flex items-center gap-3">
        <div className="size-14 shrink-0 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-3.5 w-36 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
          <div className="h-3 w-24 animate-pulse rounded-full bg-primary-tint/60 motion-reduce:animate-none" />
          <div className="h-3 w-32 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
        </div>
        <div className="h-8 w-14 shrink-0 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
      </div>

      {/* Subtotal row */}
      <div className="mt-3.5 flex items-center justify-between border-t border-feasta-divider pt-3">
        <div className="h-3.5 w-16 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
        <div className="h-4 w-20 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
      </div>

      {/* CTA button placeholder */}
      <div className="mt-3 h-11 w-full animate-pulse rounded-full bg-feasta-surface-muted/90 motion-reduce:animate-none" />
    </section>
  );
}

export function EventListDrawerItemRowSkeleton({
  label = "Removing item from Event List",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-testid="event-list-item-deleting-skeleton"
      className="flex items-center gap-3 rounded-xl border border-feasta-border-soft/70 bg-feasta-canvas/50 p-2.5"
    >
      <span className="sr-only">{label}…</span>
      <div className="size-12 shrink-0 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="h-3.5 w-32 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
        <div className="h-3 w-24 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
      </div>
      <span className="shrink-0 text-[11px] font-semibold text-feasta-text-tertiary">
        Removing…
      </span>
    </div>
  );
}

export function EventListReviewCardSkeleton({
  label = "Removing provider selection from Event List",
}: {
  label?: string;
}) {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-testid="event-list-review-deleting-skeleton"
      className="overflow-hidden rounded-[24px] border border-feasta-border-soft bg-white shadow-[0_8px_28px_rgb(0_75_59/0.04)]"
    >
      <span className="sr-only">{label}…</span>
      <header className="flex items-center justify-between gap-4 border-b border-feasta-divider bg-feasta-canvas px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="size-10 shrink-0 animate-pulse rounded-xl bg-feasta-surface-muted motion-reduce:animate-none" />
          <div className="space-y-1.5">
            <div className="h-2.5 w-16 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
            <div className="h-4 w-36 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
          </div>
        </div>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-feasta-text-tertiary">
          Removing…
        </span>
      </header>

      <div className="p-4 sm:p-5">
        <div className="grid gap-3 rounded-[16px] border border-feasta-border-soft bg-white p-3.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]">
          <div className="size-[72px] animate-pulse rounded-xl bg-feasta-surface-muted motion-reduce:animate-none" />
          <div className="space-y-2">
            <div className="h-4 w-44 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
            <div className="h-3 w-56 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
            <div className="h-3 w-36 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
          </div>
          <div className="flex items-start gap-2">
            <div className="h-9 w-24 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
            <div className="h-9 w-20 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
          </div>
        </div>
      </div>

      <footer className="flex items-center justify-between border-t border-feasta-divider bg-feasta-canvas/60 px-5 py-4 sm:px-6">
        <div className="h-3.5 w-48 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
        <div className="h-11 w-44 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
      </footer>
    </section>
  );
}

export function EventListReviewItemSkeleton({
  label = "Removing item from Event List",
}: {
  label?: string;
}) {
  return (
    <article
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-testid="event-list-review-item-deleting-skeleton"
      className="grid min-w-0 gap-3 rounded-[16px] border border-feasta-border-soft bg-feasta-canvas/40 p-3.5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]"
    >
      <span className="sr-only">{label}…</span>
      <div className="size-[72px] animate-pulse rounded-xl bg-feasta-surface-muted motion-reduce:animate-none" />
      <div className="space-y-2 self-center">
        <div className="h-4 w-40 animate-pulse rounded-full bg-feasta-surface-muted motion-reduce:animate-none" />
        <div className="h-3 w-52 animate-pulse rounded-full bg-feasta-canvas motion-reduce:animate-none" />
      </div>
      <div className="flex items-center sm:justify-end">
        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-feasta-text-tertiary">
          Removing…
        </span>
      </div>
    </article>
  );
}
