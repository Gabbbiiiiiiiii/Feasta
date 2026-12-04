import {fireEvent, render, screen} from "@testing-library/react";
import {describe, expect, it} from "vitest";

import {PackageInclusionsPanel} from "@/components/customer/packages/package-inclusions-panel";

describe("PackageInclusionsPanel scalable responsive menu", () => {
  it("renders small inclusion groups cleanly without search or category tabs", () => {
    render(
      <PackageInclusionsPanel
        inclusionGroups={[
          {label: "Food inclusions", items: ["Lechon Belly", "Mango Pandan"]},
          {label: "Service inclusions", items: ["Utensils", "Delivery"]},
        ]}
      />,
    );

    expect(screen.getByRole("heading", {name: "Food inclusions"})).toBeVisible();
    expect(screen.getByRole("heading", {name: "Service inclusions"})).toBeVisible();
    expect(screen.getByText("Lechon Belly")).toBeVisible();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("supports progressive disclosure, category filtering, and live dish search for large catering menus", () => {
    const sideDishes = [
      "Lasagna",
      "Carbonara",
      "Baked Macaroni",
      "Vegetarian Spring Rolls",
      "Pancit Canton",
      "Bihon Guisado",
      "Buffalo Wings",
      "Chicken Afritada",
      "Chicken Lolli",
      "Chicken Tinola",
      "Chicken Adobo",
      "Chicken Curry",
    ];
    render(
      <PackageInclusionsPanel
        inclusionGroups={[
          {label: "Side dish: choose 3", items: sideDishes},
          {
            label: "Food inclusions",
            items: ["Pork: 4kg lechon belly", "Dessert: 3 tubs of mango pandan"],
          },
        ]}
      />,
    );

    // Initially shows first 9 items of large group + Show all toggle
    expect(screen.getByText("Lasagna")).toBeVisible();
    expect(screen.queryByText("Chicken Curry")).not.toBeInTheDocument();
    const expandBtn = screen.getByRole("button", {
      name: /Show all 12 items \(\+3 more\)/i,
    });
    expect(expandBtn).toBeVisible();

    // Expanding reveals all 12 items
    fireEvent.click(expandBtn);
    expect(screen.getByText("Chicken Curry")).toBeVisible();
    expect(screen.getByRole("button", {name: /Show less/i})).toBeVisible();

    // Category tabs filter cleanly to a single group
    fireEvent.click(screen.getByRole("tab", {name: /Food inclusions/i}));
    expect(screen.getByText("Pork: 4kg lechon belly")).toBeVisible();
    expect(screen.queryByText("Lasagna")).not.toBeInTheDocument();

    // Instant search filters across all groups regardless of active tab
    const search = screen.getByRole("searchbox", {
      name: /Search dishes and inclusions/i,
    });
    fireEvent.change(search, {target: {value: "curry"}});
    expect(screen.getByText("Showing 1 of 14 items")).toBeVisible();
    expect(screen.getByText("Chicken Curry")).toBeVisible();
    expect(screen.queryByText("Pork: 4kg lechon belly")).not.toBeInTheDocument();

    // Clearing search restores full view
    fireEvent.click(screen.getByRole("button", {name: /Clear inclusion search/i}));
    expect(screen.queryByText("Showing 1 of 14 items")).not.toBeInTheDocument();
  });
});
