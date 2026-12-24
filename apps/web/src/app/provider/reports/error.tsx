"use client";

import {ApplicationErrorState} from "@/components/feedback/application-states";

export default function ProviderReportsError({reset}: {reset: () => void}) {
  return (
    <section
      className="rounded-card border border-border bg-card"
      aria-label="Provider reports error"
    >
      <ApplicationErrorState
        kind="load"
        description="Your provider reports could not be loaded right now. Please try again."
        onRetry={reset}
      />
    </section>
  );
}
