import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";
import type {AdminOccasionCatalog} from "@/lib/admin/file-maintenance/admin-occasion-client";

const api = vi.hoisted(() => ({listAdminOccasions: vi.fn(), saveAdminOccasion: vi.fn(), deleteAdminOccasion: vi.fn(), addAdminOccasionApplicableServices: vi.fn(),
  previewAdminOccasionImpact: vi.fn(), listOccasionSuggestions: vi.fn(), reviewOccasionSuggestion: vi.fn(),
  checkAdminOccasionActivationReadiness: vi.fn(), checkAdminOccasionDeactivationReadiness: vi.fn(),
  inspectAdminOccasionAtomicReadiness: vi.fn(), changeAdminOccasionState: vi.fn()}));
vi.mock("@/lib/admin/file-maintenance/admin-occasion-client", () => api);
vi.mock("@/components/admin/file-maintenance/service-category-management-client", () => ({
  ServiceCategoryManagementClient: () => <p>Service categories content</p>,
}));
vi.mock("@/components/admin/file-maintenance/document-catalog-management-client", () => ({
  AgreementTemplateManagement: () => <p>Agreements content</p>,
  BusinessDocumentManagement: () => <p>Business documents content</p>,
}));
import {generateOccasionId, OccasionManagementClient} from "@/components/admin/file-maintenance/occasion-management-client";
import {FileMaintenanceClient} from "@/components/admin/file-maintenance/file-maintenance-client";

const categories = [{code: "catering_service", name: "Catering Service", status: "active" as const,
  serviceType: "catering" as const, sortName: "catering service"}];
const catalog: AdminOccasionCatalog = {revision: 7, lifecycleAvailable: false, items: [
  {id: "wedding", label: "Wedding", normalizedName: "wedding", aliases: [], active: true,
    moderationState: "approved", applicableServiceCategoryCodes: ["catering_service"], revision: 3, sortOrder: 1},
  {id: "birthday", label: "Birthday", normalizedName: "birthday", aliases: ["Birthday Party"], active: false,
    moderationState: "approved", applicableServiceCategoryCodes: ["catering_service"], revision: 2, sortOrder: 2},
]};
const dirty = vi.fn();
function mount(availableCategories: Parameters<typeof OccasionManagementClient>[0]["categories"] = categories) {return render(<OccasionManagementClient categories={availableCategories} onDirtyChange={dirty} />);}
async function ready() {
  await screen.findByRole("button", {name: "More actions for Wedding"});
}

async function openLifecycle(label: "Wedding" | "Birthday") {
  await userEvent.click(screen.getByRole("button", {
    name: `More actions for ${label}`,
  }));
  await userEvent.click(screen.getByRole("button", {
    name: `${label === "Wedding" ? "Deactivate" : "Activate"} ${label}`,
  }));
}
async function fillCreate() {
  await userEvent.click(screen.getByRole("button", {name: "Add Occasion"}));
  const dialog = screen.getByRole("dialog", {name: "Add Occasion"});
  fireEvent.change(within(dialog).getByLabelText("Event Type Name", {exact: true}), {target: {value: "Garden Party"}});
  await userEvent.click(within(dialog).getByLabelText("Catering Service"));
  fireEvent.change(within(dialog).getByLabelText("Reason for adding"), {target: {value: "Approved administration request"}});
  return dialog;
}
beforeEach(() => {
  vi.clearAllMocks(); api.listAdminOccasions.mockResolvedValue(catalog);
  api.inspectAdminOccasionAtomicReadiness.mockRejectedValue(
    Object.assign(
      new Error("Atomic readiness endpoint unavailable"),
      {code: "functions/not-found"},
    ));
  api.saveAdminOccasion.mockResolvedValue({catalogRevision: 8, occasionRevision: 1});
  api.deleteAdminOccasion.mockResolvedValue({occasionId: "birthday", deleted: true, catalogRevision: 8, operationId: "del_op_1"});
  api.addAdminOccasionApplicableServices.mockResolvedValue({occasionId: "birthday", occasionRevision: 3, catalogRevision: 8, added: ["photography"], removed: []});
  api.listOccasionSuggestions.mockResolvedValue({items: [], nextCursor: null});
});
describe("Admin occasion maintenance", () => {
  it("executes eligible routine deactivation after confirmation", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockResolvedValue({
      occasionId: "wedding",
      action: "deactivate",
      status: "ELIGIBLE_FOR_TRANSACTION",
      lifecycleAvailable: true,
      occasionRevision: 3,
      catalogRevision: 7,
      blockers: [],
      checks: [
        {
          code: "APPROVED_OCCASION",
          status: "SATISFIED",
          message: "Event type approved.",
        },
        {
          code: "NO_LIVE_BOOKING_DEPENDENCIES",
          status: "SATISFIED",
          message: "No active booking dependencies were found.",
        },
      ],
      packageCount: 1,
      galleryCount: 0,
      affectedPackages: 0,
      affectedGallerySetups: 0,
    });

    api.changeAdminOccasionState.mockResolvedValue({
      operationId: "routine_deactivation_op",
      occasionId: "wedding",
      action: "deactivate",
      active: false,
      occasionRevision: 4,
      catalogRevision: 8,
      withdrawnPackageIds: [],
      withdrawnGallerySetupIds: [],
      state: "completed",
      idempotentReplay: false,
    });

    mount();
    await ready();

    await openLifecycle("Wedding");

    const dialog = screen.getByRole("dialog", {
      name: "Deactivate Event Type: Wedding",
    });

    expect(await within(dialog).findByLabelText("Lifecycle reason"))
      .toBeInTheDocument();

    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();

    fireEvent.change(
      within(dialog).getByLabelText("Lifecycle reason"),
      {
        target: {
          value: "Administrative deactivation after review",
        },
      }
    );

    await userEvent.click(
      within(dialog).getByRole("button", {name: "Deactivate occasion"})
    );

    await waitFor(() => {
      expect(api.changeAdminOccasionState).toHaveBeenCalledTimes(1);
    });

    expect(api.changeAdminOccasionState).toHaveBeenCalledWith(
      "deactivate",
      expect.objectContaining({
        occasionId: "wedding",
        expectedOccasionRevision: 3,
        expectedCatalogRevision: 7,
        reason: "Administrative deactivation after review",
        idempotencyKey: expect.any(String),
      })
    );

    expect(api.inspectAdminOccasionAtomicReadiness)
      .toHaveBeenCalledWith({
        occasionId: "wedding",
        action: "deactivate",
        expectedOccasionRevision: 3,
        expectedCatalogRevision: 7,
      });
  });
  it("checks deactivation with server authority and preserves its blockers", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockResolvedValue({occasionId: "wedding", status: "BLOCKED",
      lifecycleAvailable: false, occasionRevision: 3, catalogRevision: 7, blockers: ["BOOKING_DEPENDENCIES_REQUIRE_REVIEW"],
      checks: [{code: "BOOKING_DEPENDENCIES_REQUIRE_REVIEW", status: "BLOCKED", message: "Booking dependencies require review before deactivation."}]});
    mount(); await ready();
    await openLifecycle("Wedding");
    const dialog = screen.getByRole("dialog", {name: "Deactivate Event Type: Wedding"});
    expect(await within(dialog).findByText("Booking dependencies require review before deactivation.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", {name: "Deactivate occasion"})).toBeDisabled();
    expect(api.inspectAdminOccasionAtomicReadiness).toHaveBeenCalledWith({occasionId: "wedding", action: "deactivate",
      expectedOccasionRevision: 3, expectedCatalogRevision: 7});
    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();
  });
  it("shows server-verified checks and blockers without enabling activation", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockResolvedValue({occasionId: "birthday", status: "BLOCKED",
      lifecycleAvailable: false, occasionRevision: 2, catalogRevision: 7, blockers: ["WITHDRAWAL"],
      checks: [{code: "IDENTITY", status: "SATISFIED", message: "Approved occasion identity verified."},
        {code: "WITHDRAWAL", status: "BLOCKED", message: "Customer withdrawal protection still required."}]});
    mount(); await ready();
    await openLifecycle("Birthday");
    const dialog = screen.getByRole("dialog", {name: "Activate Event Type: Birthday"});
    expect(await within(dialog).findByText("Activation is not available yet")).toBeInTheDocument();
    expect(within(dialog).getByText("Customer withdrawal protection still required.")).toBeInTheDocument();
    expect(within(dialog).queryByText("Approved occasion identity verified.")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Verified for this check/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", {name: "Activate occasion"})).toBeDisabled();
    expect(api.inspectAdminOccasionAtomicReadiness).toHaveBeenCalledWith({
      action: "activate", occasionId: "birthday",
      expectedOccasionRevision: 2, expectedCatalogRevision: 7});
    expect(api.checkAdminOccasionActivationReadiness).not.toHaveBeenCalled();
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
  });
  it("keeps activation disabled when the readiness API is unavailable", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockRejectedValue(new Error("The occasion service is currently unavailable."));
    mount(); await ready();
    await openLifecycle("Birthday");
    const dialog = screen.getByRole("dialog", {name: "Activate Event Type: Birthday"});
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Readiness could not be verified");
    expect(within(dialog).getByRole("button", {name: "Activate occasion"})).toBeDisabled();
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
  });
  it("legacy readiness cannot authorize atomic activation", async () => {
    api.checkAdminOccasionActivationReadiness.mockResolvedValue({
      occasionId: "birthday",
      status: "ELIGIBLE_FOR_TRANSACTION",
      lifecycleAvailable: true,
      occasionRevision: 2,
      catalogRevision: 7,
      blockers: [],
      checks: [{code: "APPROVED_OCCASION",
        status: "SATISFIED", message: "Approved."}],
    });

    mount();
    await ready();
    await openLifecycle("Birthday");

    const dialog = screen.getByRole("dialog", {
      name: "Activate Event Type: Birthday",
    });

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Activation is not available yet"
    );
    expect(within(dialog).queryByText("Approved.")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Verified for this check/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", {
      name: "Activate occasion"
    })).toBeDisabled();

    expect(within(dialog).queryByLabelText(
      "Lifecycle reason"
    )).not.toBeInTheDocument();

    expect(api.checkAdminOccasionActivationReadiness).toHaveBeenCalledWith({
      occasionId: "birthday",
      expectedOccasionRevision: 2,
      expectedCatalogRevision: 7,
    });
    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();
    expect(api.inspectAdminOccasionAtomicReadiness).toHaveBeenCalledWith({
      action: "activate",
      occasionId: "birthday",
      expectedOccasionRevision: 2,
      expectedCatalogRevision: 7,
    });
  });
  it("executes eligible atomic activation only after atomic readiness", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockResolvedValue({
      occasionId: "birthday", action: "activate",
      status: "ELIGIBLE_FOR_TRANSACTION", lifecycleAvailable: true,
      occasionRevision: 2, catalogRevision: 7, blockers: [],
      checks: [{code: "APPROVED_OCCASION",
        status: "SATISFIED", message: "Approved."}],
      packageCount: 2, galleryCount: 1,
      affectedPackages: 1, affectedGallerySetups: 1,
    });
    api.changeAdminOccasionState.mockResolvedValue({
      operationId: "op", state: "completed",
      occasionId: "birthday", action: "activate", active: true,
      occasionRevision: 3, catalogRevision: 8,
      withdrawnPackageIds: ["affected"],
      withdrawnGallerySetupIds: ["setup"], idempotentReplay: false,
    });

    mount();
    await ready();

    await openLifecycle("Birthday");

    const dialog = screen.getByRole("dialog", {
      name: "Activate Event Type: Birthday"
    });
    expect(await within(dialog).findByLabelText("Lifecycle reason")).toBeInTheDocument();
    expect(within(dialog).queryByText("Approved.")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Verified for this check/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Ready for activation")).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText("Lifecycle reason"), {
      target: {value: "Approved by administrator after inventory review"}
    });

    await userEvent.click(within(dialog).getByRole("button", {
      name: "Activate occasion"
    }));

    await waitFor(() => expect(api.changeAdminOccasionState)
      .toHaveBeenCalledWith("activate", expect.objectContaining({
        occasionId: "birthday",
        expectedOccasionRevision: 2,
        expectedCatalogRevision: 7,
        idempotencyKey: expect.any(String),
      })));

    expect(api.checkAdminOccasionActivationReadiness).not.toHaveBeenCalled();
  });
  it.each([
    ["Corporate Event", "corporate_event"], ["Caf\u00e9 Party!", "cafe_party"],
    ["  Garden -- Party  ", "garden_party"], ["\u751f\u65e5", "event"], ["!!!", "event"], ["1 Party", "event_1_party"],
    ["X!", "event_x"], ["A".repeat(80), "a".repeat(64)],
  ])("normalizes %s deterministically", (name, id) => {
    expect(generateOccasionId(name)).toBe(id);
  });
  it.each(["Close dialog", "Cancel", "Escape", "outside"])("closes an untouched editor using %s", async (action) => {
    mount(); await ready(); await userEvent.click(screen.getByRole("button", {name: "Add Occasion"}));
    const dialog = screen.getByRole("dialog", {name: "Add Occasion"});
    if (action === "Escape") await userEvent.keyboard("{Escape}");
    else if (action === "outside") {await userEvent.click(dialog.previousElementSibling!);}
    else await userEvent.click(within(dialog).getByRole("button", {name: action}));
    await waitFor(() => expect(screen.queryByRole("dialog", {name: "Add Occasion"})).not.toBeInTheDocument());
  });
  it.each(["Close dialog", "Cancel", "Escape", "outside"])("protects the draft using %s and restores editing focus", async (action) => {
    mount(); await ready(); const dialog = await fillCreate();
    if (action === "Escape") await userEvent.keyboard("{Escape}");
    else if (action === "outside") await userEvent.click(dialog.previousElementSibling!);
    else await userEvent.click(within(dialog).getByRole("button", {name: action}));
    expect(screen.getByRole("dialog", {name: "Discard unsaved changes?"})).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", {name: "Keep Editing"}));
    expect(screen.getByLabelText("Event Type Name")).toHaveValue("Garden Party");
    await waitFor(() => expect(screen.getByLabelText("Event Type Name")).toHaveFocus());
    await userEvent.click(within(dialog).getByRole("button", {name: "Close dialog"}));
    await userEvent.click(screen.getByRole("button", {name: "Discard Changes"}));
    await userEvent.click(screen.getByRole("button", {name: "Add Occasion"}));
    expect(screen.getByLabelText("Event Type Name")).toHaveValue("");
    expect(screen.getByLabelText("Reason for adding")).toHaveValue("");
    expect(screen.getByLabelText("Catering Service")).not.toBeChecked();
  });
  it("blocks duplicate names and aliases, but resolves a distinct name's ID collision", async () => {
    api.listAdminOccasions.mockResolvedValueOnce({
      ...catalog,
      items: [
        ...catalog.items,
        {
          id: "garden_party",
          label: "Outdoor Reception",
          normalizedName: "outdoor reception",
          aliases: [],
          active: false,
          moderationState: "approved",
          applicableServiceCategoryCodes: ["catering_service"],
          revision: 1,
          sortOrder: 3,
        },
      ],
    });
    mount(); await ready(); const dialog = await fillCreate();
    const name = within(dialog).getByLabelText("Event Type Name");
    for (const duplicate of [" Wedding ", "Birthday  PARTY"]) {
      fireEvent.change(name, {target: {value: duplicate}});
      expect(screen.getByRole("alert")).toHaveTextContent("already exists");
    }
    fireEvent.submit(dialog.querySelector("form")!);
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
    expect(within(dialog).queryByLabelText("Canonical ID override")).not.toBeInTheDocument();
    fireEvent.change(name, {target: {value: "Garden Party"}});
    await userEvent.click(screen.getByRole("button", {name: "Review Occasion"}));
    expect(screen.queryByText(/garden_party_2/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    await waitFor(() => expect(api.saveAdminOccasion).toHaveBeenCalledWith(expect.objectContaining({
      occasion: expect.objectContaining({id: "garden_party_2", label: "Garden Party"}),
    }), true));
  });
  it("requires an active service before review", async () => {
    mount(); await ready(); const dialog = await fillCreate();
    await userEvent.click(screen.getByLabelText("Catering Service"));
    fireEvent.submit(dialog.querySelector("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent("active service category");
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
  });
  it("blocks dismissal throughout an in-flight save", async () => {
    let finish!: () => void;
    api.saveAdminOccasion.mockImplementation(() => new Promise<void>((resolve) => {finish = resolve;}));
    mount(); await ready(); await fillCreate();
    await userEvent.click(screen.getByRole("button", {name: "Review Occasion"}));
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog", {name: "Save occasion metadata?"})).toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Cancel"})).toBeDisabled();
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("uses only active categories and never preselects them", async () => {
    render(<OccasionManagementClient categories={[...categories, {...categories[0], code: "retired_service", name: "Retired Service", status: "discontinued"}]} onDirtyChange={dirty} />);
    await ready(); await userEvent.click(screen.getByRole("button", {name: "Add Occasion"}));
    expect(screen.getByLabelText("Catering Service")).not.toBeChecked();
    expect(screen.queryByLabelText("Retired Service")).not.toBeInTheDocument();
    expect(screen.queryByText("Advanced options")).not.toBeInTheDocument();
  });
  it("sends auto-assigned create metadata without changing the mutation shape", async () => {
    mount(); await ready(); await fillCreate();
    await userEvent.click(screen.getByRole("button", {name: "Review Occasion"}));
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    await waitFor(() => expect(api.saveAdminOccasion).toHaveBeenCalledWith(expect.objectContaining({
      occasion: {id: "garden_party", label: "Garden Party", aliases: [], sortOrder: 3,
        applicableServiceCategoryCodes: ["catering_service"]}, expectedCatalogRevision: 7,
    }), true));
  });
  it("loads active and inactive records, filters by ID and status, and sorts names", async () => {
    mount(); expect(
      screen.getByRole("status", {name: "Loading occasions"})
    ).toHaveAttribute("aria-busy", "true"); await ready();
    expect(screen.getByText("Inactive", {selector: "span"})).toBeInTheDocument();
    expect(screen.getAllByRole("article")[0]).toHaveTextContent("Birthday");
    fireEvent.change(screen.getByLabelText("Search occasions"), {target: {value: "wedding"}});
    expect(screen.queryByRole("button", {name: "Edit Birthday"})).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Occasion status"), {target: {value: "inactive"}});
    expect(screen.getByText("No occasions match this view.")).toBeInTheDocument();
  });
  it("shows errors with retry and recovers without a write", async () => {
    api.listAdminOccasions.mockRejectedValueOnce(new Error("Catalog unavailable")); mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Catalog unavailable");
    expect(screen.getByRole("button", {name: "Add Occasion"})).toBeDisabled();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", {name: "Retry catalog"})); await ready();
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
  });
  it("hides provider suggestions, pending requests, and refresh catalog controls", async () => {
    mount();
    await ready();
    expect(screen.queryByRole("button", {name: "Refresh catalog"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name: "Review provider suggestions"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name: "Review pending occasion requests"})).not.toBeInTheDocument();
    expect(screen.queryByText("Pending Requests")).not.toBeInTheDocument();
    expect(api.listOccasionSuggestions).not.toHaveBeenCalled();
  });
  it("shows the empty catalog and permits inactive creation", async () => {
    api.listAdminOccasions.mockResolvedValue({...catalog, items: []}); mount();
    expect(await screen.findByText("No occasions match this view.")).toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Add Occasion"})).toBeEnabled();
  });
  it("confirms creation and sends exact metadata, revisions and an idempotency key", async () => {
    mount(); await ready(); const dialog = await fillCreate();
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", {name: /Review Occasion|Review changes/}));
    expect(screen.getByRole("dialog", {name: "Save occasion metadata?"})).toHaveTextContent(
      "Save “Garden Party” as a new occasion? It will stay inactive until you activate it.",
    );
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    await waitFor(() => expect(api.saveAdminOccasion).toHaveBeenCalledTimes(1));
    expect(api.saveAdminOccasion.mock.calls[0]).toEqual([{
      occasion: {id: "garden_party", label: "Garden Party", aliases: [], sortOrder: 3,
        applicableServiceCategoryCodes: ["catering_service"]}, expectedCatalogRevision: 7,
      reason: "Approved administration request", idempotencyKey: expect.any(String),
    }, true]);
  });
  it("retains the idempotency key when an ambiguous failure is retried", async () => {
    api.saveAdminOccasion.mockRejectedValueOnce(new Error("Request interrupted"));
    mount(); await ready(); await fillCreate();
    await userEvent.click(screen.getByRole("button", {name: /Review Occasion|Review changes/}));
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Request interrupted");
    await userEvent.click(screen.getByRole("button", {name: /Review Occasion|Review changes/}));
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    await waitFor(() => expect(api.saveAdminOccasion).toHaveBeenCalledTimes(2));
    expect(api.saveAdminOccasion.mock.calls[0][0]).toEqual(api.saveAdminOccasion.mock.calls[1][0]);
  });
  it("locks permanent ID and applicability when editing and preserves expected revision", async () => {
    mount(); await ready(); await userEvent.click(within(screen.getByText("Birthday", {selector: "h3"}).closest("article")!).getByRole("button", {name: "Edit"}));
    const dialog = screen.getByRole("dialog", {name: "Edit Occasion"});
    expect(within(dialog).queryByLabelText("Canonical ID")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Advanced options")).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Aliases (comma separated)")).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Sort order")).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText("Catering Service")).toBeEnabled();
    fireEvent.change(within(dialog).getByLabelText("Event Type Name", {exact: true}), {target: {value: "Birthday Celebration"}});
    fireEvent.change(within(dialog).getByLabelText("Reason for change"), {target: {value: "Update occasion label"}});
    await userEvent.click(within(dialog).getByRole("button", {name: /Review Occasion|Review changes/}));
    await userEvent.click(screen.getByRole("button", {name: "Save occasion"}));
    await waitFor(() => expect(api.saveAdminOccasion).toHaveBeenCalledWith(expect.objectContaining({expectedOccasionRevision: 2, occasion: expect.objectContaining({id: "birthday", aliases: ["Birthday Party"], sortOrder: 2})}), false));
  });
  it("protects dirty dialogs from accidental dismissal", async () => {
    mount(); await ready(); const dialog = await fillCreate();
    await userEvent.click(within(dialog).getByRole("button", {name: "Cancel"}));
    expect(screen.getByRole("dialog", {name: "Discard unsaved changes?"})).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", {name: "Discard Changes"}));
    await waitFor(() => expect(screen.queryByRole("dialog", {name: "Add Occasion"})).not.toBeInTheDocument());
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
  });
  it("keeps blocked deactivation unavailable without allowing metadata writes", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockResolvedValue({
      occasionId: "wedding",
      action: "deactivate",
      status: "BLOCKED",
      lifecycleAvailable: false,
      occasionRevision: 3,
      catalogRevision: 7,
      blockers: ["PACKAGE_INVENTORY_TOO_LARGE"],
      checks: [{
        code: "PACKAGE_INVENTORY_TOO_LARGE",
        status: "BLOCKED",
        message: "Package inventory exceeds the verified limit.",
      }],
    });

    mount();
    await ready();
    await openLifecycle("Wedding");

    const dialog = screen.getByRole("dialog", {
      name: "Deactivate Event Type: Wedding",
    });

    expect(await within(dialog).findByText(
      "Package inventory exceeds the verified limit."
    )).toBeInTheDocument();

    expect(within(dialog).getByRole("button", {
      name: "Deactivate occasion",
    })).toBeDisabled();

    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
    expect(api.previewAdminOccasionImpact).not.toHaveBeenCalled();
  });
  it("blocks service removal from an active occasion without writing metadata", async () => {
    mount();
    await ready();

    const weddingRow = screen.getByText("Wedding", {
      selector: "h3",
    }).closest("article");

    expect(weddingRow).not.toBeNull();

    await userEvent.click(within(weddingRow!).getByRole("button", {
      name: "Edit",
    }));

    const dialog = screen.getByRole("dialog", {
      name: "Edit Occasion",
    });

    const checkbox = within(dialog).getByLabelText("Catering Service");
    expect(checkbox).toBeEnabled();
    await userEvent.click(checkbox);

    fireEvent.change(within(dialog).getByLabelText("Reason for change"), {
      target: {value: "Review requested service restriction"},
    });

    await userEvent.click(within(dialog).getByRole("button", {
      name: "Review changes",
    }));

    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Only adding services to inactive occasions is supported"
    );

    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();
    expect(api.previewAdminOccasionImpact).not.toHaveBeenCalled();
  });
  it("retains all existing tabs and guards switching away from unsaved occasion changes", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<FileMaintenanceClient initialCategories={categories} initialAgreements={[]} initialBusinessDocuments={[]} />);
    expect(screen.getByRole("heading", {name: "File Maintenance"})).toBeInTheDocument();
    expect(screen.getByRole("tablist", {name: "File Maintenance sections"})).toBeInTheDocument();
    expect(screen.getByText("Service categories content")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", {name: "Agreements"})); expect(screen.getByText("Agreements content")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", {name: "Business documents"})); expect(screen.getByText("Business documents content")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", {name: "Event Types / Occasions"})); await ready(); await fillCreate();
    fireEvent.click(document.getElementById("file-maintenance-tab-service-categories")!);
    expect(confirm).toHaveBeenCalledWith("Discard unsaved occasion changes?");
    expect(screen.getByRole("dialog", {name: "Add Occasion"})).toBeInTheDocument();
    // Close via explicit discard, then confirm all tabs still exist.
    await userEvent.click(screen.getByRole("button", {name: "Cancel"}));
    await userEvent.click(screen.getByRole("button", {name: "Discard Changes"}));
    await userEvent.click(screen.getByRole("tab", {name: "Service categories"}));
    expect(screen.getByText("Service categories content")).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(6);
  });
  it("saves inactive occasion service additions through the secured callable", async () => {
    mount([
      ...categories,
      {
        code: "photography",
        name: "Photography",
        status: "active" as const,
        serviceType: "addon" as const,
        sortName: "photography",
      },
    ]);
    await ready();

    const row = screen.getByText("Birthday", {
      selector: "h3",
    }).closest("article");

    expect(row).not.toBeNull();

    await userEvent.click(
      within(row!).getByRole("button", {name: "Edit"})
    );

    const dialog = screen.getByRole("dialog", {
      name: "Edit Occasion",
    });

    expect(within(dialog).queryByLabelText("Canonical ID")).not.toBeInTheDocument();

    const photography = within(dialog).getByLabelText("Photography");
    expect(photography).toBeEnabled();

    await userEvent.click(photography);

    expect(within(dialog).getByText(/Added:/)).toHaveTextContent(
      "Photography"
    );

    fireEvent.change(
      within(dialog).getByLabelText("Reason for change"),
      {
        target: {
          value: "Approved additional photography service",
        },
      }
    );

    await userEvent.click(
      within(dialog).getByRole("button", {name: "Review changes"})
    );

    const confirmation = screen.getByRole("dialog", {
      name: "Add applicable services?",
    });

    expect(confirmation).toHaveTextContent("Photography");

    await userEvent.click(
      within(confirmation).getByRole("button", {
        name: "Save occasion",
      })
    );

    await waitFor(() => {
      expect(api.addAdminOccasionApplicableServices)
        .toHaveBeenCalledTimes(1);
    });

    expect(api.addAdminOccasionApplicableServices)
      .toHaveBeenCalledWith({
        occasionId: "birthday",
        applicableServiceCategoryCodes: [
          "catering_service",
          "photography",
        ],
        expectedOccasionRevision: 2,
        expectedCatalogRevision: 7,
        reason: "Approved additional photography service",
        idempotencyKey: expect.any(String),
      });

    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();
  });
  it("shows clear activation fallback without verified checklist", async () => {
    api.inspectAdminOccasionAtomicReadiness.mockResolvedValue({
      occasionId: "birthday",
      action: "activate",
      status: "BLOCKED",
      lifecycleAvailable: false,
      occasionRevision: 2,
      catalogRevision: 7,
      packageCount: 10,
      galleryCount: 2,
      affectedPackages: 0,
      affectedGallerySetups: 0,
      blockers: [],
      checks: [
        {
          code: "APPROVED",
          status: "SATISFIED",
          message: "Approved occasion identity verified."
        }
      ]
    });

    mount();
    await ready();
    await openLifecycle("Birthday");

    const dialog = screen.getByRole("dialog", {
      name: "Activate Event Type: Birthday"
    });

    expect(await within(dialog).findByText(
      "Activation is not available yet"
    )).toBeInTheDocument();

    expect(within(dialog).getByText(
      /The server has not confirmed activation readiness/
    )).toBeInTheDocument();

    expect(within(dialog).queryByText(
      "Packages scanned"
    )).not.toBeInTheDocument();

    expect(within(dialog).queryByText(
      /Verified for this check/
    )).not.toBeInTheDocument();

    expect(within(dialog).queryByText(
      "Approved occasion identity verified."
    )).not.toBeInTheDocument();

    expect(within(dialog).getByRole("button", {
      name: "Activate occasion"
    })).toBeDisabled();

    expect(api.changeAdminOccasionState).not.toHaveBeenCalled();
  });
  it("renders occasion skeleton cards while the catalog loads", async () => {
    api.listAdminOccasions.mockImplementationOnce(
      () => new Promise(() => {})
    );

    mount();

    const loadingState = await screen.findByRole("status", {
      name: "Loading occasions"
    });

    expect(loadingState).toHaveAttribute("aria-busy", "true");
    expect(
      within(loadingState).getAllByTestId("occasion-skeleton")
    ).toHaveLength(6);

    expect(screen.queryByText("Loading occasions..."))
      .not.toBeInTheDocument();
  });

  it("shows live red validation on Reason for adding without duplicating the name error", async () => {
    const user = userEvent.setup();
    mount();
    await ready();
    await user.click(screen.getByRole("button", {name: "Add Occasion"}));
    const dialog = screen.getByRole("dialog", {name: "Add Occasion"});

    const nameField = within(dialog).getByLabelText("Event Type Name", {exact: true});
    const reasonField = within(dialog).getByLabelText("Reason for adding");

    fireEvent.change(nameField, {target: {value: "dsadasdasdasdad"}});
    fireEvent.change(reasonField, {target: {value: "sdadadddddddddddddddddddddddddd"}});
    await user.click(within(dialog).getByRole("button", {name: "Review Occasion"}));

    const nameAlerts = within(dialog).getAllByText(/clear, recognizable event type name/i);
    expect(nameAlerts).toHaveLength(1);
    expect(nameAlerts[0]).toHaveClass("text-destructive");

    const reasonAlert = within(dialog).getByText(/four or more repeated letters/i);
    expect(reasonAlert).toBeVisible();
    expect(reasonAlert).toHaveClass("text-destructive");
    expect(reasonField).toHaveAttribute("aria-invalid", "true");
    expect(api.saveAdminOccasion).not.toHaveBeenCalled();
  });

  it("supports Select all and Unselect all for active Applicable Services", async () => {
    const user = userEvent.setup();
    mount([
      {code: "catering_service", name: "Catering Service", status: "active", serviceType: "catering", sortName: "catering service"},
      {code: "photographer", name: "Photography", status: "active", serviceType: "addon", sortName: "photography"},
      {code: "videographer", name: "Videography", status: "active", serviceType: "addon", sortName: "videography"},
      {code: "old_service", name: "Legacy Service", status: "discontinued", serviceType: "addon", sortName: "legacy service"},
    ]);
    await ready();
    await user.click(screen.getByRole("button", {name: "Add Occasion"}));
    const dialog = screen.getByRole("dialog", {name: "Add Occasion"});

    const selectAllButton = within(dialog).getByRole("button", {name: "Select all"});
    await user.click(selectAllButton);

    expect(within(dialog).getByLabelText("Catering Service")).toBeChecked();
    expect(within(dialog).getByLabelText("Photography")).toBeChecked();
    expect(within(dialog).getByLabelText("Videography")).toBeChecked();
    expect(within(dialog).queryByLabelText(/Legacy Service/)).not.toBeInTheDocument();

    const unselectAllButton = within(dialog).getByRole("button", {name: "Unselect all"});
    await user.click(unselectAllButton);

    expect(within(dialog).getByLabelText("Catering Service")).not.toBeChecked();
    expect(within(dialog).getByLabelText("Photography")).not.toBeChecked();
    expect(within(dialog).getByLabelText("Videography")).not.toBeChecked();
  });

  it("allows deleting an inactive occasion only, validates the deletion reason, and reloads catalog", async () => {
    const user = userEvent.setup();
    mount();
    await ready();

    // Active occasion menu must NOT show Delete
    await user.click(screen.getByRole("button", {name: "More actions for Wedding"}));
    expect(screen.queryByRole("button", {name: "Delete Wedding"})).not.toBeInTheDocument();

    // Inactive occasion menu shows Delete
    await user.click(screen.getByRole("button", {name: "More actions for Birthday"}));
    await user.click(screen.getByRole("button", {name: "Delete Birthday"}));

    const dialog = screen.getByRole("dialog", {name: "Delete Event Type: Birthday"});
    const confirmBtn = within(dialog).getByRole("button", {name: "Delete occasion"});
    expect(confirmBtn).toBeDisabled();

    const reasonInput = within(dialog).getByLabelText("Reason for deletion");
    fireEvent.change(reasonInput, {target: {value: "sdadadddddddddddddddd"}});
    expect(within(dialog).getByText(/four or more repeated letters/i)).toHaveClass("text-destructive");
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(reasonInput, {target: {value: "Unused duplicate occasion removed during cleanup"}});
    expect(confirmBtn).toBeEnabled();
    await user.click(confirmBtn);

    await waitFor(() =>
      expect(api.deleteAdminOccasion).toHaveBeenCalledWith(
        expect.objectContaining({
          occasionId: "birthday",
          expectedOccasionRevision: 2,
          expectedCatalogRevision: 7,
          reason: "Unused duplicate occasion removed during cleanup",
          idempotencyKey: expect.any(String),
        }),
      ),
    );
    await waitFor(() => expect(api.listAdminOccasions).toHaveBeenCalledTimes(2));
  });
});
