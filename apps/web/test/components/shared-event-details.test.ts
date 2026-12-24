import {describe, expect, it} from "vitest";
import {
  compatibleSharedEvent,
  planSharedEventPrefill,
  sharedEventCandidates,
  sharedEventDetails,
} from "@/lib/customer/event-list/shared-event-details";
import type {CustomerPackageEventListItem} from "@/lib/customer/event-list/customer-event-list";

const event = {eventType: "wedding", eventDate: "2030-06-20", eventTime: "10:00", eventEndTime: "12:00", guestCount: 100,
  eventLocation: "Ormoc City", eventAddress: "Event hall", specialRequest: "Provider-specific request"};
const item = {providerId: "provider-a", providerName: "A", packageId: "package-a", packageName: "Wedding Feast", configuration: {serviceTier: "full_service", event}} as CustomerPackageEventListItem;

describe("shared event compatibility", () => {
  it("copies only the seven shared fields", () => {
    expect(Object.keys(sharedEventDetails(event))).toHaveLength(7);
    expect(sharedEventDetails(event)).not.toHaveProperty("specialRequest");
  });
  it("excludes the destination and unconfigured entries, deduplicates matching plans", () => {
    expect(sharedEventCandidates([item], "provider-a")).toEqual([]);
    expect(sharedEventCandidates([item], "provider-a", {includeSameProvider: true})).toHaveLength(1);
    expect(sharedEventCandidates([{...item, configuration: null}], "provider-b")).toEqual([]);
    expect(sharedEventCandidates([item, {...item, packageId: "another"}], "provider-b")).toHaveLength(1);
  });
  it("retains every conflicting detail set for explicit selection", () => {
    expect(sharedEventCandidates([item, {...item, configuration: {...item.configuration!, event: {...event, eventAddress: "Other hall"}}}], "provider-b")).toHaveLength(2);
  });
  it("omits unsupported event types, guest counts and stale schedules without clamping", () => {
    const values = compatibleSharedEvent(event, {eventTypes: ["birthday"], maximum: 50, earliestDate: "2031-01-01"});
    expect(values).toEqual({eventLocation: "Ormoc City", eventAddress: "Event hall"});
  });
  it("keeps valid supported values editable as form data", () => {
    expect(compatibleSharedEvent(event, {eventTypes: ["wedding"], minimum: 50, maximum: 150, earliestDate: "2030-01-01"}))
      .toEqual({...sharedEventDetails(event), guestCount: "100"});
  });

  it("matches drop-off service tier and copies delivery time for drop-off to drop-off reuse", () => {
    const plan = planSharedEventPrefill(
      {event: sharedEventDetails(event), serviceTier: "drop_off"},
      {
        eventTypes: ["wedding"],
        minimum: 50,
        maximum: 150,
        earliestDate: "2030-01-01",
        selectedServiceTier: null,
        availableTiers: ["drop_off", "full_service"],
      },
    );
    expect(plan.matchedServiceTier).toBe("drop_off");
    expect(plan.values).toEqual({
      eventType: "wedding",
      eventDate: "2030-06-20",
      eventTime: "10:00",
      eventEndTime: "12:00",
      guestCount: "100",
      eventLocation: "Ormoc City",
      eventAddress: "Event hall",
    });
    expect(plan.skippedReasons).toEqual([]);
  });

  it("omits time and explains why when reusing full-service details for a drop-off form", () => {
    const plan = planSharedEventPrefill(
      {event: sharedEventDetails(event), serviceTier: "full_service"},
      {
        earliestDate: "2030-01-01",
        targetScheduleMode: "drop_off_time",
      },
    );
    expect(plan.values.eventDate).toBe("2030-06-20");
    expect(plan.values.eventTime).toBeUndefined();
    expect(plan.values.eventEndTime).toBeUndefined();
    expect(plan.values.eventAddress).toBe("Event hall");
    expect(plan.skippedReasons.join(" ")).toMatch(/drop-off time window/i);
  });

  it("omits time and explains why when reusing drop-off details for an on-site or media form", () => {
    const plan = planSharedEventPrefill(
      {event: sharedEventDetails(event), serviceTier: "drop_off"},
      {
        eventTypes: ["wedding"],
        minimum: 20,
        maximum: 200,
        earliestDate: "2030-01-01",
        targetScheduleMode: "event_range",
      },
    );
    expect(plan.values.eventDate).toBe("2030-06-20");
    expect(plan.values.eventTime).toBeUndefined();
    expect(plan.values.eventEndTime).toBeUndefined();
    expect(plan.values.guestCount).toBe("100");
    expect(plan.skippedReasons.join(" ")).toMatch(/event start and end time/i);
  });

  it("reports explicit skipped reasons when provider date is unavailable or guests are out of range", () => {
    const plan = planSharedEventPrefill(
      {event: sharedEventDetails(event), serviceTier: "full_service"},
      {
        eventTypes: ["birthday"],
        minimum: 10,
        maximum: 50,
        earliestDate: "2030-01-01",
        dateUnavailable: true,
        targetScheduleMode: "event_range",
      },
    );
    expect(plan.values).toEqual({
      eventLocation: "Ormoc City",
      eventAddress: "Event hall",
    });
    expect(plan.skippedReasons).toHaveLength(3);
    expect(plan.summary).toMatch(/unavailable for this provider/i);
    expect(plan.summary).toMatch(/outside this package's 10–50 guest range/i);
  });
});
