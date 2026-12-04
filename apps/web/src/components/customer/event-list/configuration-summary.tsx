"use client";

import type {CustomerPackageEventListItem} from "@/lib/customer/event-list/customer-event-list";
import {effectiveDropOffOrderQuantity} from "@/lib/customer/event-list/event-list-interactive-helpers";
import {cateringPackageServiceTierLabel} from "@/lib/catering/catering-service-tier";
import {
  formatCustomerEventDate,
  formatCustomerEventTime,
} from "@/lib/customer/planning/event-planning-context";

export function ConfigurationSummary({
  item,
}: {
  item: CustomerPackageEventListItem;
}) {
  const config = item.configuration;
  if (!config) {
    return (
      <div className="mt-2">
        <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
          Needs event details
        </span>
      </div>
    );
  }

  const serviceCount = config.selectedEventServices.length;
  const orderQuantity = effectiveDropOffOrderQuantity(config);

  return (
    <div className="mt-2 space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary-tint px-2.5 py-0.5 text-xs font-semibold text-primary-strong">
          Ready to review
        </span>
        {config.serviceTier ? (
          <span className="inline-flex items-center rounded-full border border-feasta-border-soft bg-feasta-canvas px-2.5 py-0.5 text-xs font-medium text-feasta-text-secondary">
            {cateringPackageServiceTierLabel(config.serviceTier)}
          </span>
        ) : null}
        {config.serviceTier === "drop_off" && orderQuantity > 1 ? (
          <span className="inline-flex items-center rounded-full border border-primary/20 bg-primary-tint/60 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-primary-strong">
            &times;{orderQuantity} packages
          </span>
        ) : null}
      </div>

      <p className="text-xs font-medium text-foreground">
        {formatCustomerEventDate(config.event.eventDate)} &middot;{" "}
        {formatCustomerEventTime(config.event.eventTime)}&ndash;
        {formatCustomerEventTime(config.event.eventEndTime)} &middot;{" "}
        {config.event.guestCount} guests
      </p>

      {config.event.eventLocation ? (
        <p className="text-xs text-feasta-text-secondary">
          {config.event.eventLocation}
        </p>
      ) : null}

      {serviceCount > 0 ? (
        <p className="text-xs font-medium text-primary-strong">
          +{serviceCount} event {serviceCount === 1 ? "service" : "services"} included
        </p>
      ) : null}
    </div>
  );
}
