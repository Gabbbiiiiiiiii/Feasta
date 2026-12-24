import {
  PackageSearch,
  Sparkles,
} from "lucide-react";
import type {ReactNode} from "react";

export function PackageDirectoryShell({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="-mx-4 -my-6 min-h-[calc(100dvh-4rem)] bg-feasta-canvas px-4 py-6 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="mx-auto w-full max-w-[1320px] min-w-0">
        <section className="relative overflow-hidden rounded-[22px] border border-feasta-border-soft bg-white px-4 py-4 shadow-[0_8px_24px_rgb(0_75_59/0.04)] sm:px-6 sm:py-5 lg:px-7 lg:py-5">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -top-24 size-56 rounded-full bg-primary/[0.05] blur-3xl"
          />

          <div className="relative grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-secondary px-2.5 py-1">
                <Sparkles
                  aria-hidden="true"
                  className="size-3.5 text-primary-strong"
                />

                <span className="text-[10px] font-extrabold uppercase tracking-[0.13em] text-primary-strong">
                  FEASTA Marketplace
                </span>
              </div>

              <h1 className="mt-2.5 max-w-[680px] text-2xl font-extrabold tracking-[-0.04em] text-foreground sm:text-3xl lg:text-[34px] lg:leading-[1.08]">
                Start with a package.
                <span className="block text-primary">
                  Make the celebration yours.
                </span>
              </h1>

              <p className="mt-2 max-w-2xl text-sm leading-6 text-feasta-text-secondary sm:text-[15px] sm:leading-6">
                Explore published event packages from verified providers and
                compare the details that matter for your celebration.
              </p>
            </div>

            <div className="hidden lg:flex">
              <div className="flex items-center gap-2.5 rounded-[14px] border border-feasta-border-soft bg-feasta-canvas px-3 py-2">
                <div className="grid size-8 place-items-center rounded-lg bg-secondary text-primary-strong">
                  <PackageSearch
                    aria-hidden="true"
                    className="size-4"
                  />
                </div>

                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
                    Compare
                  </p>

                  <p className="mt-0.5 text-xs font-semibold text-feasta-text-secondary">
                    Packages for your event
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="mt-4 grid min-w-0 gap-4 sm:mt-5 sm:gap-5">
          {children}
        </div>
      </div>
    </div>
  );
}