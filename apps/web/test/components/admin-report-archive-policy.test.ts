import {describe, expect, it} from "vitest";

import {
  computeRetentionExpiry,
  defaultArchiveTitle,
  isShorterThanDefaultRetention,
  resolveArchiveRetentionStatus,
  validateCreateArchiveInput,
} from "@/lib/admin/reports/admin-report-archive-policy";
import {DEFAULT_TOTAL_REVENUE_FILTERS} from "@/lib/admin/reports/admin-report-modules-types";
import {validateAdminReportRetentionPolicyUpdate} from "@/lib/admin/settings/admin-report-retention-policy-types";

describe("Admin report archive retention policy", () => {
  it("computes default 3-year retention expiry in Asia/Manila and handles leap days", () => {
    // Dec 11, 2026 16:30 Asia/Manila -> 2026-12-11T08:30:00Z
    const dec2026 = new Date("2026-12-11T08:30:00.000Z");
    const expiry = computeRetentionExpiry(dec2026, {
      mode: "preset_years",
      years: 3,
    });
    expect(expiry.retentionMode).toBe("preset_years");
    expect(expiry.retentionYears).toBe(3);
    expect(expiry.retainUntilDateKey).toBe("2029-12-11");
    expect(expiry.retainUntil.toISOString()).toBe("2029-12-10T16:00:00.000Z");

    // Leap day Feb 29, 2028 + 3 years -> Feb 28, 2031
    const leapDay = new Date("2028-02-29T04:00:00.000Z");
    const leapExpiry = computeRetentionExpiry(leapDay, {
      mode: "preset_years",
      years: 3,
    });
    expect(leapExpiry.retainUntilDateKey).toBe("2031-02-28");
  });

  it("validates custom retention dates strictly after today and within 15 years", () => {
    const now = new Date("2026-12-11T08:00:00.000Z"); // 2026-12-11 16:00 Manila

    const tomorrow = computeRetentionExpiry(now, {
      mode: "custom_date",
      retainUntilDate: "2026-12-12",
    });
    expect(tomorrow.retentionMode).toBe("custom_date");
    expect(tomorrow.retentionYears).toBeNull();
    expect(tomorrow.retainUntilDateKey).toBe("2026-12-12");

    expect(() =>
      computeRetentionExpiry(now, {
        mode: "custom_date",
        retainUntilDate: "2026-12-11",
      }),
    ).toThrow(/after today/i);

    expect(() =>
      computeRetentionExpiry(now, {
        mode: "custom_date",
        retainUntilDate: "2027-02-30",
      }),
    ).toThrow(/calendar/i);

    expect(() =>
      computeRetentionExpiry(now, {
        mode: "custom_date",
        retainUntilDate: "2045-01-01",
      }),
    ).toThrow(/15 years/i);
  });

  it("evaluates protected vs eligible_for_deletion across the exact expiry boundary", () => {
    const retainUntil = new Date("2029-12-10T16:00:00.000Z");

    const oneMsBefore = resolveArchiveRetentionStatus(
      retainUntil,
      new Date(retainUntil.getTime() - 1),
    );
    expect(oneMsBefore.status).toBe("protected");
    expect(oneMsBefore.canDelete).toBe(false);
    expect(oneMsBefore.daysUntilEligible).toBe(1);

    const exactBoundary = resolveArchiveRetentionStatus(retainUntil, retainUntil);
    expect(exactBoundary.status).toBe("eligible_for_deletion");
    expect(exactBoundary.canDelete).toBe(true);
    expect(exactBoundary.daysUntilEligible).toBe(0);

    const afterExpiry = resolveArchiveRetentionStatus(
      retainUntil,
      new Date(retainUntil.getTime() + 86_400_000),
    );
    expect(afterExpiry.status).toBe("eligible_for_deletion");
    expect(afterExpiry.canDelete).toBe(true);
  });

  it("rejects archiving non-revenue modules and invalid metadata", () => {
    const now = new Date("2026-12-11T08:00:00.000Z");

    for (const forbiddenModule of ["bookings", "providers", "users", "archives"]) {
      expect(() =>
        validateCreateArchiveInput(
          {
            module: forbiddenModule,
            filters: {},
            retention: {mode: "preset_years", years: 3},
          },
          now,
        ),
      ).toThrow(/Only revenue reports/i);
    }

    const valid = validateCreateArchiveInput(
      {
        module: "total_revenue",
        filters: DEFAULT_TOTAL_REVENUE_FILTERS,
        title: "Q4 2026 Revenue Closeout",
        notes: "Reviewed with accounting",
        retention: {mode: "preset_years", years: 5},
      },
      now,
    );
    expect(valid.title).toBe("Q4 2026 Revenue Closeout");
    expect(valid.computedRetention.retainUntilDateKey).toBe("2031-12-11");

    expect(
      isShorterThanDefaultRetention(
        new Date("2028-12-10T16:00:00.000Z"),
        now,
        3,
      ),
    ).toBe(true);
    expect(defaultArchiveTitle("service_fees", "Nov 2026")).toBe(
      "FEASTA Service Fees — Nov 2026",
    );
  });

  it("validates Platform Settings report retention policy updates", () => {
    expect(
      validateAdminReportRetentionPolicyUpdate({
        defaultRetentionYears: 5,
        internalReason: "Align default retention period with 5-year audit cycle.",
      }),
    ).toEqual({
      defaultRetentionYears: 5,
      internalReason: "Align default retention period with 5-year audit cycle.",
    });

    expect(() =>
      validateAdminReportRetentionPolicyUpdate({
        defaultRetentionYears: 0,
        internalReason: "Too low retention years test reason.",
      }),
    ).toThrow(/between 1 and 10 years/i);

    expect(() =>
      validateAdminReportRetentionPolicyUpdate({
        defaultRetentionYears: 3,
        internalReason: "short",
      }),
    ).toThrow(/10 to 1000 characters/i);
  });
});
