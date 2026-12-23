import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

const categoryMocks = vi.hoisted(() => ({
  createAdminServiceCategory: vi.fn(),
  updateAdminServiceCategory: vi.fn(),
  discontinueAdminServiceCategory: vi.fn(),
  reactivateAdminServiceCategory: vi.fn(),
  deleteAdminServiceCategory: vi.fn(),
}));

const docMocks = vi.hoisted(() => ({
  createAdminAgreementTemplate: vi.fn(),
  updateAdminAgreementTemplate: vi.fn(),
  createAdminAgreementVersion: vi.fn(),
  updateAdminAgreementVersion: vi.fn(),
  publishAdminAgreementVersion: vi.fn(),
  deleteAdminAgreementVersion: vi.fn(),
  updateAdminAgreementType: vi.fn(),
  createAdminBusinessDocumentType: vi.fn(),
  updateAdminBusinessDocumentType: vi.fn(),
  discontinueAdminBusinessDocumentType: vi.fn(),
  reactivateAdminBusinessDocumentType: vi.fn(),
  deleteAdminBusinessDocumentType: vi.fn(),
}));

vi.mock("@/lib/admin/file-maintenance/admin-service-category-client", () => categoryMocks);
vi.mock("@/lib/admin/file-maintenance/admin-document-catalog-client", () => docMocks);
vi.mock("@/lib/admin/file-maintenance/service-category-usage-actions", () => ({
  checkServiceCategoryUsage: vi.fn().mockResolvedValue({
    ok: true,
    usage: {primaryProviders: 0, services: 0, packages: 0},
  }),
}));
vi.mock("@/components/feedback/toast", () => ({
  feastaToast: {success: vi.fn(), error: vi.fn()},
}));

import {ServiceCategoryManagementClient} from "@/components/admin/file-maintenance/service-category-management-client";
import {BusinessDocumentManagement} from "@/components/admin/file-maintenance/document-catalog-management-client";
import {PackageFilterForm} from "@/components/customer/packages/package-filter-form";
import {parsePackageDiscoveryFilters} from "@/lib/customer/discovery/package-query";
import type {AdminServiceCategory} from "@/lib/admin/file-maintenance/admin-service-category-types";
import type {AdminBusinessDocumentType} from "@/lib/admin/file-maintenance/admin-document-catalog-types";

describe("Phase 1 Admin validation & master data propagation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects duplicate category names, invalid HTML/symbol input, and preserves entered values", async () => {
    const user = userEvent.setup();
    const initial: AdminServiceCategory[] = [
      {
        code: "photographer",
        name: "Photography",
        serviceType: "addon",
        status: "active",
        sortName: "photography",
      },
    ];

    render(
      <ServiceCategoryManagementClient
        categories={initial}
        setCategories={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", {name: /add service category/i}));
    const dialog = within(screen.getByRole("dialog"));
    const input = dialog.getByRole("textbox", {name: /category name/i});

    // Duplicate case-insensitive + whitespace-padded name
    await user.type(input, "  PHOTOGRAPHY  ");
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(await dialog.findByText(/already exists/i)).toBeVisible();
    expect(input).toHaveValue("  PHOTOGRAPHY  ");
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Invalid HTML characters preserved on error
    await user.clear(input);
    await user.type(input, "<script>bad</script>");
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(await dialog.findByText(/angle brackets/i)).toBeVisible();
    expect(input).toHaveValue("<script>bad</script>");
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Symbol-only rejected
    await user.clear(input);
    await user.type(input, "!!!");
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(await dialog.findByText(/at least two letters/i)).toBeVisible();
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Special symbol spam (dsadada!!!!!*****) rejected live and on submit
    await user.clear(input);
    await user.type(input, "dsadada!!!!!*****");
    expect(await dialog.findByText(/can only contain letters/i)).toBeVisible();
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Keyboard mash (dsadada) rejected
    await user.clear(input);
    await user.type(input, "dsadada");
    expect(await dialog.findByText(/recognizable/i)).toBeVisible();
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Repeated letters (sadddddddddddddddddddd) rejected
    await user.clear(input);
    await user.type(input, "sadddddddddddddddddddd");
    expect(await dialog.findByText(/three or more repeated letters/i)).toBeVisible();
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Numbers-only (1111111111111) rejected
    await user.clear(input);
    await user.type(input, "1111111111111");
    expect(await dialog.findByText(/cannot contain numbers/i)).toBeVisible();
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();

    // Singular/plural duplicate ("Photographies" vs "Photography") rejected
    await user.clear(input);
    await user.type(input, "Photographies");
    expect(await dialog.findByText(/very similar name/i)).toBeVisible();
    await user.click(dialog.getByRole("button", {name: /add category/i}));
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();
  });

  it("rejects doubled-letter/typo service category duplicates (catering servicee, photographyy) and standalone spelling typos while allowing legitimate double letters", async () => {
    const user = userEvent.setup();
    categoryMocks.createAdminServiceCategory.mockResolvedValue({
      success: true,
      category: {
        code: "coffee_bar",
        name: "Coffee Bar",
        serviceType: "addon",
        status: "active",
        sortName: "coffee bar",
      },
    });
    const initial: AdminServiceCategory[] = [
      {
        code: "catering_service",
        name: "Catering Service",
        serviceType: "catering",
        status: "active",
        sortName: "catering service",
      },
      {
        code: "photographer",
        name: "Photography",
        serviceType: "addon",
        status: "active",
        sortName: "photography",
      },
      {
        code: "videographer",
        name: "Videography",
        serviceType: "addon",
        status: "active",
        sortName: "videography",
      },
    ];

    render(
      <ServiceCategoryManagementClient
        categories={initial}
        setCategories={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", {name: /add service category/i}));
    const dialog = within(screen.getByRole("dialog"));
    const input = dialog.getByRole("textbox", {name: /category name/i});

    const invalidCases: Array<[string, RegExp]> = [
      ["catering serviceee", /three or more repeated letters/i],
      ["catering servicee", /Catering Service/i],
      ["catering servicees", /Catering Service/i],
      ["catering servce", /Catering Service/i],
      ["catering serviec", /Catering Service/i],
      ["photographyy", /Photography/i],
      ["photograpy", /Photography/i],
      ["photogrpahy", /Photography/i],
      ["Photographer", /Photography/i],
      ["videographyy", /Videography/i],
      ["bakeryy", /unusual repeated letters/i],
      ["cateringg", /unusual repeated letters/i],
      ["decorr", /unusual repeated letters/i],
      ["makeupp", /unusual repeated letters/i],
      ["eventt", /unusual repeated letters/i],
    ];

    for (const [candidate, expectedPattern] of invalidCases) {
      fireEvent.change(input, {target: {value: candidate}});
      expect(await dialog.findByText(expectedPattern)).toBeVisible();
      await user.click(dialog.getByRole("button", {name: /add category/i}));
      expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();
    }

    // Legitimate double-letter names (Coffee Bar, Emcee, Balloon Decor) remain valid
    for (const validName of ["Emcee", "Balloon Decor", "Coffee Bar"]) {
      fireEvent.change(input, {target: {value: validName}});
      expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    }

    await user.click(dialog.getByRole("button", {name: /add category/i}));
    await waitFor(() =>
      expect(categoryMocks.createAdminServiceCategory).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "coffee_bar",
          name: "Coffee Bar",
        }),
      ),
    );
  });

  it("preserves seeded serviceTypes and one_of rules when editing a business document and blocks duplicate names", async () => {
    const user = userEvent.setup();
    docMocks.updateAdminBusinessDocumentType.mockResolvedValue({success: true});
    const docs: AdminBusinessDocumentType[] = [
      {
        code: "sanitary_permit",
        categoryCode: "business_documents",
        name: "Sanitary Permit",
        description: "Health clearance",
        status: "active",
        sortName: "sanitary permit",
        rules: [
          {
            effect: "one_of",
            oneOfGroup: "food_safety",
            registrationScope: "registered_business",
            serviceTypes: ["catering", "both"],
            serviceCategoryCodes: [],
            excludeServiceCategoryCodes: ["photographer"],
          },
        ],
      },
      {
        code: "valid_id",
        categoryCode: "business_documents",
        name: "Valid Government ID",
        description: "",
        status: "active",
        sortName: "valid government id",
        rules: [],
      },
    ];

    render(
      <BusinessDocumentManagement
        initialDocuments={docs}
        serviceCategories={[
          {code: "photographer", name: "Photography", serviceType: "addon", status: "active", sortName: "photography"},
        ]}
      />,
    );

    // Try creating duplicate name
    await user.click(screen.getByRole("button", {name: /add business document/i}));
    let dialog = within(screen.getByRole("dialog"));
    const nameInput = dialog.getByLabelText(/document name/i);
    await user.type(nameInput, "  valid   government id ");
    await user.click(dialog.getByRole("button", {name: /^save$/i}));
    expect(await dialog.findByText(/already exists/i)).toBeVisible();
    expect(nameInput).toHaveValue("  valid   government id ");
    expect(docMocks.createAdminBusinessDocumentType).not.toHaveBeenCalled();

    await user.click(dialog.getByRole("button", {name: /cancel/i}));

    // Edit Sanitary Permit description without touching rule -> seeded rule metadata must survive!
    const sanitaryRow = screen.getByText("Sanitary Permit").closest("tr")!;
    await user.click(within(sanitaryRow).getByRole("button", {name: /^edit$/i}));
    dialog = within(screen.getByRole("dialog"));
    const desc = dialog.getByLabelText(/description/i);
    fireEvent.change(desc, {target: {value: "Updated health clearance"}});
    await user.click(dialog.getByRole("button", {name: /^save$/i}));

    await waitFor(() => expect(docMocks.updateAdminBusinessDocumentType).toHaveBeenCalledTimes(1));
    expect(docMocks.updateAdminBusinessDocumentType).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "sanitary_permit",
        description: "Updated health clearance",
        rules: [
          expect.objectContaining({
            effect: "one_of",
            oneOfGroup: "food_safety",
            serviceTypes: ["catering", "both"],
            excludeServiceCategoryCodes: ["photographer"],
          }),
        ],
      }),
    );
  });

  it("blocks semantic/near-duplicate business document names like BIR vs BIR documentation, vague/short names, while allowing distinct documents", async () => {
    const user = userEvent.setup();
    docMocks.createAdminBusinessDocumentType.mockResolvedValue({success: true});
    const docs: AdminBusinessDocumentType[] = [
      {
        code: "bir_registration",
        categoryCode: "business_documents",
        name: "BIR documentation",
        description: "",
        status: "active",
        sortName: "bir documentation",
        rules: [
          {
            effect: "required",
            oneOfGroup: "",
            registrationScope: "registered_business",
            serviceTypes: [],
            serviceCategoryCodes: [],
            excludeServiceCategoryCodes: [],
          },
        ],
      },
      {
        code: "business_permit",
        categoryCode: "business_documents",
        name: "Business permit",
        description: "",
        status: "active",
        sortName: "business permit",
        rules: [],
      },
      {
        code: "mayors_permit",
        categoryCode: "business_documents",
        name: "Mayor's permit",
        description: "",
        status: "active",
        sortName: "mayor's permit",
        rules: [],
      },
      {
        code: "dti_registration",
        categoryCode: "business_documents",
        name: "DTI or SEC registration",
        description: "",
        status: "active",
        sortName: "dti or sec registration",
        rules: [],
      },
      {
        code: "valid_id",
        categoryCode: "business_documents",
        name: "Valid government ID",
        description: "",
        status: "active",
        sortName: "valid government id",
        rules: [],
      },
      {
        code: "sanitary_permit",
        categoryCode: "business_documents",
        name: "Sanitary permit",
        description: "",
        status: "discontinued",
        sortName: "sanitary permit",
        rules: [],
      },
    ];

    render(
      <BusinessDocumentManagement
        initialDocuments={docs}
        serviceCategories={[
          {code: "photographer", name: "Photography", serviceType: "addon", status: "active", sortName: "photography"},
        ]}
      />,
    );

    await user.click(screen.getByRole("button", {name: /add business document/i}));
    const dialog = within(screen.getByRole("dialog"));
    const nameInput = dialog.getByLabelText(/document name/i);

    const conflictingInputs: Array<[string, RegExp]> = [
      ["BIR", /BIR documentation/i],
      ["birr", /BIR documentation/i],
      ["bbir", /BIR documentation/i],
      ["biir", /BIR documentation/i],
      ["birr documentationn", /BIR documentation/i],
      ["birr certificatee", /BIR documentation/i],
      ["B.I.R.", /BIR documentation/i],
      ["BIR document", /BIR documentation/i],
      ["BIR docu", /BIR documentation/i],
      ["BIR copy", /BIR documentation/i],
      ["BIR registration", /BIR documentation/i],
      ["BIR certificate", /BIR documentation/i],
      ["BIR documentaton", /BIR documentation/i],
      ["Business", /Business permit/i],
      ["Business permit copy", /Business permit/i],
      ["Business permitt", /Business permit/i],
      ["Bussiness permit", /Business permit/i],
      ["Mayors permit", /Mayor's permit/i],
      ["Mayor permit", /Mayor's permit/i],
      ["DTI", /DTI or SEC registration/i],
      ["dtii", /DTI or SEC registration/i],
      ["secc", /DTI or SEC registration/i],
      ["SEC registration", /DTI or SEC registration/i],
      ["DTI/SEC", /DTI or SEC registration/i],
      ["Valid ID", /Valid government ID/i],
      ["valid idd", /Valid government ID/i],
      ["Gov ID", /Valid government ID/i],
      ["Government-issued ID", /Valid government ID/i],
      ["Sanitary", /discontinued.*Sanitary permit/i],
      ["sanitaryy permitt", /discontinued.*Sanitary permit/i],
    ];

    for (const [candidate, expectedPattern] of conflictingInputs) {
      fireEvent.change(nameInput, {target: {value: candidate}});
      expect(await dialog.findByText(expectedPattern)).toBeVisible();
      await user.click(dialog.getByRole("button", {name: /^save$/i}));
      expect(docMocks.createAdminBusinessDocumentType).not.toHaveBeenCalled();
    }

    // Overly short, stretched standalone acronyms, or bare generic document names rejected
    for (const [badName, expectedPattern] of [
      ["NBI", /between 4 and 80 characters/i],
      ["nbii", /unusual repeated letters/i],
      ["fdaa", /unusual repeated letters/i],
      ["Permit", /more specific document name/i],
      ["Supporting document", /more specific document name/i],
    ] as const) {
      fireEvent.change(nameInput, {target: {value: badName}});
      expect(await dialog.findByText(expectedPattern)).toBeVisible();
      await user.click(dialog.getByRole("button", {name: /^save$/i}));
      expect(docMocks.createAdminBusinessDocumentType).not.toHaveBeenCalled();
    }

    // Distinct specific document (e.g., BIR Form 2303) is allowed!
    fireEvent.change(nameInput, {target: {value: "BIR Form 2303"}});
    expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", {name: /^save$/i}));
    await waitFor(() =>
      expect(docMocks.createAdminBusinessDocumentType).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "bir_form_2303",
          name: "BIR Form 2303",
        }),
      ),
    );
  });

  it("propagates admin-configured dynamic occasions into PackageFilterForm and package query parsing", () => {
    const activeOccasions = [
      {id: "wedding", label: "Wedding"},
      {id: "garden_party", label: "Garden Party"},
    ];

    const parsed = parsePackageDiscoveryFilters(
      {event: "garden_party"},
      activeOccasions.map((o) => o.id),
    );
    expect(parsed.eventType).toBe("garden_party");

    const rejected = parsePackageDiscoveryFilters(
      {event: "inactive_event"},
      activeOccasions.map((o) => o.id),
    );
    expect(rejected.eventType).toBe("all");

    render(
      <PackageFilterForm
        filters={parsed}
        occasionOptions={activeOccasions}
      />,
    );
    expect(screen.getByRole("option", {name: "Garden Party"})).toBeInTheDocument();
    expect(screen.getByText("Garden Party", {selector: "span"})).toBeVisible();
  });
});
