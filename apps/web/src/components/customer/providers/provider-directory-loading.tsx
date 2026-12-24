import {ProviderDirectoryShell} from "@/components/customer/providers/provider-directory-shell";

function ProviderDirectoryLoadingBody({
  label,
}: {
  label: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="grid min-w-0 gap-5"
    >
      <span className="sr-only">{label}.</span>

      <div className="h-24 animate-pulse rounded-[20px] border border-feasta-border-soft bg-white shadow-sm motion-reduce:animate-none" />

      <div className="grid min-w-0 gap-3 rounded-[20px] border border-feasta-border-soft bg-white p-4 shadow-sm sm:p-5">
        <div className="h-5 w-48 max-w-full animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded bg-primary-tint/70 motion-reduce:animate-none" />
        <div className="mt-2 flex flex-wrap gap-2">
          {Array.from({length: 4}, (_, index) => (
            <div
              key={index}
              className="h-10 w-28 animate-pulse rounded-full bg-primary-tint motion-reduce:animate-none"
            />
          ))}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({length: 8}, (_, index) => (
          <div
            key={index}
            className="overflow-hidden rounded-2xl border border-feasta-border-soft bg-white shadow-sm"
          >
            <div className="aspect-[4/3] animate-pulse bg-primary-tint motion-reduce:animate-none" />
            <div className="grid gap-2.5 p-3">
              <div className="mx-auto h-4 w-3/5 animate-pulse rounded bg-primary-tint-strong motion-reduce:animate-none" />
              <div className="mx-auto h-3 w-2/5 animate-pulse rounded bg-primary-tint motion-reduce:animate-none" />
              <div className="mx-auto h-3 w-4/5 animate-pulse rounded bg-primary-tint/70 motion-reduce:animate-none" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProviderDirectoryLoading({
  label = "Loading marketplace providers",
  embedded = false,
}: {
  label?: string;
  /** Skip the directory shell chrome for in-app navigation overlays. */
  embedded?: boolean;
}) {
  if (embedded) {
    return <ProviderDirectoryLoadingBody label={label} />;
  }

  return (
    <ProviderDirectoryShell>
      <ProviderDirectoryLoadingBody label={label} />
    </ProviderDirectoryShell>
  );
}
