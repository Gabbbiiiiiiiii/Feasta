import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  ProviderTaxProfile,
} from "@/lib/provider/tax-profile/provider-tax-profile-types";

const mocks =
  vi.hoisted(() => ({
    refresh: vi.fn(),
    submit: vi.fn(),
    requestUpdate: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  }));

vi.mock(
  "next/navigation",
  () => ({
    useRouter: () => ({
      refresh:
        mocks.refresh,
    }),
  }),
);

vi.mock(
  "@/lib/provider/tax-profile/provider-tax-profile-client",
  () => ({
    submitProviderTaxProfile:
      mocks.submit,
    requestProviderTaxProfileUpdate:
      mocks.requestUpdate,
  }),
);

vi.mock(
  "@/components/feedback/toast",
  () => ({
    feastaToast: {
      success:
        mocks.success,
      error:
        mocks.error,
    },
  }),
);

import {
  ProviderTaxProfileClient,
} from "@/app/provider/tax-profile/provider-tax-profile-client";

function profile(
  overrides:
    Partial<
      ProviderTaxProfile
    > = {},
): ProviderTaxProfile {
  return {
    providerId:
      "provider-one",

    birRegisteredName:
      "Feasta Creative Studio",

    tin: "",

    taxType: null,

    verificationStatus:
      null,

    submittedAt: null,
    verifiedAt: null,
    rejectedAt: null,

    rejectionReason:
      null,

    updatedAt: null,

    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();

  mocks.submit
    .mockResolvedValue({
      providerId:
        "provider-one",

      verificationStatus:
        "pending",

      changed: true,
    });

  mocks.requestUpdate
    .mockResolvedValue({
      providerId:
        "provider-one",

      verificationStatus:
        "verified",

      pendingUpdate: true,

      changed: true,
    });
});

describe(
  "Provider Tax Profile",
  () => {
    it(
      "renders independent tax-status guidance",
      () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={
              profile()
            }
          />,
        );

        expect(
          screen.getByRole(
            "heading",
            {
              level: 1,
              name:
                "Tax Profile",
            },
          ),
        ).toBeVisible();

        expect(
          screen.getByText(
            /Having a TIN does not automatically mean/iu,
          ),
        ).toBeVisible();

        expect(
          screen.getByText(
            /separate from business registration/iu,
          ),
        ).toBeVisible();
      },
    );

    it(
      "validates and submits normalized provider tax information",
      async () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={
              profile()
            }
          />,
        );

        fireEvent.change(
          screen.getByLabelText(
            "TIN",
          ),
          {
            target: {
              value:
                "123-456-789-000",
            },
          },
        );

        fireEvent.click(
          screen.getByRole(
            "radio",
            {
              name:
                /VAT Registered/iu,
            },
          ),
        );

        fireEvent.click(
          screen.getByRole(
            "button",
            {
              name:
                "Submit Tax Profile",
            },
          ),
        );

        await waitFor(
          () => {
            expect(
              mocks.submit,
            ).toHaveBeenCalledWith({
              birRegisteredName:
                "Feasta Creative Studio",

              tin:
                "123456789000",

              taxType:
                "vat_registered",
            });
          },
        );

        expect(
          await screen.findByText(
            "Tax profile submitted for administrator review.",
          ),
        ).toBeVisible();

        expect(
          screen.getByText(
            "Pending review",
          ),
        ).toBeVisible();
      },
    );

    it(
      "locks a pending profile",
      () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={
              profile({
                tin:
                  "123456789000",

                taxType:
                  "non_vat",

                verificationStatus:
                  "pending",
              })
            }
          />,
        );

        expect(
          screen.getByLabelText(
            "TIN",
          ),
        ).toBeDisabled();

        expect(
          screen.queryByRole(
            "button",
            {
              name:
                "Submit Tax Profile",
            },
          ),
        ).not.toBeInTheDocument();
      },
    );

    it(
      "locks a verified profile",
      () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={
              profile({
                tin:
                  "123456789000",

                taxType:
                  "vat_registered",

                verificationStatus:
                  "verified",
              })
            }
          />,
        );

        expect(
          screen.getByText(
            "Verified",
          ),
        ).toBeVisible();

        expect(
          screen.getByLabelText(
            "BIR registered name",
          ),
        ).toBeDisabled();
      },
    );

    it(
      "permits rejected information to be corrected and resubmitted",
      async () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={
              profile({
                tin:
                  "123456789000",

                taxType:
                  "non_vat",

                verificationStatus:
                  "rejected",

                rejectionReason:
                  "The submitted TIN requires correction.",
              })
            }
          />,
        );

        expect(
          screen.getByText(
            "The submitted TIN requires correction.",
          ),
        ).toBeVisible();

        const tin =
          screen.getByLabelText(
            "TIN",
          );

        expect(
          tin,
        ).toBeEnabled();

        fireEvent.change(
          tin,
          {
            target: {
              value:
                "987-654-321-000",
            },
          },
        );

        fireEvent.click(
          screen.getByRole(
            "button",
            {
              name:
                "Resubmit Tax Profile",
            },
          ),
        );

        await waitFor(
          () =>
            expect(
              mocks.submit,
            ).toHaveBeenCalledWith({
              birRegisteredName:
                "Feasta Creative Studio",

              tin:
                "987654321000",

              taxType:
                "non_vat",
            }),
        );
      },
    );

    it(
      "allows a verified provider to request a tax profile update while keeping the verified profile locked and active",
      async () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={profile({
              birRegisteredName: "Angelo Taberara",
              tin: "123456789",
              taxType: "vat_registered",
              verificationStatus: "verified",
            })}
          />,
        );

        // Verified profile stays locked in place
        expect(screen.getByLabelText("BIR registered name")).toBeDisabled();

        // Open Request update dialog
        fireEvent.click(screen.getByRole("button", {name: "Request update"}));
        const dialog = screen.getByRole("dialog", {
          name: "Request tax profile update",
        });

        // Unchanged details cannot be submitted
        fireEvent.change(
          within(dialog).getByLabelText("Reason for update"),
          {
            target: {
              value: "Updated BIR COR from VAT Registered to Non-VAT.",
            },
          },
        );
        fireEvent.click(
          within(dialog).getByRole("button", {name: "Submit update request"}),
        );
        expect(
          within(dialog).getByText(
            "Change at least one tax field before requesting an update.",
          ),
        ).toBeVisible();
        expect(mocks.requestUpdate).not.toHaveBeenCalled();

        // Change classification to Non-VAT and submit
        fireEvent.click(
          within(dialog).getByRole("radio", {name: /Non-VAT/iu}),
        );
        fireEvent.click(
          within(dialog).getByRole("button", {name: "Submit update request"}),
        );

        await waitFor(() => {
          expect(mocks.requestUpdate).toHaveBeenCalledWith({
            birRegisteredName: "Angelo Taberara",
            tin: "123456789",
            taxType: "non_vat",
            reason: "Updated BIR COR from VAT Registered to Non-VAT.",
          });
        });

        // Pending update card appears while verified profile remains active & locked
        expect(
          await screen.findByText("Update request pending review"),
        ).toBeVisible();
        expect(screen.getByText("Verified")).toBeVisible();
        expect(
          screen.queryByRole("button", {name: "Request update"}),
        ).not.toBeInTheDocument();
      },
    );

    it(
      "shows a previously rejected update reason while keeping the verified profile active",
      () => {
        render(
          <ProviderTaxProfileClient
            initialProfile={profile({
              birRegisteredName: "Angelo Taberara",
              tin: "123456789",
              taxType: "vat_registered",
              verificationStatus: "verified",
              lastUpdateRejection: {
                birRegisteredName: "Angelo Taberara",
                tin: "123456789",
                taxType: "non_vat",
                reason: "Please attach updated BIR registration details.",
                rejectedAt: "2026-12-10T04:00:00.000Z",
              },
            })}
          />,
        );

        expect(
          screen.getByText("Previous update request was not approved"),
        ).toBeVisible();
        expect(
          screen.getByText("Please attach updated BIR registration details."),
        ).toBeVisible();
        expect(
          screen.getByRole("button", {name: "Request update"}),
        ).toBeEnabled();
      },
    );
  },
);
