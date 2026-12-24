import {fireEvent, render, screen, waitFor} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const routerMocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

const providerClientMocks = vi.hoisted(() => ({
  saveProviderOnboardingDraft: vi.fn(),
  registerProviderBusiness: vi.fn(),
  uploadVerificationDocument: vi.fn(),
  removeVerificationDocument: vi.fn(),
  submitProviderVerification: vi.fn(),
}));

const mediaMocks = vi.hoisted(() => ({
  uploadProviderOnboardingImage: vi.fn(),
  deleteProviderOnboardingImage: vi.fn(),
}));

const toastMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMocks,
}));
vi.mock("@/lib/auth/provider-client", () => providerClientMocks);
vi.mock("@/lib/provider/provider-media-client", () => mediaMocks);
vi.mock("@/components/feedback/toast", () => ({
  feastaToast: toastMocks,
}));

import {ProviderOnboardingStepForm} from "@/app/provider/onboarding/[step]/provider-onboarding-step-form";
import {ProviderVerificationActions} from "@/app/provider/verification/provider-verification-actions";
import {
  PROVIDER_ONBOARDING_STEPS,
  type ProviderOnboardingDraft,
} from "@/lib/provider/onboarding";

function baseDraft(
  overrides: Partial<ProviderOnboardingDraft> = {},
): ProviderOnboardingDraft {
  return {
    ownerFirstName: "Maria",
    ownerLastName: "Santos",
    ownerPhone: "+639171234567",
    ownerEmail: "maria@feasta.test",
    businessName: "",
    businessEmail: "maria@feasta.test",
    businessPhone: "",
    description: "",
    providerAgreementAccepted: false,
    providerAgreementVersion: "1.0",
    completedSteps: [1],
    ...overrides,
  };
}

describe("Provider registration Save as draft flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    providerClientMocks.saveProviderOnboardingDraft.mockResolvedValue({
      completedSteps: [1],
      nextStep: 2,
    });
  });

  it("saves partially completed registration fields as draft on Step 2 without advancing or prompting discard", async () => {
    render(
      <ProviderOnboardingStepForm
        step={PROVIDER_ONBOARDING_STEPS[1]}
        draft={baseDraft()}
      />,
    );

    const businessNameInput = screen.getByLabelText(/Business name/i);
    fireEvent.change(businessNameInput, {
      target: {value: "Sunbeam Catering"},
    });

    fireEvent.click(screen.getByRole("button", {name: "Save as draft"}));

    await waitFor(() =>
      expect(providerClientMocks.saveProviderOnboardingDraft).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          businessName: "Sunbeam Catering",
        }),
        {saveAsDraft: true},
      ),
    );

    expect(
      await screen.findByText(
        /Saved as draft\. You can safely leave and resume your registration anytime\./i,
      ),
    ).toBeVisible();
    expect(toastMocks.success).toHaveBeenCalledWith("Saved as draft.");
    expect(routerMocks.push).not.toHaveBeenCalled();

    // After saving as draft, clicking Back navigates immediately without a discard confirmation dialog.
    fireEvent.click(screen.getByRole("button", {name: "Back"}));
    expect(
      screen.queryByRole("dialog", {name: "Discard unsaved changes?"}),
    ).not.toBeInTheDocument();
    expect(routerMocks.push).toHaveBeenCalledWith("/provider/onboarding/owner");
  });

  it("saves draft on Step 6 without registering or faking agreement acceptance", async () => {
    render(
      <ProviderOnboardingStepForm
        step={PROVIDER_ONBOARDING_STEPS[5]}
        draft={baseDraft({
          businessName: "Sunbeam Catering",
          completedSteps: [1, 2, 3, 4, 5],
        })}
        agreement={{
          code: "provider_agreement",
          name: "FEASTA Provider Agreement",
          version: "1.0",
          effectiveDate: "2026-01-01",
          sections: [{title: "Terms", paragraphs: ["Read carefully."]}],
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Save as draft"}));

    await waitFor(() =>
      expect(providerClientMocks.saveProviderOnboardingDraft).toHaveBeenCalledWith(
        6,
        expect.objectContaining({
          providerAgreementAccepted: false,
        }),
        {saveAsDraft: true},
      ),
    );
    expect(providerClientMocks.registerProviderBusiness).not.toHaveBeenCalled();
    expect(
      await screen.findByText(/Saved as draft\. Your earlier registration details/i),
    ).toBeVisible();
  });

  it("provides a Save as draft action during verification document upload and review", () => {
    render(
      <ProviderVerificationActions
        providerId="provider-1"
        verificationId="verification-1"
        canSubmit={false}
        editable
        documents={[]}
        policy={{requiredAll: ["business_permit"], requiredOneOf: []}}
        documentCatalog={[{code: "business_permit", name: "Business permit"}]}
        reviewMode={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", {name: "Save as draft"}));

    expect(toastMocks.success).toHaveBeenCalledWith(
      "Application saved as draft.",
    );
    expect(routerMocks.push).toHaveBeenCalledWith("/provider/status");
    expect(providerClientMocks.submitProviderVerification).not.toHaveBeenCalled();
  });
});
