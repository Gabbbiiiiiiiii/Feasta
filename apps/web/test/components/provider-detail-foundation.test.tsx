import {readFileSync} from "node:fs";
import {join} from "node:path";

import {fireEvent, render, screen, within} from "@testing-library/react";
import {describe, expect, it, vi} from "vitest";

import PublicProviderDetailError from "@/app/customer/providers/[providerId]/error";
import PublicProviderDetailLoading from "@/app/customer/providers/[providerId]/loading";
import PublicProviderNotFound from "@/app/customer/providers/[providerId]/not-found";
import {ProviderProfile} from "@/components/customer/providers/provider-profile";
import {normalizePublicPackage} from "@/lib/customer/discovery/public-package-normalization";
import {
  isPublicProviderRecord,
  normalizePublicProvider,
} from "@/lib/customer/providers/provider-normalization";
import type {PublicProviderDetail} from "@/lib/customer/providers/provider-detail-types";

vi.mock("@/app/customer/favorites/actions", () => ({
  setProviderFavoriteAction: vi.fn(),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  useRouter: () => ({refresh: vi.fn()}),
}));

const provider = {
  id: "provider-one",
  businessName: "Ana Events and Celebrations with a Very Long Business Name",
  description: "Event styling and coordination for real celebrations.",
  serviceType: "addon",
  primaryCategory: "event_coordinator",
  categories: ["event_coordinator", "decorator_event_stylist"],
  location: "A deliberately long listed business location in Ormoc City, Leyte",
  serviceAreas: ["Ormoc City", "Kananga"],
  eventTypes: ["wedding", "birthday"],
  operatingDays: ["monday", "saturday"],
  bookingLeadTimeDays: 7,
  minimumGuests: 50,
  maximumGuests: 200,
  logoUrl: null,
  coverImageUrl: null,
  approvalLabel: "Approved",
} as const;

const detail: PublicProviderDetail = {
  provider,
  packages: [{
    id: "package-one",
    providerId: "provider-one",
    providerName: provider.businessName,
    name: "Wedding Coordination",
    description: "A published coordination package.",
    eventType: "wedding",
    price: 25000,
    imageUrl: null,
    minimumGuests: 50,
    maximumGuests: 150,
    inclusions: ["Coordination team"],
  }],
};

describe("public provider profile presentation", () => {
  it("renders public service offerings without fabricating descriptions", () => {
    const services = [
      {id: "coordination", name: "Event coordination", description: "On-site event coordination."},
      {id: "styling", name: "Venue styling", description: null},
      {id: "lighting", name: "Event lighting", description: ""},
    ];
    render(<ProviderProfile detail={{...detail, services}} />);

    fireEvent.click(screen.getByRole("tab", {name: /Services/}));
    const section = within(screen.getByRole("region", {name: "Service offerings"}));
    expect(section.getByRole("heading", {level: 2, name: "Service offerings"})).toBeVisible();
    const cards = section.getAllByRole("article");
    expect(cards).toHaveLength(services.length);
    services.forEach((service, index) => {
      const card = cards[index]!;
      expect(within(card).getByRole("heading", {level: 3, name: service.name})).toBeVisible();
      if (service.description) {
        expect(within(card).getByText(service.description)).toBeVisible();
      } else {
        expect(card.textContent).toBe(service.name);
        expect(card.querySelector("p")).toBeNull();
      }
    });
  });

  it("links media cards to their package detail pages", () => {
    render(<ProviderProfile
      detail={{
        ...detail,
        packages: [],
        provider: {...provider, primaryCategory: "photographer", categories: ["photographer"]},
        services: [
          {id: "photo-package", name: "Wedding Photography", description: null, category: "photographer",
            pricingType: "fixed", price: 12000, revision: 0},
          {id: "photo-quote", name: "Custom Photography", description: null, category: "photographer",
            pricingType: "custom_quote", revision: 1},
        ],
      }}
      favoriteState={{authenticated: true, favorited: false, loginReturnTo: "/customer/providers/provider-one"}}
    />);

    const section = within(screen.getByRole("region", {name: "Packages from this provider"}));
    expect(section.getByRole("link", {name: "View Wedding Photography package details"}))
      .toHaveAttribute("href", "/customer/packages/media/provider-one/photo-package");
    expect(section.getByRole("link", {name: "View Custom Photography package details"}))
      .toHaveAttribute("href", "/customer/packages/media/provider-one/photo-quote");
    expect(section.getAllByRole("article")).toHaveLength(2);
    expect(section.getByText("Full payment")).toBeVisible();
    expect(section.getByText("Request a quote")).toBeVisible();
    expect(section.getAllByText("View package")).toHaveLength(2);
    expect(screen.queryByRole("region", {name: "Service offerings"})).not.toBeInTheDocument();
  });

  it.each(["empty", "absent"] as const)("omits the Service offerings section when services is %s", (state) => {
    render(<ProviderProfile detail={state === "empty" ? {...detail, services: []} : detail} />);
    expect(screen.queryByRole("region", {name: "Service offerings"})).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", {name: "Service offerings"})).not.toBeInTheDocument();
  });

  it("renders only real public provider and package information", () => {
    render(<ProviderProfile detail={detail} />);

    expect(screen.getByRole("heading", {
      level: 1,
      name: provider.businessName,
    })).toBeVisible();
    expect(screen.getAllByRole("link", {
      name: "Back to providers",
    })[0]).toHaveAttribute("href", "/customer/providers");
    expect(screen.getByText("Approved provider")).toBeVisible();
    expect(screen.getAllByText(provider.description)[0]).toBeVisible();
    const packageCard = within(screen.getByRole("region", {
      name: "Ready-made starting points for your event.",
    })).getByRole("article");
    expect(within(packageCard).getByRole("heading", {
      level: 3,
      name: "Wedding Coordination",
    })).toBeVisible();
    expect(within(packageCard).getByText("Wedding")).toBeVisible();
    expect(within(packageCard).getByText(detail.packages[0]!.description!))
      .not.toHaveClass("line-clamp-4");
    expect(within(packageCard).getByLabelText(/25,000/u)).toBeVisible();
    expect(within(packageCard).getByRole("link", {
      name: "View Wedding Coordination package details",
    })).toHaveAttribute("href", "/customer/packages/package-one");
    expect(within(packageCard).getByText("50–150 guests")).toBeVisible();
    expect(within(packageCard).queryByText("Coordination team")).not.toBeInTheDocument();
    expect(within(packageCard).getByText("View package")).toBeVisible();
    expect(within(packageCard).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", {
      level: 2,
      name: "Found something that fits your celebration?",
    })).toBeVisible();
    expect(screen.queryByText(/Booking and provider-request actions/iu)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/ownerId|private email|phone|verification remarks/iu))
      .not.toBeInTheDocument();
  });

  it.each([1, 3])("preserves all %i package destinations and the published count", (count) => {
    const packages = Array.from({length: count}, (_, index) => ({
      ...detail.packages[0]!,
      id: `package-${index}`,
      name: `Published package ${index}`,
    }));
    render(<ProviderProfile detail={{provider, packages}} />);
    const section = within(screen.getByRole("region", {
      name: "Ready-made starting points for your event.",
    }));
    expect(section.getAllByRole("article")).toHaveLength(count);
    expect(section.getByText(/^published packages?$/u))
      .toHaveTextContent(new RegExp(`^${count} published packages?$`, "u"));
    expect(section.queryByRole("navigation", {
      name: "Provider packages pagination",
    })).not.toBeInTheDocument();
    for (const packageRecord of packages) {
      expect(section.getByRole("link", {
        name: `View ${packageRecord.name} package details`,
      })).toHaveAttribute("href", `/customer/packages/${packageRecord.id}`);
    }
  });

  it("paginates provider packages without dropping destinations", () => {
    const packages = Array.from({length: 10}, (_, index) => ({
      ...detail.packages[0]!,
      id: `package-${index}`,
      name: `Published package ${index}`,
    }));
    render(<ProviderProfile detail={{provider, packages}} />);
    const section = within(screen.getByRole("region", {
      name: "Ready-made starting points for your event.",
    }));
    expect(section.getByText(/^published packages?$/u))
      .toHaveTextContent(/^10 published packages$/u);
    expect(section.getAllByRole("article")).toHaveLength(8);
    expect(section.getByRole("link", {
      name: "View Published package 0 package details",
    })).toBeVisible();
    expect(section.queryByRole("link", {
      name: "View Published package 8 package details",
    })).not.toBeInTheDocument();

    const pagination = section.getByRole("navigation", {
      name: "Provider packages pagination",
    });
    expect(within(pagination).getByText("Page 1 of 2")).toBeVisible();
    fireEvent.click(within(pagination).getByRole("button", {name: /next/iu}));

    expect(section.getAllByRole("article")).toHaveLength(2);
    expect(section.getByRole("link", {
      name: "View Published package 8 package details",
    })).toHaveAttribute("href", "/customer/packages/package-8");
    expect(section.getByRole("link", {
      name: "View Published package 9 package details",
    })).toHaveAttribute("href", "/customer/packages/package-9");
    expect(within(pagination).getByText("Page 2 of 2")).toBeVisible();
  });

  it("shows an explicit package empty state without fabricating offers", () => {
    render(<ProviderProfile detail={{provider, packages: []}} />);
    expect(screen.getByRole("heading", {
      level: 3,
      name: "No public packages currently listed.",
    })).toBeVisible();
    const reviewsLink = screen.getByRole("link", {name: "Read reviews"});
    expect(reviewsLink).toHaveAttribute("href", "#provider-reviews");
    fireEvent.click(reviewsLink);
    expect(screen.getByText("No customer reviews yet.")).toBeVisible();
    expect(screen.queryByText(/starting at|available today/iu))
      .not.toBeInTheDocument();
  });

  it("preserves a validated marketplace return link without adding fake actions", () => {
    const backHref =
      "/customer/providers?q=coordination&service=addon&cursor=safe_cursor-1";
    render(<ProviderProfile detail={detail} backHref={backHref} />);
    for (const link of screen.getAllByRole("link", {name: "Back to providers"})) {
      expect(link).toHaveAttribute("href", backHref);
    }
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("falls back to the canonical directory for an unsafe return link", () => {
    render(<ProviderProfile
      detail={detail}
      backHref="https://evil.test/customer/providers"
    />);
    for (const link of screen.getAllByRole("link", {name: "Back to providers"})) {
      expect(link).toHaveAttribute("href", "/customer/providers");
    }
  });

  it("wraps long package names and event types with a short description preview", () => {
    const packageName =
      "Destination Wedding Coordination and Celebration Management Package";
    const packageDescription =
      "Detailed planning coverage for ceremonies, receptions, suppliers, guest logistics, and the published event schedule.";
    render(<ProviderProfile detail={{
      provider,
      packages: [{
        ...detail.packages[0]!,
        name: packageName,
        description: packageDescription,
        eventType: "multi_day_destination_wedding_celebration",
      }],
    }} />);

    expect(screen.getByRole("heading", {level: 3, name: packageName}))
      .toHaveClass("break-words");
    expect(screen.getByText(packageDescription))
      .toHaveClass("line-clamp-1");
    expect(screen.getAllByText(
      "Multi Day Destination Wedding Celebration",
    )[0]).toHaveClass("break-words");
  });

  it("handles missing optional profile and package fields without fake data", () => {
    const optionalProvider = {
      ...provider,
      description: null,
      primaryCategory: null,
      categories: [],
      location: null,
      serviceAreas: [],
      eventTypes: [],
      operatingDays: [],
      bookingLeadTimeDays: null,
      minimumGuests: null,
      maximumGuests: null,
      logoUrl: null,
      coverImageUrl: null,
    };
    const optionalDetail: PublicProviderDetail = {
      provider: optionalProvider,
      packages: [{
        ...detail.packages[0]!,
        description: null,
        eventType: null,
        price: null,
      }],
    };
    render(<ProviderProfile detail={optionalDetail} />);

    expect(screen.queryByText(
      "No public package description is available.",
    )).not.toBeInTheDocument();
    expect(screen.getByText("Price unavailable")).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText(/\b0 guests|available now|starting at/iu))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", {name: "About"}));
    expect(screen.getByText(
      "This provider has not added a public description yet.",
    )).toBeVisible();
    expect(screen.getByText(
      "No additional public service categories are listed.",
    )).toBeVisible();
    expect(screen.getByText(
      "This provider has not added public planning information yet.",
    )).toBeVisible();
  });

  it("defaults to the Packages tab, hides unused Menu/Setups tabs, and supports keyboard tab switching", () => {
    render(<ProviderProfile detail={detail} />);

    const tablist = screen.getByRole("tablist", {
      name: "Provider storefront sections",
    });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Packages1",
      "Reviews0",
      "About",
    ]);

    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", {level: 3, name: "Wedding Coordination"})).toBeVisible();
    expect(screen.queryByRole("heading", {name: "Plan with confidence"})).not.toBeInTheDocument();

    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, {key: "ArrowRight"});
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    expect(screen.getByRole("heading", {level: 2, name: "Ratings & Reviews"})).toBeVisible();

    fireEvent.keyDown(tabs[1]!, {key: "End"});
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveFocus();
    expect(screen.getByRole("heading", {level: 2, name: "Plan with confidence"})).toBeVisible();

    fireEvent.keyDown(tabs[2]!, {key: "Home"});
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveFocus();
    expect(screen.getByRole("heading", {level: 3, name: "Wedding Coordination"})).toBeVisible();
  });

  it("honors initialTab and falls back to Services when a provider only lists non-media service offerings", () => {
    const {rerender} = render(<ProviderProfile detail={detail} initialTab="about" />);
    expect(screen.getByRole("tab", {name: "About"})).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", {level: 2, name: "Plan with confidence"})).toBeVisible();

    rerender(
      <ProviderProfile
        detail={{
          provider: {...provider, id: "provider-services-only"},
          packages: [],
          services: [{id: "svc-1", name: "Sound system rental", description: "Full PA setup."}],
        }}
      />,
    );
    expect(screen.getByRole("tab", {name: /Services/})).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", {level: 3, name: "Sound system rental"})).toBeVisible();
  });

  it("uses real cover/logo media and preserves long identity text", () => {
    const mediaDetail: PublicProviderDetail = {
      ...detail,
      provider: {
        ...provider,
        coverImageUrl: "https://res.cloudinary.com/feasta-test/image/upload/v1/feasta/providers/provider-owner/onboarding/cover.png",
        logoUrl: "https://res.cloudinary.com/feasta-test/image/upload/v1/feasta/providers/provider-owner/onboarding/logo.png",
      },
    };
    render(<ProviderProfile detail={mediaDetail} />);

    expect(screen.getByAltText(`${provider.businessName} cover image`))
      .toHaveClass("object-cover");
    expect(screen.getByAltText(`${provider.businessName} logo`))
      .toHaveClass("object-contain");
    expect(screen.getByRole("heading", {
      level: 1,
      name: provider.businessName,
    })).toHaveClass("break-words");
    expect(screen.getAllByText(provider.location)[0]).toHaveClass(
      "min-w-0",
      "break-words",
    );
  });

  it("provides reduced-motion loading and an accessible recoverable error", () => {
    const {rerender} = render(<PublicProviderDetailLoading />);
    expect(screen.getByLabelText("Loading provider profile")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(screen.getByLabelText("Loading provider profile")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.getByLabelText("Loading provider profile").innerHTML)
      .toContain("motion-reduce:animate-none");
    expect(screen.getByRole("heading", {
      level: 1,
      name: "Provider profile",
    })).toBeInTheDocument();

    rerender(<PublicProviderDetailError reset={() => undefined} />);
    expect(screen.getByRole("link", {name: "Back to providers"}))
      .toHaveAttribute("href", "/customer/providers");
    expect(screen.getByRole("heading", {
      level: 1,
      name: "Provider profile unavailable",
    })).toBeInTheDocument();
    expect(screen.getByRole("button", {name: /try again/iu})).toBeVisible();

    rerender(<PublicProviderNotFound />);
    expect(screen.getByRole("heading", {
      level: 1,
      name: "Provider profile not found",
    })).toBeVisible();
    expect(screen.getByRole("link", {name: "Browse public providers"}))
      .toHaveAttribute("href", "/customer/providers");
  });
});

describe("public provider detail security contracts", () => {
  const owner = {
    role: "provider",
    providerId: "provider-one",
    accountStatus: "active",
    isActive: true,
    isBlocked: false,
  };
  const record = {
    ownerId: "provider-owner",
    businessName: "Ana Events",
    providerServiceType: "addon",
    providerCategory: "event_coordinator",
    verificationStatus: "approved",
    publiclyVisible: true,
    isActive: true,
    isSuspended: false,
    isDeleted: false,
  };

  it("uses the canonical visibility policy for direct provider reads", () => {
    expect(isPublicProviderRecord("provider-one", record, owner)).toBe(true);
    for (const hidden of [
      {...record, verificationStatus: "pending"},
      {...record, publiclyVisible: false},
      {...record, isActive: false},
      {...record, isSuspended: true},
      {...record, isDeleted: true},
    ]) {
      expect(normalizePublicProvider("provider-one", hidden, owner)).toBeNull();
    }
    expect(normalizePublicProvider(
      "provider-one",
      record,
      {...owner, isBlocked: true},
    )).toBeNull();
  });

  it("normalizes only packages tied to an approved public provider", () => {
    const providerNames = new Map([["provider-one", "Ana Events"]]);
    const packageRecord = {
      providerId: "provider-one",
      name: "Wedding Coordination",
      description: "Published services",
      eventType: "wedding",
      price: 25000,
      isActive: true,
      isPublished: true,
      providerPubliclyVisible: true,
      status: "published",
      isDeleted: false,
    };
    expect(normalizePublicPackage("package-one", packageRecord, providerNames))
      .toMatchObject({name: "Wedding Coordination", price: 25000});
    expect(normalizePublicPackage(
      "package-one",
      {...packageRecord, status: "draft"},
      providerNames,
    )).toBeNull();
    expect(normalizePublicPackage(
      "package-one",
      packageRecord,
      new Map(),
    )).toBeNull();
  });

  it("keeps direct reads server-only, ID-bounded, owner-validated, and package-bounded", () => {
    const root = process.cwd();
    const service = readFileSync(join(
      root,
      "src/lib/customer/providers/provider-detail-service.ts",
    ), "utf8");
    const page = readFileSync(join(
      root,
      "src/app/customer/providers/[providerId]/page.tsx",
    ), "utf8");

    expect(service).toMatch(/^import "server-only";/u);
    expect(service).toContain("if (!isPublicProviderId(providerId)) return null");
    expect(service).toContain("normalizePublicProvider");
    expect(service).toContain("ownerSnapshot.exists");
    expect(service).toContain("if (!provider) return null");
    expect(service).toContain('.where("providerId", "==", provider.id)');
    expect(service).toContain('.where("status", "==", "published")');
    expect(service).toContain('.where("providerPubliclyVisible", "==", true)');
    expect(service).toContain(".limit(PROVIDER_DETAIL_PACKAGE_LIMIT)");
    expect(service).toContain("PROVIDER_DETAIL_PACKAGE_LIMIT = 12");
    expect(page).toContain("if (!detail) notFound()");
    expect(page).toContain("parseMarketplaceReturnHref");
    expect(page).toContain("backHref={backHref}");
  });

  it("bounds addon offerings and rejects every non-public candidate before returning services", () => {
    const service = readFileSync(join(
      process.cwd(),
      "src/lib/customer/providers/provider-detail-service.ts",
    ), "utf8");
    const offeringsBlock = service.match(
      /if \(provider\.serviceType === "addon" \|\| provider\.serviceType === "both"\) \{([\s\S]*?)\n {2}\}/u,
    );
    expect(offeringsBlock).not.toBeNull();
    const offerings = offeringsBlock?.[1] ?? "";
    expect(offerings).toMatch(
      /adminDb\.collection\(FIRESTORE_COLLECTIONS\.addons\)\s*\.where\("providerId", "==", provider\.id\)\.limit\(20\)\.get\(\)/u,
    );
    expect(offerings).toContain("for (const document of offerings.docs)");
    expect(offerings).toContain("normalizePublicService(document.id, document.data(), result)");
    expect(service).toContain("normalizePublicService(snapshot.id, data, result)");
    const normalization = service.split("function normalizePublicService(")[1] ?? "";
    const rejection = normalization.match(/if \(([\s\S]*?)\) return null;/u);
    expect(rejection?.[1]?.replace(/\s+/gu, " ").split(" || ")).toEqual([
      "data.providerId !== provider.id",
      "data.ownerId !== ownerId",
      'data.status !== "published"',
      "data.isPublished !== true",
      "data.isActive !== true",
      "data.isAvailable !== true",
      "data.isDeleted === true",
      'typeof data.name !== "string"',
      "!data.name.trim()",
    ]);
    expect(normalization).toMatch(/return null;\s*const freelanceDetails[\s\S]*?return \{id,/u);
    expect(service).toContain("return {provider, packages, menuImages, setups, services}");
  });

  it("uses FEASTA breakpoints without viewport-breaking profile dimensions", () => {
    const root = process.cwd();
    const profile = readFileSync(join(
      root,
      "src/components/customer/providers/provider-profile.tsx",
    ), "utf8");
    const storefrontTabs = readFileSync(join(
      root,
      "src/components/customer/providers/provider-storefront-tabs.tsx",
    ), "utf8");
    const loading = readFileSync(join(
      root,
      "src/app/customer/providers/[providerId]/loading.tsx",
    ), "utf8");

    expect(profile).toContain("h-[clamp(9.5rem,20vw,15rem)]");
    expect(profile).toContain("sm:flex-row");
    expect(profile).toContain(
      "sm:grid-cols-[auto_minmax(0,1fr)]",
    );
    expect(profile).not.toMatch(/-mt-10|-mt-12/u);
    expect(profile).toContain("ProviderPackageGrid");
    const packageGrid = readFileSync(join(
      root,
      "src/components/customer/packages/provider-package-grid.tsx",
    ), "utf8");
    expect(packageGrid).toContain('layout="marketplace"');
    expect(packageGrid).toContain("grid-cols-2");
    expect(packageGrid).toContain("lg:grid-cols-4");
    expect(packageGrid).toContain("Provider packages pagination");
    expect(profile).toContain(
      "md:grid-cols-[minmax(0,1fr)_18rem]",
    );
    expect(profile).toContain("lg:grid-cols-[minmax(0,1fr)_20rem]");
    expect(profile).not.toContain("ShieldCheck");
    expect(profile).toContain("min-w-0");
    expect(profile).toContain("break-words");
    expect(profile).not.toMatch(/min-h-screen|w-screen|overflow-x-hidden/u);
    expect(profile).toContain("ProviderReviewsJumpLink");
    expect(storefrontTabs).toContain('href="#provider-reviews"');
    const detailPage = readFileSync(join(
      root,
      "src/app/customer/providers/[providerId]/page.tsx",
    ), "utf8");
    expect(detailPage).toContain("@/lib/customer/providers/provider-storefront-tab");
    expect(detailPage).not.toContain("provider-storefront-tabs");
    expect(profile).not.toMatch(/response time|most popular/iu);
    expect(loading).toContain("motion-reduce:animate-none");
  });
});
