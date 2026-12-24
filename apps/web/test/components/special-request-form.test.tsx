import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import type {EventMapCoordinates} from "@/components/customer/bookings/customer-event-address-map";
import {SpecialRequestForm} from "@/components/customer/packages/special-request-form";

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
  availability: vi.fn(),
  initializeBrowserAppCheck: vi.fn(),
  lastMapCoordinates: null as EventMapCoordinates | null,
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => (input: unknown) => mocks.call(name, input),
}));

vi.mock("@/lib/firebase/client", () => ({
  auth: {
    authStateReady: async () => undefined,
    currentUser: {uid: "customer-1"},
  },
  functions: {},
  initializeBrowserAppCheck: mocks.initializeBrowserAppCheck,
}));

vi.mock("@/lib/customer/bookings/customer-provider-availability-client", () => ({
  getCustomerProviderCalendarAvailability: (...args: unknown[]) => mocks.availability(...args),
}));

vi.mock("@/components/customer/bookings/provider-date-picker", () => ({
  ProviderDatePicker: ({
    value,
    onChange,
    invalid,
  }: {
    value: string;
    onChange: (value: string) => void;
    invalid?: boolean;
  }) => (
    <div>
      <button
        type="button"
        aria-label={value ? `Event date: ${value}` : "Event date"}
        data-invalid={invalid ? "true" : undefined}
        onClick={() => onChange("2030-05-15")}
      >
        {value || "Choose date"}
      </button>
      <button
        type="button"
        onClick={() => onChange("2020-01-01")}
      >
        Pick past date
      </button>
    </div>
  ),
}));

vi.mock("@/components/customer/bookings/customer-event-address-map", () => ({
  CustomerEventAddressMap: ({
    coordinates,
    onConfirm,
    onCancel,
  }: {
    coordinates: EventMapCoordinates | null;
    onConfirm: (location: {
      address: string;
      city: string;
      province: string;
      latitude: number;
      longitude: number;
    }) => void;
    onCancel: () => void;
  }) => {
    mocks.lastMapCoordinates = coordinates;
    return (
      <div data-testid="special-request-map">
        <span data-testid="map-coordinates">
          {coordinates ? `${coordinates.latitude},${coordinates.longitude}` : "none"}
        </span>
        <button
          type="button"
          onClick={() =>
            onConfirm({
              address: "Barangay Linao, Ormoc City, Leyte",
              city: "Ormoc City",
              province: "Leyte",
              latitude: 11.0123,
              longitude: 124.6075,
            })
          }
        >
          Confirm map location
        </button>
        <button type="button" onClick={onCancel}>
          Cancel map
        </button>
      </div>
    );
  },
}));

function openDialog(maxQuantity = 5) {
  render(
    <SpecialRequestForm
      packageId="lechon-belly"
      providerId="provider-1"
      price={1850}
      maxQuantity={maxQuantity}
    />,
  );
  fireEvent.click(screen.getByRole("button", {name: "Special Request"}));
  return within(screen.getByRole("dialog", {name: "Special Request"}));
}

describe("SpecialRequestForm", () => {
  beforeEach(() => {
    mocks.call.mockReset();
    mocks.availability.mockReset();
    mocks.availability.mockResolvedValue({month: "2030-05", dates: []});
    mocks.initializeBrowserAppCheck.mockReset();
    mocks.lastMapCoordinates = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("removes the redundant delivery instructions field and keeps special instructions", () => {
    const dialog = openDialog();

    expect(dialog.queryByLabelText(/Delivery instructions/i)).not.toBeInTheDocument();
    expect(dialog.getByLabelText(/Special instructions \(optional\)/i)).toBeVisible();
    expect(dialog.getByLabelText(/Delivery address/i)).toBeVisible();
  });

  it("populates delivery address from the map and preserves pin coordinates on reopen", () => {
    const dialog = openDialog();

    const mapButton = dialog.getByRole("button", {name: "Choose on map"});
    expect(mapButton).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(mapButton);
    expect(dialog.getByRole("button", {name: "Close map"})).toHaveAttribute("aria-expanded", "true");
    expect(dialog.getByTestId("map-coordinates")).toHaveTextContent("none");

    fireEvent.click(dialog.getByRole("button", {name: "Confirm map location"}));
    expect(dialog.getByLabelText(/Delivery address/i)).toHaveValue("Barangay Linao, Ormoc City, Leyte");
    expect(dialog.getByRole("button", {name: "Choose on map"})).toHaveAttribute("aria-expanded", "false");
    expect(dialog.queryByTestId("special-request-map")).not.toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", {name: "Choose on map"}));
    expect(dialog.getByTestId("map-coordinates")).toHaveTextContent("11.0123,124.6075");

    fireEvent.click(dialog.getByRole("button", {name: "Cancel map"}));
    expect(dialog.queryByTestId("special-request-map")).not.toBeInTheDocument();
  });

  it("validates required and malformed fields before calling the backend", () => {
    const dialog = openDialog();

    fireEvent.click(dialog.getByRole("button", {name: "Submit Special Request"}));

    expect(dialog.getByText("Choose an available event date from the calendar.")).toBeVisible();
    expect(dialog.getByRole("button", {name: "Event date"})).toHaveAttribute("data-invalid", "true");
    expect(dialog.getByText("Choose a start time.")).toBeVisible();
    expect(dialog.getByText("Choose an end time.")).toBeVisible();
    expect(dialog.getByText("Enter the delivery address or choose one on the map.")).toBeVisible();
    expect(dialog.getByLabelText(/Start Time/i)).toHaveAttribute("aria-invalid", "true");
    expect(dialog.getByLabelText(/End Time/i)).toHaveAttribute("aria-invalid", "true");
    expect(dialog.getByLabelText(/Delivery address/i)).toHaveAttribute("aria-invalid", "true");
    expect(mocks.call).not.toHaveBeenCalled();

    fireEvent.change(dialog.getByLabelText(/Start Time/i), {target: {value: "11:00"}});
    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "11:00"}});
    expect(dialog.getByText("End time must be later than the start time.")).toBeVisible();
    expect(dialog.getByLabelText(/End Time/i)).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "10:30"}});
    expect(dialog.getByText("End time must be later than the start time.")).toBeVisible();

    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "11:30"}});
    expect(dialog.queryByText("End time must be later than the start time.")).not.toBeInTheDocument();

    fireEvent.change(dialog.getByLabelText(/Delivery address/i), {target: {value: "   "}});
    fireEvent.blur(dialog.getByLabelText(/Delivery address/i));
    expect(dialog.getByText("Enter the delivery address or choose one on the map.")).toBeVisible();

    fireEvent.change(dialog.getByLabelText(/Delivery address/i), {target: {value: "abc"}});
    fireEvent.blur(dialog.getByLabelText(/Delivery address/i));
    expect(
      dialog.getByText(
        "Enter a more complete delivery address (at least 5 characters, including street, barangay, or landmark).",
      ),
    ).toBeVisible();

    fireEvent.change(dialog.getByLabelText(/Delivery address/i), {target: {value: "-----"}});
    fireEvent.blur(dialog.getByLabelText(/Delivery address/i));
    expect(
      dialog.getByText(
        "Enter a more complete delivery address (at least 5 characters, including street, barangay, or landmark).",
      ),
    ).toBeVisible();

    fireEvent.change(dialog.getByLabelText(/Special instructions/i), {
      target: {value: "x".repeat(2001)},
    });
    fireEvent.blur(dialog.getByLabelText(/Special instructions/i));
    expect(dialog.getByText("Special instructions must be 2,000 characters or fewer.")).toBeVisible();

    fireEvent.click(dialog.getByRole("button", {name: "Pick past date"}));
    expect(dialog.getByText("Choose a future event date.")).toBeVisible();
  });

  it("rejects a past start time on the current Manila date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-05-15T14:00:00+08:00"));

    const dialog = openDialog();

    fireEvent.click(dialog.getByRole("button", {name: "Event date"}));
    fireEvent.change(dialog.getByLabelText(/Start Time/i), {target: {value: "13:30"}});
    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "14:30"}});
    fireEvent.change(dialog.getByLabelText(/Delivery address/i), {
      target: {value: "Real Street, Ormoc City"},
    });
    fireEvent.click(dialog.getByRole("button", {name: "Submit Special Request"}));

    expect(dialog.getByText("Choose a future start time.")).toBeVisible();
    expect(dialog.getByLabelText(/Start Time/i)).toHaveAttribute("aria-invalid", "true");
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("submits trimmed payload with start/end time range and empty deliveryInstructions", async () => {
    mocks.call.mockResolvedValue({data: {id: "req-123"}});

    const dialog = openDialog();

    fireEvent.change(dialog.getByLabelText(/Quantity/i), {target: {value: "2"}});
    fireEvent.click(dialog.getByRole("button", {name: "Event date"}));
    fireEvent.change(dialog.getByLabelText(/Start Time/i), {target: {value: "11:00"}});
    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "11:30"}});
    fireEvent.click(dialog.getByRole("button", {name: "Choose on map"}));
    fireEvent.click(dialog.getByRole("button", {name: "Confirm map location"}));
    fireEvent.change(dialog.getByLabelText(/Special instructions/i), {
      target: {value: "  Call at the front gate.  "},
    });

    fireEvent.click(dialog.getByRole("button", {name: "Submit Special Request"}));

    await waitFor(() => expect(dialog.getByText("Special request submitted")).toBeVisible());
    expect(dialog.getByText("Reference req-123")).toBeVisible();
    expect(mocks.call).toHaveBeenCalledWith(
      "submitSpecialRequest",
      expect.objectContaining({
        packageId: "lechon-belly",
        quantity: 2,
        eventDate: "2030-05-15",
        eventTime: "11:00",
        eventEndTime: "11:30",
        address: "Barangay Linao, Ormoc City, Leyte",
        instructions: "Call at the front gate.",
        deliveryInstructions: "",
        submissionId: expect.any(String),
      }),
    );
  });

  it("blocks submission when the chosen date becomes unavailable on submit", async () => {
    mocks.availability.mockResolvedValueOnce({
      month: "2030-05",
      dates: [{date: "2030-05-15", state: "booked"}],
    });

    const dialog = openDialog();

    fireEvent.click(dialog.getByRole("button", {name: "Event date"}));
    fireEvent.change(dialog.getByLabelText(/Start Time/i), {target: {value: "11:00"}});
    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "11:30"}});
    fireEvent.change(dialog.getByLabelText(/Delivery address/i), {
      target: {value: "Real Street, Ormoc City"},
    });

    fireEvent.click(dialog.getByRole("button", {name: "Submit Special Request"}));

    await waitFor(() =>
      expect(dialog.getByText("This date is no longer available. Choose another date.")).toBeVisible(),
    );
    expect(dialog.getByRole("button", {name: "Event date: 2030-05-15"})).toHaveAttribute("data-invalid", "true");
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it("always shows Quantity as read-only 1 when the provider cap is 1 and submits quantity 1", async () => {
    mocks.call.mockResolvedValue({data: {id: "req-single"}});

    const dialog = openDialog(1);
    const quantity = dialog.getByLabelText(/Quantity/i);
    expect(quantity).toBeVisible();
    expect(quantity).toHaveValue("1");
    expect(quantity).toHaveAttribute("readonly");
    expect(dialog.getByText("This package is limited to 1 per order by the provider.")).toBeVisible();

    fireEvent.click(dialog.getByRole("button", {name: "Event date"}));
    fireEvent.change(dialog.getByLabelText(/Start Time/i), {target: {value: "11:00"}});
    fireEvent.change(dialog.getByLabelText(/End Time/i), {target: {value: "11:30"}});
    fireEvent.change(dialog.getByLabelText(/Delivery address/i), {
      target: {value: "Real Street, Ormoc City"},
    });
    fireEvent.click(dialog.getByRole("button", {name: "Submit Special Request"}));

    await waitFor(() => expect(dialog.getByText("Special request submitted")).toBeVisible());
    expect(mocks.call).toHaveBeenCalledWith(
      "submitSpecialRequest",
      expect.objectContaining({quantity: 1, eventTime: "11:00", eventEndTime: "11:30"}),
    );
  });

  it("gates unauthenticated guests to sign in before opening the Special Request form", () => {
    render(
      <SpecialRequestForm
        packageId="lechon-belly"
        providerId="provider-1"
        price={1850}
        maxQuantity={3}
        accessState="sign_in_required"
        returnTo="/customer/packages/lechon-belly"
      />,
    );

    const link = screen.getByRole("link", {name: "Special Request"});
    expect(link).toHaveAttribute(
      "href",
      "/login?next=%2Fcustomer%2Fpackages%2Flechon-belly",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("blocks unverified-email customers from filling the form and directs them to email verification", () => {
    render(
      <SpecialRequestForm
        packageId="lechon-belly"
        providerId="provider-1"
        price={1850}
        maxQuantity={3}
        accessState="verify_email_required"
        returnTo="/customer/packages/lechon-belly"
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Special Request"}));
    const dialog = within(screen.getByRole("dialog", {name: "Verification required"}));
    expect(dialog.getByRole("link", {name: "Verify email"})).toHaveAttribute("href", "/verify-email");
    expect(dialog.queryByRole("button", {name: "Submit Special Request"})).not.toBeInTheDocument();
  });

  it("blocks unverified-phone customers from filling the form and directs them to phone verification", () => {
    render(
      <SpecialRequestForm
        packageId="lechon-belly"
        providerId="provider-1"
        price={1850}
        maxQuantity={3}
        accessState="verify_phone_required"
        returnTo="/customer/packages/lechon-belly"
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Special Request"}));
    const dialog = within(screen.getByRole("dialog", {name: "Verification required"}));
    expect(dialog.getByRole("link", {name: "Verify phone number"})).toHaveAttribute(
      "href",
      "/customer/verify-phone?returnTo=%2Fcustomer%2Fpackages%2Flechon-belly",
    );
    expect(dialog.queryByRole("button", {name: "Submit Special Request"})).not.toBeInTheDocument();
  });

  it("hides the Special Request button for non-customer accounts", () => {
    render(
      <SpecialRequestForm
        packageId="lechon-belly"
        providerId="provider-1"
        price={1850}
        maxQuantity={3}
        accessState="unavailable"
      />,
    );

    expect(screen.queryByRole("button", {name: "Special Request"})).not.toBeInTheDocument();
    expect(screen.queryByRole("link", {name: "Special Request"})).not.toBeInTheDocument();
  });
});
