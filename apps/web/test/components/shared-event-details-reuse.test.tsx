import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

import type {CustomerEventListItem} from "@/lib/customer/event-list/customer-event-list";
import {SpecialRequestForm} from "@/components/customer/packages/special-request-form";
import {MediaPackageBooking} from "@/components/customer/providers/media-package-booking";

const mocks = vi.hoisted(() => ({
  items: [] as CustomerEventListItem[],
  availability: vi.fn(),
}));

vi.mock("@/lib/customer/event-list/use-shared-event-list-items", () => ({
  useSharedEventListItems: () => ({
    items: mocks.items,
    readCurrentItems: () => mocks.items,
  }),
}));

vi.mock("@/lib/customer/bookings/customer-provider-availability-client", () => ({
  getCustomerProviderCalendarAvailability: (...args: unknown[]) =>
    mocks.availability(...args),
}));

vi.mock("@/lib/firebase/client", () => ({
  auth: {
    authStateReady: async () => undefined,
    currentUser: {uid: "customer-1"},
  },
  functions: {},
  initializeBrowserAppCheck: vi.fn(),
}));

vi.mock("@/components/customer/bookings/provider-date-picker", () => ({
  ProviderDatePicker: ({value}: {value: string}) => (
    <button type="button" aria-label={value ? `Event date: ${value}` : "Event date"}>
      {value || "Choose date"}
    </button>
  ),
}));

vi.mock("@/components/customer/bookings/customer-event-address-map", () => ({
  CustomerEventAddressMap: () => null,
}));

function savedItem({
  providerId = "provider-saved",
  providerName = "Casa Verde Catering",
  packageName = "Fiesta Tray",
  serviceTier = "drop_off",
}: {
  providerId?: string;
  providerName?: string;
  packageName?: string;
  serviceTier?: "drop_off" | "buffet_setup" | "full_service";
} = {}): CustomerEventListItem {
  return {
    type: "package",
    packageId: "pkg-saved-1",
    providerId,
    packageName,
    providerName,
    price: 15000,
    imageUrl: null,
    packageHref: "/customer/packages/pkg-saved-1",
    configuration: {
      serviceTier,
      event: {
        eventType: "birthday",
        eventDate: "2030-07-18",
        eventTime: "10:30",
        eventEndTime: "11:00",
        guestCount: 60,
        eventLocation: "Ormoc City, Leyte",
        eventAddress: "123 Real St, Brgy. Linao, Ormoc City",
        specialRequest: "Provider-specific note",
      },
      selectedFoods: [],
      selectedDecorations: [],
      selectedFurniture: [],
      selectedEventServices: [],
      willArrangeOwnAddOns: false,
      customerArrangedAddOnsNote: "",
      estimatedTotal: 15000,
    },
  };
}

describe("Shared Event List reuse in SpecialRequestForm and MediaPackageBooking", () => {
  beforeEach(() => {
    mocks.items = [];
    mocks.availability.mockReset();
    mocks.availability.mockResolvedValue({month: "2030-07", dates: []});
  });

  it("prefills date, drop-off window and delivery address in SpecialRequestForm from a saved drop-off plan", async () => {
    mocks.items = [savedItem({providerId: "provider-1", serviceTier: "drop_off"})];

    render(
      <SpecialRequestForm
        packageId="lechon-pkg"
        providerId="provider-1"
        price={4500}
        maxQuantity={3}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Special Request"}));
    const dialog = within(screen.getByRole("dialog", {name: "Special Request"}));
    const reuseRegion = dialog.getByRole("region", {name: "Reuse event details"});
    fireEvent.click(
      within(reuseRegion).getByRole("button", {
        name: /^Use Casa Verde Catering/,
      }),
    );

    await waitFor(() =>
      expect(dialog.getByLabelText(/Delivery address/i)).toHaveValue(
        "123 Real St, Brgy. Linao, Ormoc City",
      ),
    );
    expect(dialog.getByRole("button", {name: "Event date: 2030-07-18"})).toBeVisible();
    expect(dialog.getByLabelText(/Start Time/i)).toHaveValue("10:30");
    expect(dialog.getByLabelText(/End Time/i)).toHaveValue("11:00");
    expect(dialog.getByLabelText(/Special instructions/i)).toHaveValue("");
  });

  it("leaves drop-off time blank with a clear note when SpecialRequestForm reuses a full-service plan", async () => {
    mocks.items = [savedItem({serviceTier: "full_service"})];

    render(
      <SpecialRequestForm
        packageId="lechon-pkg"
        providerId="provider-2"
        price={4500}
        maxQuantity={3}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Special Request"}));
    const dialog = within(screen.getByRole("dialog", {name: "Special Request"}));
    fireEvent.click(
      dialog.getByRole("button", {name: /^Use Casa Verde Catering/}),
    );

    await waitFor(() =>
      expect(dialog.getByLabelText(/Delivery address/i)).toHaveValue(
        "123 Real St, Brgy. Linao, Ormoc City",
      ),
    );
    expect(dialog.getByRole("button", {name: "Event date: 2030-07-18"})).toBeVisible();
    expect(dialog.getByLabelText(/Start Time/i)).toHaveValue("");
    expect(dialog.getByLabelText(/End Time/i)).toHaveValue("");
    expect(dialog.getByRole("status")).toHaveTextContent(/drop-off time window/i);
  });

  it("omits an unavailable date in SpecialRequestForm and explains why", async () => {
    mocks.items = [savedItem({serviceTier: "drop_off"})];
    mocks.availability.mockResolvedValueOnce({
      month: "2030-07",
      dates: [{date: "2030-07-18", state: "unavailable"}],
    });

    render(
      <SpecialRequestForm
        packageId="lechon-pkg"
        providerId="provider-2"
        price={4500}
        maxQuantity={3}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Special Request"}));
    const dialog = within(screen.getByRole("dialog", {name: "Special Request"}));
    fireEvent.click(
      dialog.getByRole("button", {name: /^Use Casa Verde Catering/}),
    );

    await waitFor(() =>
      expect(dialog.getByLabelText(/Delivery address/i)).toHaveValue(
        "123 Real St, Brgy. Linao, Ormoc City",
      ),
    );
    expect(dialog.getByRole("button", {name: "Event date"})).toBeVisible();
    expect(dialog.getByLabelText(/Start Time/i)).toHaveValue("");
    expect(dialog.getByRole("status")).toHaveTextContent(
      /unavailable for this provider/i,
    );
  });

  it("prefills schedule, guests and venue in MediaPackageBooking from a full-service plan", async () => {
    mocks.items = [savedItem({serviceTier: "full_service"})];

    render(
      <MediaPackageBooking
        providerId="provider-media"
        serviceId="photo-1"
        serviceName="Birthday Photography"
        revision={1}
        occasions={[
          {id: "birthday", label: "Birthday"},
          {id: "wedding", label: "Wedding"},
        ]}
        defaultLocation="Ormoc City"
        guestCapacity="20–100 guests"
        providerName="Lens Studio"
        authenticated
        returnTo="/customer/packages"
        requestClassName=""
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Customize & request"}));
    const dialog = within(
      screen.getByRole("dialog", {name: "Birthday Photography"}),
    );
    fireEvent.click(
      dialog.getByRole("button", {name: /^Use Casa Verde Catering/}),
    );

    await waitFor(() =>
      expect(dialog.getByLabelText(/Complete event address/i)).toHaveValue(
        "123 Real St, Brgy. Linao, Ormoc City",
      ),
    );
    expect(dialog.getByLabelText("Event type")).toHaveValue("birthday");
    expect(dialog.getByRole("button", {name: "Event date: 2030-07-18"})).toBeVisible();
    expect(dialog.getByLabelText("Start time")).toHaveValue("10:30");
    expect(dialog.getByLabelText("End time")).toHaveValue("11:00");
    expect(dialog.getByLabelText(/Number of guests/i)).toHaveValue(60);
    expect(dialog.getByLabelText("Event location")).toHaveValue("Ormoc City, Leyte");
    expect(dialog.getByLabelText(/Special requests/i)).toHaveValue("");
  });

  it("skips time in MediaPackageBooking when reusing a saved drop-off plan", async () => {
    mocks.items = [savedItem({serviceTier: "drop_off"})];

    render(
      <MediaPackageBooking
        providerId="provider-media"
        serviceId="photo-1"
        serviceName="Birthday Photography"
        revision={1}
        occasions={[{id: "birthday", label: "Birthday"}]}
        defaultLocation="Ormoc City"
        guestCapacity="20–100 guests"
        providerName="Lens Studio"
        authenticated
        returnTo="/customer/packages"
        requestClassName=""
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Customize & request"}));
    const dialog = within(
      screen.getByRole("dialog", {name: "Birthday Photography"}),
    );
    fireEvent.click(
      dialog.getByRole("button", {name: /^Use Casa Verde Catering/}),
    );

    await waitFor(() =>
      expect(dialog.getByLabelText(/Complete event address/i)).toHaveValue(
        "123 Real St, Brgy. Linao, Ormoc City",
      ),
    );
    expect(dialog.getByRole("button", {name: "Event date: 2030-07-18"})).toBeVisible();
    expect(dialog.getByLabelText("Start time")).toHaveValue("");
    expect(dialog.getByLabelText("End time")).toHaveValue("");
    expect(dialog.getByRole("status")).toHaveTextContent(
      /event start and end time/i,
    );
  });
});
