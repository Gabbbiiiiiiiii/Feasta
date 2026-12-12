import {readFileSync} from "node:fs";
import {join} from "node:path";

import {describe, expect, it} from "vitest";

describe("provider walk-in records contract", () => {
  const root = process.cwd();
  const records = readFileSync(
    join(root, "src/app/provider/bookings/walk-in/walk-in-booking-records.tsx"),
    "utf8",
  );
  const indexes = JSON.parse(
    readFileSync(join(root, "../../firebase/firestore.indexes.json"), "utf8"),
  ).indexes as {collectionGroup: string; fields: {fieldPath: string; order?: string}[]}[];

  it("loads the walk-in list with automatic createdAt ordering", () => {
    expect(records).toContain('orderBy("createdAt", "desc")');
    expect(records).not.toContain("FieldPath.documentId()");
    expect(records).toContain("Walk-in summary count failed");
  });

  it("keeps summary counts from blocking the records list", () => {
    expect(records).toContain(
      'countOf(() => records.where("status", "==", "confirmed").where("eventDateKey", ">=", today).count().get())',
    );
    expect(records).toContain(
      'countOf(() => records.where("status", "==", "confirmed").where("eventDateKey", "<", today).count().get())',
    );
    expect(records).not.toContain("countOf(() => records.count().get())");
    expect(records).not.toContain(
      'countOf(() => records.where("status", "==", "completed").count().get())',
    );
  });

  it("exposes actionable walk-in queue cards instead of census totals", () => {
    expect(records).toContain('label="Upcoming"');
    expect(records).toContain('label="Past confirmed"');
    expect(records).not.toContain('label="Total walk-ins"');
    expect(records).not.toContain('label="Completed"');
    expect(records).toContain('state: "confirmed", dates: "upcoming"');
    expect(records).toContain('state: "confirmed", dates: "past"');
  });

  it("builds status filter options from stored walk-in statuses", () => {
    expect(records).toContain("WALK_IN_BOOKING_STATUSES");
    expect(records).toContain('records.where("status", "==", status).limit(1)');
    expect(records).toContain("statusOptions.map");
    expect(records).not.toContain('<option value="confirmed">Confirmed</option>');
    expect(records).toContain("Today and later = event date is today or any future day");
  });

  it("declares the walk-in summary composite index", () => {
    const paths = indexes
      .filter((index) => index.collectionGroup === "walkInBookings")
      .map((index) => index.fields.map((field) => `${field.fieldPath}:${field.order ?? ""}`).join(","));
    expect(paths).toContain("status:ASCENDING,eventDateKey:ASCENDING");
    expect(paths).not.toContain("createdAt:DESCENDING,__name__:DESCENDING");
  });
});
