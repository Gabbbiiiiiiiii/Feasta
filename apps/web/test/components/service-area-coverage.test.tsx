// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it} from "vitest";

import {EventServiceAreaInput} from "@/components/customer/bookings/event-service-area-input";
import {PackageDetail} from "@/components/customer/packages/package-detail";
import {ProviderProfile} from "@/components/customer/providers/provider-profile";
import {ProviderServiceAreaSelector} from "@/components/provider/provider-service-area-selector";
import type {PublicPackageDetail} from "@/lib/customer/discovery/marketplace-types";
import type {PublicProviderDetail} from "@/lib/customer/providers/provider-detail-types";
import type {PublicProvider} from "@/lib/customer/providers/provider-types";

afterEach(cleanup);

const ormocOnlyProvider: PublicProvider = {
  id: "provider_ormoc_001",
  businessName: "Ormoc Feast Catering",
  description: "Full-service catering based in Ormoc City.",
  serviceType: "catering",
  primaryCategory: "catering_service",
  categories: ["catering_service"],
  location: "Ormoc City, Leyte",
  serviceAreas: ["Ormoc City, Leyte", "Albuera, Leyte"],
  eventTypes: ["wedding", "birthday"],
  operatingDays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
  bookingLeadTimeDays: 3,
  minimumGuests: 30,
  maximumGuests: 300,
  logoUrl: null,
  coverImageUrl: null,
  approvalLabel: "Approved",
  favoriteCount: 5,
};

describe("provider service-area selector", () => {
  it("supports toggling All of Leyte, searching Leyte municipalities, and removing legacy unrecognized areas", () => {
    const changes: string[][] = [];
    const {rerender} = render(
      <ProviderServiceAreaSelector
        serviceAreas={["Ormoc City, Leyte", "Unknown Place"]}
        businessCity="Ormoc City"
        businessProvince="Leyte"
        onChange={(next) => changes.push(next)}
      />,
    );

    expect(screen.getByText(/Unrecognized legacy areas found/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: /Remove unrecognized/i}));
    expect(changes.at(-1)).toEqual(["Ormoc City, Leyte"]);

    rerender(
      <ProviderServiceAreaSelector
        serviceAreas={["Ormoc City, Leyte"]}
        businessCity="Ormoc City"
        businessProvince="Leyte"
        onChange={(next) => changes.push(next)}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Search cities or municipalities in Leyte/i), {
      target: {value: "Kananga"},
    });
    fireEvent.click(screen.getByRole("button", {name: /Kananga/i}));
    expect(changes.at(-1)).toEqual(["Ormoc City, Leyte", "Kananga, Leyte"]);

    fireEvent.click(screen.getByRole("button", {name: /All of Leyte/i}));
    expect(changes.at(-1)).toEqual(["All of Leyte"]);
  });
});

describe("customer marketplace early service-area blockers", () => {
  it("warns a Kananga customer immediately on an Ormoc/Albuera-only provider profile", () => {
    const detail: PublicProviderDetail = {
      provider: ormocOnlyProvider,
      packages: [],
      services: [],
    };
    render(
      <ProviderProfile
        detail={detail}
        plannedVenue={{city: "Kananga", province: "Leyte"}}
        backHref="/customer/providers?eventVenueLabel=Kananga&eventVenueAddress=Kananga%2C%20Leyte&eventVenueCity=Kananga&eventVenueProvince=Leyte&eventVenuePlaceId=place_kananga&eventVenueLat=11.18&eventVenueLng=124.56"
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/Does not serve Kananga, Leyte/i);
    expect(
      screen.getByRole("link", {name: /Browse providers serving Kananga/i}),
    ).toHaveAttribute(
      "href",
      expect.stringContaining("eventVenueCity=Kananga"),
    );
  });

  it("blocks Customize & request on PackageDetail when the planned venue is outside coverage", () => {
    const detail: PublicPackageDetail = {
      provider: ormocOnlyProvider,
      packageRecord: {
        id: "package_ormoc_001",
        providerId: ormocOnlyProvider.id,
        providerName: ormocOnlyProvider.businessName,
        name: "Classic Buffet",
        description: "Buffet catering package.",
        eventType: "wedding",
        price: 45000,
        minimumGuests: 50,
        maximumGuests: 200,
        inclusions: ["Lechon"],
        imageUrl: null,
        imageUrls: [],
        serviceCategoryCode: "catering_service",
      },
      customization: {
        foods: ["Lechon"],
        decorations: [],
        furniture: [],
        services: [],
      },
    };

    render(
      <PackageDetail
        detail={detail}
        planningContext={{
          eventVenue: {
            label: "Kananga",
            address: "Kananga, Leyte",
            city: "Kananga",
            province: "Leyte",
            placeId: "place_kananga",
            latitude: 11.18,
            longitude: 124.56,
          },
        }}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/Does not serve Kananga, Leyte/i);
    expect(screen.queryByRole("link", {name: /Customize & request/i})).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", {name: /Browse providers serving Kananga/i}),
    ).toBeInTheDocument();
  });

  it("shows live out-of-coverage feedback and quick-pick covered areas in EventServiceAreaInput", () => {
    const updates: string[] = [];
    const {rerender} = render(
      <EventServiceAreaInput
        value="Kananga, Leyte"
        providerName="Ormoc Feast Catering"
        providerServiceAreas={["Ormoc City, Leyte", "Albuera, Leyte"]}
        onChange={(next) => updates.push(next)}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      /Ormoc Feast Catering does not serve Kananga, Leyte/i,
    );

    fireEvent.click(screen.getByRole("button", {name: /Ormoc City/i}));
    expect(updates.at(-1)).toBe("Ormoc City, Leyte");

    rerender(
      <EventServiceAreaInput
        value="Ormoc City, Leyte"
        providerName="Ormoc Feast Catering"
        providerServiceAreas={["Ormoc City, Leyte", "Albuera, Leyte"]}
        onChange={(next) => updates.push(next)}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      /Ormoc Feast Catering serves Ormoc City, Leyte/i,
    );
  });
});
