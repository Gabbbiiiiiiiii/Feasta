import {render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {useState} from "react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const categoryMocks = vi.hoisted(() => ({
  createAdminServiceCategory: vi.fn(),
  updateAdminServiceCategory: vi.fn(),
  discontinueAdminServiceCategory: vi.fn(),
  reactivateAdminServiceCategory: vi.fn(),
  deleteAdminServiceCategory: vi.fn(),
}));

const toastMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

const sessionMocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
}));

const firestoreState = vi.hoisted(() => ({
  providers: [] as Array<Record<string, unknown>>,
  addons: [] as Array<Record<string, unknown>>,
  packages: [] as Array<Record<string, unknown>>,
  shouldFail: false,
}));

const navMocks = vi.hoisted(() => ({
  unstable_rethrow: vi.fn(),
}));

vi.mock("next/navigation", () => navMocks);
vi.mock("@/lib/auth/session", () => sessionMocks);
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: unknown) => ({
        limit: (limitCount: number) => ({
          get: async () => {
            if (firestoreState.shouldFail) {
              throw new Error("Simulated Firestore error");
            }
            const rows =
              name === "providers"
                ? firestoreState.providers
                : name === "addons"
                  ? firestoreState.addons
                  : name === "packages"
                    ? firestoreState.packages
                    : [];
            const matched = rows
              .filter((row) => row[field] === value)
              .slice(0, limitCount);
            return {
              size: matched.length,
              docs: matched.map((row) => ({data: () => row})),
            };
          },
        }),
      }),
    }),
  },
}));
vi.mock(
  "@/lib/admin/file-maintenance/admin-service-category-client",
  () => categoryMocks,
);
vi.mock("@/components/feedback/toast", () => ({
  feastaToast: toastMocks,
}));

import {ServiceCategoryManagementClient} from "@/components/admin/file-maintenance/service-category-management-client";
import {checkServiceCategoryUsage} from "@/lib/admin/file-maintenance/service-category-usage-actions";
import type {AdminServiceCategory} from "@/lib/admin/file-maintenance/admin-service-category-types";

function StatefulServiceCategoryTable({
  initial,
}: {
  initial: AdminServiceCategory[];
}) {
  const [categories, setCategories] = useState(initial);
  return (
    <ServiceCategoryManagementClient
      categories={categories}
      setCategories={setCategories}
      embedded
    />
  );
}

describe("Service category soft-deactivation & delete usage checks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firestoreState.providers = [];
    firestoreState.addons = [];
    firestoreState.packages = [];
    firestoreState.shouldFail = false;
    sessionMocks.requireAdmin.mockResolvedValue({uid: "admin-1", role: "admin"});
    categoryMocks.discontinueAdminServiceCategory.mockResolvedValue({
      success: true,
    });
    categoryMocks.deleteAdminServiceCategory.mockResolvedValue({
      success: true,
    });
  });

  it("returns structured error without throwing when deleting a category still assigned to providers or services", async () => {
    firestoreState.providers = [
      {providerCategory: "videographer", isDeleted: false},
      {providerCategory: "videographer", isDeleted: true},
    ];
    firestoreState.addons = [
      {category: "videographer", isDeleted: false},
      {category: "videographer", isDeleted: false},
    ];
    firestoreState.packages = [
      {serviceCategoryCode: "videographer", status: "archived", isDeleted: false},
    ];

    const result = await checkServiceCategoryUsage("videographer", "delete");

    expect(result).toEqual({
      ok: false,
      error:
        "This service category cannot be deleted because it is still assigned to 1 provider and 2 services.",
      usage: {
        primaryProviders: 1,
        services: 2,
        packages: 0,
      },
    });
  });

  it("returns structured error without throwing for invalid code or Firestore failure", async () => {
    const invalid = await checkServiceCategoryUsage("BAD CODE!", "delete");
    expect(invalid).toEqual({
      ok: false,
      error: "Invalid service category.",
    });

    firestoreState.shouldFail = true;
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await checkServiceCategoryUsage("videographer", "delete");
    consoleSpy.mockRestore();

    expect(failed).toEqual({
      ok: false,
      error:
        "Could not verify service category usage right now. Please try again.",
    });
  });

  it("returns ok: true when only deleted providers/services and archived packages remain", async () => {
    firestoreState.providers = [
      {providerCategory: "videographer", isDeleted: true},
    ];
    firestoreState.addons = [{category: "videographer", isDeleted: true}];
    firestoreState.packages = [
      {serviceCategoryCode: "videographer", status: "archived", isDeleted: false},
      {serviceCategoryCode: "videographer", status: "published", isDeleted: true},
    ];

    const result = await checkServiceCategoryUsage("videographer", "delete");

    expect(result).toEqual({
      ok: true,
      usage: {
        primaryProviders: 0,
        services: 0,
        packages: 0,
      },
    });
  });

  it("allows soft-deactivating an in-use category while displaying the historical preservation notice", async () => {
    const user = userEvent.setup();
    firestoreState.providers = [
      {providerCategory: "videographer", isDeleted: false},
    ];

    render(
      <StatefulServiceCategoryTable
        initial={[
          {
            code: "videographer",
            name: "Videography",
            serviceType: "addon",
            status: "active",
            sortName: "videography",
            usage: {primaryProviders: 1, services: 2, packages: 0},
          },
        ]}
      />,
    );

    expect(screen.getAllByText("1 provider, 2 services").length).toBeGreaterThan(0);

    const deactivateButtons = screen.getAllByRole("button", {
      name: /^deactivate$/i,
    });
    await user.click(deactivateButtons[0]);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/currently referenced by 1 provider, 2 services/i),
    ).toBeVisible();
    expect(
      within(dialog).getByText(/preserving existing records and historical transactions/i),
    ).toBeVisible();

    await user.click(within(dialog).getByRole("button", {name: /^deactivate$/i}));

    await waitFor(() =>
      expect(categoryMocks.discontinueAdminServiceCategory).toHaveBeenCalledWith(
        "videographer",
      ),
    );
    expect(toastMocks.success).toHaveBeenCalledWith(
      "Service category deactivated.",
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.getAllByText("Inactive").length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 provider, 2 services").length).toBeGreaterThan(0);
  });

  it("blocks deleting an inactive category that is still in use and shows inline alert + toast", async () => {
    const user = userEvent.setup();
    firestoreState.providers = [
      {providerCategory: "videographer", isDeleted: false},
    ];

    render(
      <StatefulServiceCategoryTable
        initial={[
          {
            code: "videographer",
            name: "Videography",
            serviceType: "addon",
            status: "discontinued",
            sortName: "videography",
            usage: {primaryProviders: 1, services: 0, packages: 0},
          },
        ]}
      />,
    );

    const deleteButtons = screen.getAllByRole("button", {
      name: /^delete$/i,
    });
    await user.click(deleteButtons[0]);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(/currently assigned to 1 provider/i),
    ).toBeVisible();

    await user.click(within(dialog).getByRole("button", {name: /^delete$/i}));

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(
      /cannot be deleted because it is still assigned to 1 provider/i,
    );
    expect(toastMocks.error).toHaveBeenCalledWith(
      "This service category cannot be deleted because it is still assigned to 1 provider.",
    );
    expect(categoryMocks.deleteAdminServiceCategory).not.toHaveBeenCalled();
  });

  it("deletes an unused inactive category cleanly and removes it from the list", async () => {
    const user = userEvent.setup();

    render(
      <StatefulServiceCategoryTable
        initial={[
          {
            code: "photo_booth",
            name: "Photo Booth",
            serviceType: "addon",
            status: "discontinued",
            sortName: "photo booth",
            usage: {primaryProviders: 0, services: 0, packages: 0},
          },
        ]}
      />,
    );

    expect(screen.getAllByText("Unused").length).toBeGreaterThan(0);

    const deleteButtons = screen.getAllByRole("button", {
      name: /^delete$/i,
    });
    await user.click(deleteButtons[0]);

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", {name: /^delete$/i}));

    await waitFor(() =>
      expect(categoryMocks.deleteAdminServiceCategory).toHaveBeenCalledWith(
        "photo_booth",
      ),
    );
    expect(toastMocks.success).toHaveBeenCalledWith(
      "Service category deleted.",
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Photo Booth")).not.toBeInTheDocument();
  });
});
