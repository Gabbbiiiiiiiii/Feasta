import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {describe, expect, it, vi} from "vitest";

import {BookingRecoveryBanner} from "@/components/customer/bookings/booking-recovery-banner";

describe("BookingRecoveryBanner", () => {
  it("renders nothing when there is no pending request or status notice", () => {
    const {container} = render(
      <BookingRecoveryBanner
        showCheckAction={false}
        unresolved={false}
        notice={null}
        busy={false}
        onCheckPreviousRequest={vi.fn()}
        onStartNewAttempt={vi.fn()}
      />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("shows calm recovery prompt with Check Previous Request when interrupted", async () => {
    const user = userEvent.setup();
    const onCheck = vi.fn();

    render(
      <BookingRecoveryBanner
        showCheckAction={true}
        unresolved={false}
        notice={null}
        busy={false}
        onCheckPreviousRequest={onCheck}
        onStartNewAttempt={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Previous booking request didn’t finish"),
    ).toBeVisible();
    expect(
      screen.getByText(/Check its status first so you aren’t booked twice/),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", {name: "Start a new attempt"}),
    ).toBeNull();

    await user.click(
      screen.getByRole("button", {name: "Check Previous Request"}),
    );
    expect(onCheck).toHaveBeenCalledOnce();
  });

  it("shows Start a new attempt when previous request is unresolved", async () => {
    const user = userEvent.setup();
    const onStartNew = vi.fn();

    render(
      <BookingRecoveryBanner
        showCheckAction={true}
        unresolved={true}
        notice="Previous request is unresolved. Another submission is blocked."
        busy={false}
        onCheckPreviousRequest={vi.fn()}
        onStartNewAttempt={onStartNew}
      />,
    );

    expect(
      screen.getByText("Previous request needs a quick check"),
    ).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent(
      /Previous request is unresolved/,
    );

    await user.click(
      screen.getByRole("button", {name: "Start a new attempt"}),
    );
    expect(onStartNew).toHaveBeenCalledOnce();
  });

  it("shows dismissible Ready for a new request notice once recovery resolves", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();

    render(
      <BookingRecoveryBanner
        showCheckAction={false}
        unresolved={false}
        notice="Previous unresolved request was closed. Review and acknowledge the current refund policies."
        busy={false}
        onCheckPreviousRequest={vi.fn()}
        onStartNewAttempt={vi.fn()}
        onDismissNotice={onDismiss}
      />,
    );

    expect(screen.getByText("Ready for a new request")).toBeVisible();
    expect(
      screen.queryByRole("button", {name: "Check Previous Request"}),
    ).toBeNull();

    await user.click(
      screen.getByRole("button", {name: "Dismiss status notice"}),
    );
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("renders non-recovery Event List sync notices without the recovery heading", () => {
    render(
      <BookingRecoveryBanner
        showCheckAction={false}
        unresolved={false}
        notice="Schedule change sent. Waiting for cloud confirmation."
        busy={false}
        onCheckPreviousRequest={vi.fn()}
        onStartNewAttempt={vi.fn()}
      />,
    );

    expect(screen.queryByText("Ready for a new request")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Schedule change sent. Waiting for cloud confirmation.",
    );
  });
});
