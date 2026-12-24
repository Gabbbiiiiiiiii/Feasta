import {act, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";

import {CustomerNavigationProgress} from "@/components/customer/layout/customer-navigation-progress";
import {
  clearCustomerNavigationPending,
  markCustomerNavigationPending,
} from "@/lib/customer/navigation/customer-navigation-pending";

const stableSearchParams = new URLSearchParams("eventDate=2026-12-20");

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  usePathname: () => "/customer/providers",
  useSearchParams: () => stableSearchParams,
}));

describe("CustomerNavigationProgress", () => {
  afterEach(() => {
    clearCustomerNavigationPending();
  });

  it("shows the providers directory skeleton while Event Finder navigation is pending", () => {
    render(<CustomerNavigationProgress />);
    expect(screen.queryByRole("status", {name: "Loading providers"}))
      .not.toBeInTheDocument();

    act(() => {
      markCustomerNavigationPending();
    });

    expect(screen.getByRole("status", {name: "Loading providers"})).toBeVisible();
    expect(screen.getByRole("progressbar")).toBeVisible();
  });
});
