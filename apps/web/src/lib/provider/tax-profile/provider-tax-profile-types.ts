import type {
  TaxRegistrationStatus,
} from "@feasta/shared-types";

export type ProviderTaxProfileVerificationStatus =
  | "pending"
  | "verified"
  | "rejected";

export type ProviderTaxProfilePendingUpdate = {
  birRegisteredName: string;
  tin: string;
  taxType: TaxRegistrationStatus;
  reason: string;
  submittedAt: string | null;
};

export type ProviderTaxProfileUpdateRejection = {
  birRegisteredName: string;
  tin: string;
  taxType: TaxRegistrationStatus;
  reason: string;
  rejectedAt: string | null;
};

export type ProviderTaxProfile = {
  providerId: string;

  birRegisteredName: string;
  tin: string;

  taxType:
    TaxRegistrationStatus | null;

  verificationStatus:
    ProviderTaxProfileVerificationStatus | null;

  submittedAt:
    string | null;

  verifiedAt:
    string | null;

  rejectedAt:
    string | null;

  rejectionReason:
    string | null;

  updatedAt:
    string | null;

  pendingUpdate?:
    ProviderTaxProfilePendingUpdate | null;

  lastUpdateRejection?:
    ProviderTaxProfileUpdateRejection | null;
};

export type SubmitProviderTaxProfileInput = {
  birRegisteredName: string;
  tin: string;
  taxType:
    TaxRegistrationStatus;
};

export type SubmitProviderTaxProfileResult = {
  providerId: string;

  verificationStatus:
    "pending" |
    "verified";

  changed: boolean;
};

export type RequestProviderTaxProfileUpdateInput = {
  birRegisteredName: string;
  tin: string;
  taxType: TaxRegistrationStatus;
  reason: string;
};

export type RequestProviderTaxProfileUpdateResult = {
  providerId: string;
  verificationStatus: "verified";
  pendingUpdate: boolean;
  changed: boolean;
};
