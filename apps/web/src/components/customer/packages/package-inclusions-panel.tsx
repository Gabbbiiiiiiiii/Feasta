"use client";

import {Check, ChevronDown, ChevronUp, Search, X} from "lucide-react";
import {useMemo, useState, type ReactNode} from "react";

import {cn} from "@/lib/utils";

export type PackageInclusionGroup = {
  label: string;
  items: readonly string[];
};

const INITIAL_GROUP_LIMIT = 9;
const SEARCH_THRESHOLD = 12;
const TAB_THRESHOLD = 10;

export function PackageInclusionsPanel({
  inclusionGroups = [],
  children,
}: {
  inclusionGroups?: readonly PackageInclusionGroup[];
  children?: ReactNode;
}) {
  const [selectedGroup, setSelectedGroup] = useState<string>("__all__");
  const [query, setQuery] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const totalItems = useMemo(
    () => inclusionGroups.reduce((sum, group) => sum + group.items.length, 0),
    [inclusionGroups],
  );
  const showSearch = totalItems >= SEARCH_THRESHOLD;
  const showTabs = inclusionGroups.length >= 2 && totalItems >= TAB_THRESHOLD;

  const normalizedQuery = query.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const visibleGroups = useMemo(() => {
    const scoped =
      selectedGroup === "__all__" || isSearching
        ? inclusionGroups
        : inclusionGroups.filter((group) => group.label === selectedGroup);

    if (!isSearching) return scoped;

    return scoped
      .map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            item.toLowerCase().includes(normalizedQuery) ||
            group.label.toLowerCase().includes(normalizedQuery),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [inclusionGroups, isSearching, normalizedQuery, selectedGroup]);

  const matchingCount = useMemo(
    () => visibleGroups.reduce((sum, group) => sum + group.items.length, 0),
    [visibleGroups],
  );

  function toggleGroup(label: string) {
    setExpandedGroups((current) => {
      const next = new Set(current);
      if (next.has(label)) {
        next.delete(label);
      } else {
        next.add(label);
      }
      return next;
    });
  }

  return (
    <section
      aria-labelledby="package-inclusions"
      className="rounded-[20px] border border-feasta-border-soft bg-white p-4 shadow-[0_4px_18px_rgb(0_75_59/0.03)] sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
            Package inclusions
          </p>
          <h2
            id="package-inclusions"
            className="mt-1 text-lg font-extrabold tracking-[-0.025em] text-foreground sm:text-xl"
          >
            What comes with this package.
          </h2>
        </div>

        {showSearch ? (
          <div className="relative w-full sm:w-64">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-feasta-text-tertiary"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              aria-label="Search dishes and inclusions"
              placeholder="Search dishes or inclusions…"
              className="h-9 w-full rounded-full border border-feasta-border-soft bg-feasta-canvas pl-8 pr-8 text-xs font-medium text-foreground placeholder:text-feasta-text-tertiary outline-none transition-colors focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear inclusion search"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full text-feasta-text-tertiary hover:bg-feasta-surface-muted hover:text-foreground"
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {showTabs && !isSearching ? (
        <div
          role="tablist"
          aria-label="Inclusion categories"
          className="mt-3.5 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedGroup === "__all__"}
            onClick={() => setSelectedGroup("__all__")}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              selectedGroup === "__all__"
                ? "border-primary bg-primary text-white"
                : "border-feasta-border-soft bg-feasta-canvas text-feasta-text-secondary hover:border-primary/30 hover:text-foreground",
            )}
          >
            All
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none",
                selectedGroup === "__all__"
                  ? "bg-white/20 text-white"
                  : "bg-white text-feasta-text-secondary",
              )}
            >
              {totalItems}
            </span>
          </button>

          {inclusionGroups.map((group) => {
            const active = selectedGroup === group.label;
            return (
              <button
                key={group.label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedGroup(group.label)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  active
                    ? "border-primary bg-primary text-white"
                    : "border-feasta-border-soft bg-feasta-canvas text-feasta-text-secondary hover:border-primary/30 hover:text-foreground",
                )}
              >
                <span className="max-w-[14rem] truncate">{group.label}</span>
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none",
                    active
                      ? "bg-white/20 text-white"
                      : "bg-white text-feasta-text-secondary",
                  )}
                >
                  {group.items.length}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {isSearching ? (
        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-feasta-text-secondary">
          <p role="status">
            Showing {matchingCount} of {totalItems} items
          </p>
          <button
            type="button"
            onClick={() => setQuery("")}
            className="font-semibold text-primary-strong hover:underline"
          >
            Reset filter
          </button>
        </div>
      ) : null}

      {visibleGroups.length === 0 && isSearching ? (
        <div className="mt-4 rounded-xl border border-feasta-border-soft bg-feasta-canvas px-4 py-5 text-center text-xs text-feasta-text-secondary">
          No dishes or inclusions match &ldquo;{query.trim()}&rdquo;.
        </div>
      ) : (
        <div className="mt-4 divide-y divide-feasta-divider">
          {visibleGroups.map((group, index) => {
            const isExpanded =
              isSearching ||
              selectedGroup !== "__all__" ||
              expandedGroups.has(group.label);
            const hasOverflow =
              !isExpanded && group.items.length > INITIAL_GROUP_LIMIT;
            const displayedItems = hasOverflow
              ? group.items.slice(0, INITIAL_GROUP_LIMIT)
              : group.items;
            const remainingCount = group.items.length - displayedItems.length;

            return (
              <div
                key={group.label}
                className={index === 0 ? "pb-4 last:pb-0" : "py-4 last:pb-0"}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-foreground">
                    {group.label}
                  </h3>
                  <span className="rounded-full bg-feasta-canvas px-2 py-0.5 text-[11px] font-semibold text-feasta-text-secondary">
                    {group.items.length}{" "}
                    {group.items.length === 1 ? "item" : "items"}
                  </span>
                </div>

                <ul className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                  {displayedItems.map((inclusion) => (
                    <li
                      key={inclusion}
                      className="flex min-w-0 items-start gap-2 rounded-lg border border-feasta-border-soft/70 bg-feasta-canvas/60 px-2.5 py-1.5"
                    >
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-primary"
                      />
                      <span className="min-w-0 break-words text-[13px] font-medium leading-5 text-foreground">
                        {inclusion}
                      </span>
                    </li>
                  ))}
                </ul>

                {group.items.length > INITIAL_GROUP_LIMIT &&
                !isSearching &&
                selectedGroup === "__all__" ? (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleGroup(group.label)}
                    className="mt-2.5 inline-flex items-center gap-1 rounded-full border border-primary/20 bg-primary-tint/50 px-3 py-1 text-xs font-semibold text-primary-strong transition-colors hover:bg-primary-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {isExpanded ? (
                      <>
                        Show less
                        <ChevronUp aria-hidden="true" className="size-3.5" />
                      </>
                    ) : (
                      <>
                        Show all {group.items.length} items (+{remainingCount}{" "}
                        more)
                        <ChevronDown aria-hidden="true" className="size-3.5" />
                      </>
                    )}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {children}
    </section>
  );
}
