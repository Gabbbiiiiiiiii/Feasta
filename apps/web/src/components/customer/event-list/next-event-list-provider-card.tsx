"use client";

import {ArrowRight, ListChecks} from "lucide-react";
import Link from "next/link";

import {
  openCustomerEventList,
  type CustomerPackageEventListItem,
} from "@/lib/customer/event-list/customer-event-list";
import {useSharedEventListItems} from "@/lib/customer/event-list/use-shared-event-list-items";
import {
  formatCustomerEventDate,
  formatCustomerEventTime,
} from "@/lib/customer/planning/event-planning-context";

const money = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});

export function NextEventListProviderCard() {
  const {items} = useSharedEventListItems();

  const remainingProviders: CustomerPackageEventListItem[] = [];
  const seenProviders = new Set<string>();
  for (const item of items) {
    if (item.type === "custom_menu") continue;
    if (seenProviders.has(item.providerId)) continue;
    seenProviders.add(item.providerId);
    remainingProviders.push(item);
  }

  if (remainingProviders.length === 0) return null;

  const next = remainingProviders[0];
  const count = remainingProviders.length;
  const price = next.configuration?.estimatedTotal ?? next.price;
  const href = next.configuration
    ? `/customer/packages/${encodeURIComponent(next.packageId)}/book?${new URLSearchParams(
        {
          eventListProvider: next.providerId,
          eventListIntent: "review",
        },
      )}`
    : `/customer/packages/${encodeURIComponent(next.packageId)}/book`;

  return (
    <div
      aria-label="Next provider in your Event List"
      className="relative mt-4 rounded-[18px] border border-primary/20 bg-white p-4 shadow-[0_4px_16px_rgb(0_75_59/0.05)]"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary-strong">
            <ListChecks aria-hidden="true" strokeWidth={2} className="size-5" />
          </span>

          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-primary-strong">
              {count === 1
                ? "1 more provider waiting in your Event List"
                : `${count} more providers waiting in your Event List`}
            </p>
            <p className="mt-1 truncate text-sm font-bold text-foreground">
              {next.providerName} &middot; {next.packageName}
            </p>
            <p className="mt-0.5 text-xs text-feasta-text-secondary">
              {next.configuration
                ? `${formatCustomerEventDate(next.configuration.event.eventDate)} · ${formatCustomerEventTime(next.configuration.event.eventTime)}–${formatCustomerEventTime(next.configuration.event.eventEndTime)} · ${next.configuration.event.guestCount} guests`
                : "Ready to set your event details"}
              {price !== null ? ` · ${money.format(price)}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <Link
            href={href}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold !text-white shadow-sm outline-none transition-colors hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            style={{color: "#ffffff"}}
          >
            <span>
              {next.configuration
                ? `Review & Request ${next.providerName}`
                : `Set Details for ${next.providerName}`}
            </span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>

          <button
            type="button"
            onClick={() => openCustomerEventList()}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-feasta-border-soft bg-feasta-canvas px-3.5 text-xs font-semibold text-foreground outline-none transition-colors hover:border-primary/30 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ListChecks aria-hidden="true" className="size-3.5" />
            Open Event List
          </button>
        </div>
      </div>
    </div>
  );
}
