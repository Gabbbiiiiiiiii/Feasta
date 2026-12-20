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
  assertServiceCategoryUnused: vi.fn(),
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
    expect(await dialog.findByText(/at least one letter or number/i)).toBeVisible();
    expect(categoryMocks.createAdminServiceCategory).not.toHaveBeenCalled();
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
