import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {ProviderPackagesClient} from "@/app/provider/packages/provider-packages-client";
import {ProviderServicesClient} from "@/app/provider/services/provider-services-client";
import type {ProviderPackage} from "@/lib/provider/provider-package-client";
import type {ProviderService} from "@/lib/provider/provider-service-client";

const mocks = vi.hoisted(() => ({
  listPackages: vi.fn(),
  publishPackage: vi.fn(),
  archivePackage: vi.fn(),
  unarchivePackage: vi.fn(),
  deletePackage: vi.fn(),
  loadCustomOccasions: vi.fn(),
  listServices: vi.fn(),
  publishService: vi.fn(),
  archiveService: vi.fn(),
  unarchiveService: vi.fn(),
  deleteService: vi.fn(),
}));

vi.mock("@/app/provider/packages/private-package-occasion-actions", () => ({
  loadAllProviderPackageCustomOccasions: mocks.loadCustomOccasions,
  loadPrivatePackageOccasions: vi.fn().mockResolvedValue({available: [], selected: []}),
}));
vi.mock("@/lib/provider/provider-package-v2-client", () => ({
  packageV2Enabled: false,
  packageV2PublicationEnabled: false,
  createV2PackageDraft: vi.fn(),
  hasPendingV2Draft: () => false,
}));
vi.mock("@/lib/provider/provider-package-client", () => ({
  listProviderPackages: mocks.listPackages,
  publishProviderPackage: mocks.publishPackage,
  archiveProviderPackage: mocks.archivePackage,
  unarchiveProviderPackage: mocks.unarchivePackage,
  deleteArchivedProviderPackage: mocks.deletePackage,
  createProviderPackage: vi.fn(),
  updateProviderPackage: vi.fn(),
}));
vi.mock("@/lib/provider/provider-service-client", () => ({
  listProviderServices: mocks.listServices,
  publishProviderService: mocks.publishService,
  archiveProviderService: mocks.archiveService,
  unarchiveProviderService: mocks.unarchiveService,
  deleteProviderService: mocks.deleteService,
  createProviderService: vi.fn(),
  updateProviderService: vi.fn(),
}));
vi.mock("@/lib/provider/provider-media-client", () => ({
  deleteProviderServiceImage: vi.fn(),
  uploadProviderServiceImage: vi.fn(),
  uploadServicePortfolioPhoto: vi.fn(),
}));

const samplePackage: ProviderPackage = {
  id: "pkg-1",
  providerId: "provider-one",
  name: "Lechon Belly Package",
  description: "Crispy pork belly feast for family celebrations.",
  eventType: "birthday",
  serviceCategoryCode: "catering_service",
  price: 5100,
  serviceOptions: {
    drop_off: {price: 5100, includedServices: ["Delivery"]},
  },
  themeOptions: [],
  paymentPolicy: "deposit_then_balance",
  fullPaymentAllowed: true,
  depositPercentage: 30,
  balanceDueDaysBeforeEvent: null,
  downPaymentPercentage: 30,
  minimumGuests: 20,
  maximumGuests: 25,
  imageUrl: "https://example.com/lechon.jpg",
  imageUrls: ["https://example.com/lechon.jpg"],
  foodInclusions: ["Lechon Belly"],
  decorInclusions: [],
  furnitureInclusions: [],
  serviceInclusions: [],
  status: "published",
  isActive: true,
  isPublished: true,
  providerPubliclyVisible: true,
};

const sampleServices: ProviderService[] = [
  {
    id: "svc-1",
    providerId: "provider-one",
    name: "Portrait Photography",
    description: "Capture your special moments with timeless portraits.",
    category: "photographer",
    pricingType: "fixed",
    price: 8500,
    imageUrl: "https://example.com/portrait.jpg",
    imagePublicId: "portrait",
    status: "published",
    isActive: true,
    isAvailable: true,
    isPublished: true,
    isDeleted: false,
  },
  {
    id: "svc-2",
    providerId: "provider-one",
    name: "Event Highlight Film",
    description: "Same-day edit and full coverage video.",
    category: "videographer",
    pricingType: "per_hour",
    price: 2500,
    imageUrl: "",
    imagePublicId: "",
    status: "draft",
    isActive: false,
    isAvailable: false,
    isPublished: false,
    isDeleted: false,
  },
  {
    id: "svc-3",
    providerId: "provider-one",
    name: "Prenup Photo Session",
    description: "Outdoor engagement shoot with edited digital gallery.",
    category: "photographer",
    pricingType: "fixed",
    price: 6000,
    imageUrl: "",
    imagePublicId: "",
    status: "archived",
    isActive: false,
    isAvailable: false,
    isPublished: false,
    isDeleted: false,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadCustomOccasions.mockResolvedValue({});
  mocks.listPackages.mockResolvedValue([
    samplePackage,
    {
      ...samplePackage,
      id: "pkg-2",
      name: "Filipino Wedding Buffet",
      eventType: "wedding",
      pricingModel: "per_pax",
      price: 750,
      minimumGuests: 50,
      maximumGuests: 150,
      paymentPolicy: "full_payment",
      fullPaymentAllowed: undefined,
      depositPercentage: 100,
      status: "draft",
      isActive: false,
      isPublished: false,
      providerPubliclyVisible: false,
    },
  ]);
  mocks.listServices.mockResolvedValue(sampleServices);
});

describe("provider packages & services customer-matched card UI", () => {
  it("renders provider packages in the 4-column customer-matched card layout without nested interactive controls", async () => {
    const user = userEvent.setup();
    render(
      <ProviderPackagesClient
        providerId="provider-one"
        eventTypesSupported={["birthday", "wedding"]}
        minGuestsPerEvent={10}
        maxGuestsPerEvent={200}
        packageCategoryOptions={[{code: "catering_service", name: "Catering Service"}]}
      />,
    );

    const publishedCard = await screen.findByRole("article", {name: "Lechon Belly Package"});
    expect(publishedCard.parentElement).toHaveClass(
      "auto-rows-fr",
      "sm:grid-cols-2",
      "md:grid-cols-3",
      "lg:grid-cols-4",
    );
    expect(within(publishedCard).getByLabelText("Status: Published")).toBeVisible();
    expect(within(publishedCard).getByText("Starting from")).toBeVisible();
    expect(within(publishedCard).getByText("View package")).toBeVisible();
    expect(within(publishedCard).getByText("Down Payment & Full Payment")).toBeVisible();
    expect(within(publishedCard).getByRole("button", {name: "View Lechon Belly Package"})).toBeVisible();
    expect(within(publishedCard).getByRole("button", {name: "Edit Lechon Belly Package"})).toBeVisible();
    expect(within(publishedCard).getByRole("button", {name: "Archive Lechon Belly Package"})).toBeVisible();
    expect(publishedCard.querySelector("a button, button a, button button")).toBeNull();

    const draftCard = screen.getByRole("article", {name: "Filipino Wedding Buffet"});
    expect(within(draftCard).getByLabelText("Status: Draft")).toBeVisible();
    expect(within(draftCard).getByText("/ person")).toBeVisible();
    expect(within(draftCard).getByText("Edit draft")).toBeVisible();
    expect(within(draftCard).getByRole("button", {name: "Edit Filipino Wedding Buffet"})).toBeVisible();
    expect(within(draftCard).getByRole("button", {name: "Publish Filipino Wedding Buffet"})).toBeVisible();
    expect(within(draftCard).getByRole("button", {name: "Delete Filipino Wedding Buffet"})).toBeVisible();
    expect(draftCard.querySelector("a button, button a, button button")).toBeNull();

    await user.click(within(publishedCard).getByRole("button", {name: "View Lechon Belly Package"}));
    expect(screen.getByRole("dialog", {name: "Lechon Belly Package"})).toBeVisible();
  });

  it("renders provider services in the matching 4-column card layout with filters, status pills, and actions", async () => {
    const user = userEvent.setup();
    render(
      <ProviderServicesClient
        isFreelancer
        providerId="provider-one"
        serviceCategories={["photographer", "videographer"]}
        serviceCategoryOptions={[
          {code: "photographer", name: "Photography", serviceType: "addon", status: "active"},
          {code: "videographer", name: "Videography", serviceType: "addon", status: "active"},
        ]}
      />,
    );

    const publishedCard = await screen.findByRole("article", {name: "Portrait Photography"});
    expect(publishedCard.parentElement).toHaveClass(
      "auto-rows-fr",
      "sm:grid-cols-2",
      "md:grid-cols-3",
      "lg:grid-cols-4",
    );
    expect(within(publishedCard).getByText("Photography")).toBeVisible();
    expect(within(publishedCard).getByLabelText("Status: Published")).toBeVisible();
    expect(within(publishedCard).getByText("View package")).toBeVisible();
    expect(within(publishedCard).getByText("Full payment")).toBeVisible();
    expect(within(publishedCard).getByRole("button", {name: "View Portrait Photography"})).toBeVisible();
    expect(within(publishedCard).getByRole("button", {name: "Archive Portrait Photography"})).toBeVisible();
    expect(publishedCard.querySelector("a button, button a, button button")).toBeNull();

    const draftCard = screen.getByRole("article", {name: "Event Highlight Film"});
    expect(within(draftCard).getByText("Videography")).toBeVisible();
    expect(within(draftCard).getByLabelText("Status: Draft")).toBeVisible();
    expect(within(draftCard).getByText("per hour")).toBeVisible();
    expect(within(draftCard).getByText("Edit draft")).toBeVisible();
    expect(within(draftCard).getByRole("button", {name: "Edit Event Highlight Film"})).toBeVisible();
    expect(within(draftCard).getByRole("button", {name: "Publish Event Highlight Film"})).toBeVisible();
    expect(within(draftCard).getByRole("button", {name: "Delete Event Highlight Film"})).toBeVisible();
    expect(within(draftCard).queryByRole("button", {name: "Unarchive Event Highlight Film"})).not.toBeInTheDocument();

    const archivedCard = screen.getByRole("article", {name: "Prenup Photo Session"});
    expect(within(archivedCard).getByText("Photography")).toBeVisible();
    expect(within(archivedCard).getByLabelText("Status: Archived")).toBeVisible();
    expect(within(archivedCard).getByRole("button", {name: "Unarchive Prenup Photo Session"})).toBeVisible();
    expect(within(archivedCard).getByRole("button", {name: "Delete Prenup Photo Session"})).toBeVisible();
    expect(within(archivedCard).queryByRole("button", {name: "Edit Prenup Photo Session"})).not.toBeInTheDocument();
    expect(within(archivedCard).queryByRole("button", {name: "Publish Prenup Photo Session"})).not.toBeInTheDocument();
    expect(archivedCard.querySelector("a button, button a, button button")).toBeNull();

    await user.click(within(publishedCard).getByRole("button", {name: "View Portrait Photography"}));
    expect(screen.getByRole("dialog", {name: "Portrait Photography"})).toBeVisible();
    await user.keyboard("{Escape}");

    fireEvent.change(screen.getByLabelText("Status"), {target: {value: "draft"}});
    await waitFor(() => {
      expect(screen.queryByRole("article", {name: "Portrait Photography"})).not.toBeInTheDocument();
      expect(screen.queryByRole("article", {name: "Prenup Photo Session"})).not.toBeInTheDocument();
      expect(screen.getByRole("article", {name: "Event Highlight Film"})).toBeVisible();
    });
  });

  it("supports confirmed draft delete, archived unarchive, archived delete, and active-booking guards for photographers & videographers", async () => {
    const user = userEvent.setup();
    mocks.unarchiveService.mockResolvedValue({success: true, serviceId: "svc-3", status: "draft"});
    mocks.deleteService.mockResolvedValue({success: true, serviceId: "svc-2", status: "draft", isDeleted: true});
    mocks.archiveService.mockRejectedValueOnce(
      new Error("This event service has active customer bookings and cannot be archived."),
    );

    render(
      <ProviderServicesClient
        isFreelancer
        providerId="provider-one"
        serviceCategories={["photographer", "videographer"]}
        serviceCategoryOptions={[
          {code: "photographer", name: "Photography", serviceType: "addon", status: "active"},
          {code: "videographer", name: "Videography", serviceType: "addon", status: "active"},
        ]}
      />,
    );

    await screen.findByRole("article", {name: "Portrait Photography"});
    expect(screen.getByRole("region", {name: "Total packages"})).toHaveTextContent("3");
    expect(screen.getByRole("region", {name: "Published"})).toHaveTextContent("1");
    expect(screen.getByRole("region", {name: "Drafts"})).toHaveTextContent("1");
    expect(screen.getByRole("region", {name: "Archived"})).toHaveTextContent("1");

    // Archive blocked by active customer bookings shows actionable alert and closes dialog
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await user.click(screen.getByRole("button", {name: "Archive Portrait Photography"}));
      await user.click(screen.getByRole("button", {name: "Archive package"}));
      await waitFor(() => {
        expect(mocks.archiveService).toHaveBeenCalledWith("svc-1");
        expect(screen.getByRole("alert")).toHaveTextContent(
          "This package has active customer bookings and cannot be archived.",
        );
      });
    } finally {
      consoleErrorSpy.mockRestore();
    }

    // Unarchive archived photography package back to draft
    await user.click(screen.getByRole("button", {name: "Unarchive Prenup Photo Session"}));
    mocks.listServices.mockResolvedValueOnce(
      sampleServices.map((item) => (item.id === "svc-3" ? {...item, status: "draft"} : item)),
    );
    await user.click(screen.getByRole("button", {name: "Unarchive to draft"}));
    await waitFor(() => expect(mocks.unarchiveService).toHaveBeenCalledWith("svc-3"));
    await waitFor(() => {
      expect(screen.getByRole("region", {name: "Drafts"})).toHaveTextContent("2");
      expect(screen.getByRole("region", {name: "Archived"})).toHaveTextContent("0");
    });

    // Delete draft videography package
    await user.click(screen.getByRole("button", {name: "Delete Event Highlight Film"}));
    mocks.listServices.mockResolvedValueOnce(
      sampleServices
        .filter((item) => item.id !== "svc-2")
        .map((item) => (item.id === "svc-3" ? {...item, status: "draft"} : item)),
    );
    await user.click(screen.getByRole("button", {name: "Delete package"}));
    await waitFor(() => expect(mocks.deleteService).toHaveBeenCalledWith("svc-2"));
    await waitFor(() => {
      expect(screen.getByRole("region", {name: "Total packages"})).toHaveTextContent("2");
      expect(screen.getByRole("region", {name: "Drafts"})).toHaveTextContent("1");
      expect(screen.queryByRole("article", {name: "Event Highlight Film"})).not.toBeInTheDocument();
    });
  });

  it("supports deleting archived services and clears open draft editor on delete for business service providers", async () => {
    const user = userEvent.setup();
    mocks.deleteService.mockResolvedValue({success: true, serviceId: "svc-3", status: "archived", isDeleted: true});

    render(
      <ProviderServicesClient
        isFreelancer={false}
        providerId="provider-one"
        serviceCategories={["photographer", "videographer"]}
        serviceCategoryOptions={[
          {code: "photographer", name: "Photography", serviceType: "addon", status: "active"},
          {code: "videographer", name: "Videography", serviceType: "addon", status: "active"},
        ]}
      />,
    );

    const archivedCard = await screen.findByRole("article", {name: "Prenup Photo Session"});
    expect(within(archivedCard).getByRole("button", {name: "Unarchive Prenup Photo Session"})).toBeVisible();
    await user.click(within(archivedCard).getByRole("button", {name: "Delete Prenup Photo Session"}));
    mocks.listServices.mockResolvedValueOnce(sampleServices.filter((item) => item.id !== "svc-3"));
    await user.click(screen.getByRole("button", {name: "Delete service"}));
    await waitFor(() => expect(mocks.deleteService).toHaveBeenCalledWith("svc-3"));
    await waitFor(() => {
      expect(screen.getByRole("region", {name: "Archived"})).toHaveTextContent("0");
      expect(screen.queryByRole("article", {name: "Prenup Photo Session"})).not.toBeInTheDocument();
    });
  });
});
