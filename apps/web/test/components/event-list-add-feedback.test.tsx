// @vitest-environment jsdom

import {act, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {AddToEventListButton} from "@/components/customer/event-list/add-to-event-list-button";
import {CustomerEventListMenu} from "@/components/customer/event-list/customer-event-list-menu";
import type {CustomerPackageEventListItem} from "@/lib/customer/event-list/customer-event-list";
import {dispatchEventListItemAdded} from "@/lib/customer/event-list/event-list-add-feedback";

const mocks = vi.hoisted(() => ({
  items: [] as CustomerPackageEventListItem[],
  addItem: vi.fn(),
  removeItem: vi.fn(),
  removeService: vi.fn(),
  clearItems: vi.fn(),
  readSchedule: vi.fn(() => null),
  reducedMotion: false,
}));

vi.mock("@/lib/customer/event-list/customer-event-list", () => ({
  CUSTOMER_EVENT_LIST_OPEN_EVENT: "feasta:open-customer-event-list",
  customerEventListItemKey: (item: {packageId: string}) => item.packageId,
  useCustomerEventListSession: () => ({
    user: {uid: "customer-1"},
    generation: 1,
  }),
  useCustomerEventList: () => ({
    items: mocks.items,
    addItem: mocks.addItem,
    removeItem: mocks.removeItem,
    removeService: mocks.removeService,
    clearItems: mocks.clearItems,
    readSchedule: mocks.readSchedule,
  }),
}));

vi.mock("@/lib/customer/event-list/customer-event-list-cloud-transport", () => ({
  CUSTOMER_EVENT_LIST_CLOUD_ENABLED: false,
}));

vi.mock("@/lib/customer/event-list/use-customer-event-list-cloud-async", () => ({
  useCustomerEventListCloudAsync: () => ({
    enabled: false,
    state: {status: "idle", document: null, error: null, pendingRevision: null},
    recovery: null,
  }),
}));

const sampleItem: CustomerPackageEventListItem = {
  type: "package",
  providerId: "provider-sb",
  packageId: "no-pork-pkg",
  providerName: "SB Catering",
  packageName: "No Pork Package",
  price: 6000,
  imageUrl: "https://example.com/no-pork.jpg",
  packageHref: "/customer/packages/no-pork-pkg",
  configuration: null,
};

function stubRect(element: HTMLElement, rect: {left: number; top: number; width: number; height: number}) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({}),
  });
}

describe("Event List add transition and confirmation modal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.items = [];
    mocks.reducedMotion = false;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query.includes("prefers-reduced-motion") ? mocks.reducedMotion : false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("flies the added item to the Event List icon, pulses the icon, and opens the modal", () => {
    mocks.addItem.mockImplementation((item: CustomerPackageEventListItem) => {
      mocks.items = [item];
      return true;
    });

    const view = render(
      <>
        <CustomerEventListMenu authenticated />
        <AddToEventListButton item={sampleItem} label="Add to Event List" />
      </>,
    );

    const headerTrigger = screen.getByRole("button", {name: "Open Event List"});
    const addButton = screen.getByRole("button", {name: "Add to Event List"});
    stubRect(headerTrigger, {left: 1120, top: 12, width: 48, height: 48});
    stubRect(addButton, {left: 480, top: 620, width: 180, height: 48});

    fireEvent.click(addButton);
    view.rerender(
      <>
        <CustomerEventListMenu authenticated />
        <AddToEventListButton item={sampleItem} label="Add to Event List" />
      </>,
    );

    // Flying chip appears immediately and modal waits until arrival.
    const chip = screen.getByTestId("event-list-fly-chip");
    expect(chip).toHaveTextContent("No Pork Package");
    expect(screen.queryByRole("dialog", {name: "Added to your Event List"})).not.toBeInTheDocument();

    // Arrival pulse highlights the header Event List icon.
    act(() => {
      vi.advanceTimersByTime(520);
    });
    expect(headerTrigger).toHaveAttribute("data-arriving", "true");

    // Flying chip finishes and confirmation modal opens.
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByTestId("event-list-fly-chip")).not.toBeInTheDocument();

    const modal = within(screen.getByRole("dialog", {name: "Added to your Event List"}));
    expect(modal.getByText("No Pork Package")).toBeVisible();
    expect(modal.getByText("SB Catering")).toBeVisible();
    expect(modal.getByText(/₱6,000/)).toBeVisible();
    expect(modal.getByText("You now have 1 item in your Event List.")).toBeVisible();
    expect(modal.getByRole("link", {name: "Browse more"})).toHaveAttribute(
      "href",
      "/customer/providers",
    );

    // Clicking "View Event List" closes the modal and opens the header Event List drawer.
    fireEvent.click(modal.getByRole("button", {name: "View Event List"}));
    expect(screen.queryByRole("dialog", {name: "Added to your Event List"})).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: /Open Event List/})).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("skips the flying chip under prefers-reduced-motion and opens the modal immediately", () => {
    mocks.reducedMotion = true;
    mocks.items = [sampleItem];

    render(<CustomerEventListMenu authenticated />);
    const headerTrigger = screen.getByRole("button", {name: /Open Event List/});
    stubRect(headerTrigger, {left: 1120, top: 12, width: 48, height: 48});

    act(() => {
      dispatchEventListItemAdded({
        packageId: sampleItem.packageId,
        packageName: sampleItem.packageName,
        providerName: sampleItem.providerName,
        price: sampleItem.price,
        imageUrl: sampleItem.imageUrl,
        sourceRect: {left: 480, top: 620, width: 180, height: 48},
      });
    });

    expect(screen.queryByTestId("event-list-fly-chip")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", {name: "Added to your Event List"})).toBeVisible();
    expect(headerTrigger).toHaveAttribute("data-arriving", "true");
  });

  it("does not trigger the transition or modal when saving fails", () => {
    mocks.addItem.mockReturnValue(false);

    render(
      <>
        <CustomerEventListMenu authenticated />
        <AddToEventListButton item={sampleItem} label="Add to Event List" />
      </>,
    );

    const headerTrigger = screen.getByRole("button", {name: "Open Event List"});
    const addButton = screen.getByRole("button", {name: "Add to Event List"});
    stubRect(headerTrigger, {left: 1120, top: 12, width: 48, height: 48});
    stubRect(addButton, {left: 480, top: 620, width: 180, height: 48});

    fireEvent.click(addButton);
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.queryByTestId("event-list-fly-chip")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", {name: "Added to your Event List"})).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not save this selection.");
  });

  it("closes the modal when clicking Browse more", () => {
    mocks.reducedMotion = true;
    mocks.items = [sampleItem];

    render(<CustomerEventListMenu authenticated />);

    act(() => {
      dispatchEventListItemAdded({
        packageId: sampleItem.packageId,
        packageName: sampleItem.packageName,
        providerName: sampleItem.providerName,
        price: sampleItem.price,
        imageUrl: sampleItem.imageUrl,
        sourceRect: null,
      });
    });

    const modal = within(screen.getByRole("dialog", {name: "Added to your Event List"}));
    const browseMore = modal.getByRole("link", {name: "Browse more"});
    expect(browseMore).toHaveAttribute("href", "/customer/providers");

    fireEvent.click(browseMore);
    expect(screen.queryByRole("dialog", {name: "Added to your Event List"})).not.toBeInTheDocument();
  });

  it("drives the curved flight via Web Animations API with concrete pixel keyframes and opens the modal on finish", () => {
    mocks.items = [sampleItem];
    let capturedFrames: Keyframe[] = [];
    let capturedOptions: KeyframeAnimationOptions | undefined;
    const animationMock = {
      onfinish: null as (() => void) | null,
      cancel: vi.fn(),
    };
    const animateSpy = vi.fn((frames: Keyframe[], options?: KeyframeAnimationOptions) => {
      capturedFrames = frames;
      capturedOptions = options;
      return animationMock as unknown as Animation;
    });
    const originalAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = animateSpy as typeof HTMLElement.prototype.animate;

    try {
      render(<CustomerEventListMenu authenticated />);
      const headerTrigger = screen.getByRole("button", {name: /Open Event List/});
      stubRect(headerTrigger, {left: 1120, top: 12, width: 48, height: 48});

      act(() => {
        dispatchEventListItemAdded({
          packageId: sampleItem.packageId,
          packageName: sampleItem.packageName,
          providerName: sampleItem.providerName,
          price: sampleItem.price,
          imageUrl: sampleItem.imageUrl,
          sourceRect: {left: 480, top: 620, width: 180, height: 48},
        });
      });

      expect(animateSpy).toHaveBeenCalledOnce();
      expect(capturedOptions).toEqual({duration: 580, easing: "linear", fill: "forwards"});
      expect(capturedFrames.length).toBe(33);
      expect(String(capturedFrames[16].transform)).not.toContain("var(");
      expect(screen.queryByRole("dialog", {name: "Added to your Event List"})).not.toBeInTheDocument();

      act(() => {
        animationMock.onfinish?.();
      });

      expect(screen.queryByTestId("event-list-fly-chip")).not.toBeInTheDocument();
      expect(screen.getByRole("dialog", {name: "Added to your Event List"})).toBeVisible();
    } finally {
      HTMLElement.prototype.animate = originalAnimate;
    }
  });
});
