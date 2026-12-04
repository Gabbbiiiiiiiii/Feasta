vi.mock("firebase/auth", () => ({onAuthStateChanged: () => () => {}}));
// Legacy local reconciliation coverage; cloud recovery has dedicated suites.
vi.mock("@/lib/customer/event-list/customer-event-list-cloud-transport", () => ({
  CUSTOMER_EVENT_LIST_CLOUD_ENABLED: false,
  subscribeCustomerEventListCloud: vi.fn(),
  sendCustomerEventListMutation: vi.fn(),
}));
vi.mock("@/app/customer/packages/event-list-labels", () => ({loadEventListPackageLabels: vi.fn(async () => null)}));
import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {
  sendCustomerEventListMutation,
  subscribeCustomerEventListCloud,
} from "@/lib/customer/event-list/customer-event-list-cloud-transport";
import {bookingAgreementFixture} from "./booking-agreement-fixture";

const mocks = vi.hoisted(() => ({submit: vi.fn(), reconcile: vi.fn(), abandon: vi.fn(), replace: vi.fn(), policies: vi.fn()}));
afterEach(() => {
  expect(subscribeCustomerEventListCloud).not.toHaveBeenCalled();
  expect(sendCustomerEventListMutation).not.toHaveBeenCalled();
});
vi.mock("next/navigation", () => ({useRouter: () => ({replace: mocks.replace})}));
vi.mock("@/lib/firebase/client", () => ({auth: {currentUser: {uid: "customer-a"}, authStateReady: async () => {}}, functions: {}, initializeBrowserAppCheck: vi.fn()}));
vi.mock("@/app/customer/providers/menu-item-actions", () => ({loadCustomerMenuItemForEditAction: vi.fn()}));
vi.mock("@/lib/customer/bookings/customer-booking-submission-client", () => ({submitCustomerBookingRequest: mocks.submit,
  reconcileCustomerBookingSubmission: mocks.reconcile,
  abandonUnresolvedCustomerBookingSubmission: mocks.abandon,
  hasPreviousBookingRequest: () => localStorage.getItem("test:previous-request") === "yes",
  bookingSubmissionRequiresPreviousRequestRecovery: () => false,
  bookingSubmissionRequiresRefundPolicyRefresh: () => false}));
vi.mock("@/lib/customer/bookings/customer-refund-policy-client", async original => ({
  ...await original<typeof import("@/lib/customer/bookings/customer-refund-policy-client")>(),
  getCustomerBookingRefundPolicyDisclosures: mocks.policies,
}));
vi.mock("@/lib/customer/bookings/customer-booking-agreement", () => ({getCustomerBookingPaymentAgreements: async () => [bookingAgreementFixture("provider-one")]}));
import {CustomerEventListReview} from "@/components/customer/event-list/customer-event-list-review";
import {addCustomerEventListItem, clearCustomerEventList, readCustomerEventList, writeCustomerEventListSchedule} from "@/lib/customer/event-list/customer-event-list";

it.each([false, true])("preserves unrelated entries and concurrent menu edits (%s) after confirmation", async edit => {
  const original = readCustomerEventList()[0];
  if (original.type !== "custom_menu") throw new Error("Expected menu fixture");
  let finish!: (value: {bookingId: string}) => void;
  mocks.submit.mockImplementation(() => new Promise(resolve => {finish = resolve;}));
  const user = userEvent.setup();
  render(<CustomerEventListReview />);
  await waitFor(() => expect(screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})).toHaveLength(2));
  for (const checkbox of screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})) await user.click(checkbox);
  await user.click(screen.getByRole("button", {name: "Submit Booking"}));
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
  addCustomerEventListItem({providerId: "other", packageId: "unrelated", providerName: "Other",
    packageName: "Other package", price: 100, imageUrl: null, packageHref: "/customer/packages/unrelated"});
  if (edit) addCustomerEventListItem({...original, servingOptionId: "new-tray"});
  finish({bookingId: "confirmed"});
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/customer/bookings?submitted=confirmed"));
  expect(readCustomerEventList()).toHaveLength(edit ? 2 : 1);
  expect(readCustomerEventList()).toContainEqual(expect.objectContaining({packageId: "unrelated"}));
  if (edit) expect(readCustomerEventList()).toContainEqual(expect.objectContaining({servingOptionId: "new-tray"}));
});

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  vi.setSystemTime(new Date("2026-09-01T02:00:00Z"));
  mocks.policies.mockResolvedValue({acknowledgementsRequired: true, policies: [{providerId: "provider-one", providerName: "Maria's Catering", effectivePolicyKey: "policy-v4",
    sourceKind: "provider_default", rules: [{stage: "preparation_not_started", refundBasisPoints: 10000}], terms: null}]});
  mocks.submit.mockResolvedValue({bookingId: "booking_new", mainEventId: "booking_new", providerRequestIds: ["request_new"], created: true});
  addCustomerEventListItem({type: "custom_menu", key: "ignored", providerId: "provider-one", providerName: "Maria's Catering",
    menuItemId: "chicken", menuItemName: "Chicken", servingOptionId: "tray", servingOptionName: "Tray", servingDescription: "Serves 10",
    servingMinimumGuests: 10, servingMaximumGuests: 20, price: 1800, imageUrl: "https://images.example.test/chicken.webp", providerHref: "/customer/providers/provider-one"});
  writeCustomerEventListSchedule({eventType: "wedding", eventDate: "2026-09-20", eventTime: "18:00", eventLocation: "Ormoc City", eventAddress: "Ballroom, Ormoc City"});
});

it("hides Check Previous Request when no interrupted request exists", () => {
  render(<CustomerEventListReview />);
  expect(screen.queryByRole("button", {name: "Check Previous Request"})).toBeNull();
});

it.each(["confirmed_created", "confirmed_rejected", "unresolved"])("recovers Event List %s without automatic submission or clearing selections", async outcome => {
  localStorage.setItem("test:previous-request", "yes");
  mocks.reconcile.mockResolvedValue({outcome, booking: {bookingId: "booking_existing", created: false}});
  render(<CustomerEventListReview />);
  fireEvent.click(screen.getByRole("button", {name: "Check Previous Request"}));
  await waitFor(() => expect(mocks.reconcile).toHaveBeenCalledWith("customer-a"));
  if (outcome === "confirmed_created") await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/customer/bookings?submitted=booking_existing"));
  else expect(await screen.findByText(outcome === "confirmed_rejected" ? /Previous request was confirmed rejected/ : /Previous request is unresolved/)).toBeVisible();
  expect(mocks.submit).not.toHaveBeenCalled();
  expect(readCustomerEventList()).toHaveLength(1);
});

it("keeps recovery available after all Event List selections are removed", async () => {
  clearCustomerEventList();
  localStorage.setItem("test:previous-request", "yes");
  mocks.reconcile.mockResolvedValue({outcome: "unresolved"});
  render(<CustomerEventListReview />);
  fireEvent.click(screen.getByRole("button", {name: "Check Previous Request"}));
  expect(await screen.findByText(/Previous request is unresolved/)).toBeVisible();
  expect(screen.getByRole("button", {name: "Start a new attempt"})).toBeVisible();
  expect(mocks.submit).not.toHaveBeenCalled();
});

it("starts a fresh Event List attempt after abandoning an unresolved request", async () => {
  const user = userEvent.setup();
  localStorage.setItem("test:previous-request", "yes");
  mocks.reconcile.mockResolvedValue({outcome: "unresolved"});
  mocks.abandon.mockResolvedValue({outcome: "confirmed_rejected"});
  render(<CustomerEventListReview />);
  await waitFor(() => expect(screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})).toHaveLength(2));
  for (const checkbox of await screen.findAllByRole("checkbox", {name: /I (have )?reviewed/})) await user.click(checkbox);
  await user.click(screen.getByRole("button", {name: "Check Previous Request"}));
  await screen.findByText(/Previous request is unresolved/);
  await user.click(screen.getByRole("button", {name: "Start a new attempt"}));
  await screen.findByText(/Previous unresolved request was closed/);
  expect(mocks.abandon).toHaveBeenCalledExactlyOnceWith("customer-a");
  const submit = screen.getByRole("button", {name: "Submit Booking"});
  expect(submit).toBeDisabled();
  await waitFor(() => expect(screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})).toHaveLength(2));
  for (const checkbox of await screen.findAllByRole("checkbox", {name: /I (have )?reviewed/})) {
    expect(checkbox).not.toBeChecked(); await user.click(checkbox);
  }
  await user.click(submit);
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
  expect(mocks.submit.mock.calls[0][1]).toEqual({customerId: "customer-a", freshAttempt: true});
});

it("submits the existing custom-menu payload only after both acknowledgments", async () => {
  const user = userEvent.setup(); render(<CustomerEventListReview />);
  const submit = await screen.findByRole("button", {name: "Submit Booking"});
  expect(submit).toBeDisabled();
  await waitFor(() => expect(screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})).toHaveLength(2));
  const acknowledgments = screen.getAllByRole("checkbox", {name: /I (have )?reviewed/});
  expect(acknowledgments).toHaveLength(2);
  for (const checkbox of acknowledgments) await user.click(checkbox);
  await user.click(submit);
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
  expect(mocks.submit.mock.calls[0][0]).toMatchObject({cateringSelectionType: "custom_menu", providerId: "provider-one",
    menuSelections: [{menuItemId: "chicken", servingOptionId: "tray"}], addonIds: [],
    policyAcknowledgements: [{providerId: "provider-one", effectivePolicyKey: "policy-v4"}],
    agreementAcknowledgements: [{providerId: "provider-one", agreementKey: "a".repeat(64)}]});
  expect(mocks.submit.mock.calls[0][1]).toEqual({customerId: "customer-a", freshAttempt: false});
  expect(readCustomerEventList()).toHaveLength(0);
});

it("requires renewed policy and agreement acknowledgments after confirmed rejection", async () => {
  const user = userEvent.setup();
  localStorage.setItem("test:previous-request", "yes");
  render(<CustomerEventListReview />);
  await waitFor(() => expect(screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})).toHaveLength(2));
  for (const checkbox of await screen.findAllByRole("checkbox", {name: /I (have )?reviewed/})) await user.click(checkbox);
  mocks.reconcile.mockResolvedValue({outcome: "confirmed_rejected"});
  await user.click(screen.getByRole("button", {name: "Check Previous Request"}));
  await screen.findByText(/Previous request was confirmed rejected/);
  const submit = screen.getByRole("button", {name: "Submit Booking"});
  expect(submit).toBeDisabled();
  expect(mocks.submit).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getAllByRole("checkbox", {name: /I (have )?reviewed/})).toHaveLength(2));
  for (const checkbox of await screen.findAllByRole("checkbox", {name: /I (have )?reviewed/})) {
    expect(checkbox).not.toBeChecked(); await user.click(checkbox);
  }
  await user.click(submit);
  await waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce());
  expect(mocks.submit.mock.calls[0][1]).toEqual({customerId: "customer-a", freshAttempt: true});
});
