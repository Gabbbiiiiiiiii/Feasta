"use client";

import {
  ArrowLeft,
  BadgeCheck,
  CircleAlert,
  Clock,
  FileText,
  LockKeyhole,
  Pencil,
  RefreshCcw,
  Save,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import {
  useMemo,
  useRef,
  useState,
} from "react";
import {
  useRouter,
} from "next/navigation";

import type {
  TaxRegistrationStatus,
} from "@feasta/shared-types";

import {
  AuthStatus,
} from "@/components/auth/auth-status";
import {
  feastaToast,
} from "@/components/feedback/toast";
import {
  PageHeading,
} from "@/components/layout/page-heading";
import {
  Button,
} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Input,
} from "@/components/ui/input";
import {
  Textarea,
} from "@/components/ui/textarea";
import {
  requestProviderTaxProfileUpdate,
  submitProviderTaxProfile,
} from "@/lib/provider/tax-profile/provider-tax-profile-client";
import type {
  ProviderTaxProfile,
  ProviderTaxProfilePendingUpdate,
  ProviderTaxProfileUpdateRejection,
} from "@/lib/provider/tax-profile/provider-tax-profile-types";

type TaxForm = {
  birRegisteredName: string;
  tin: string;
  taxType:
    TaxRegistrationStatus | "";
};

type TaxFormErrors =
  Partial<
    Record<
      keyof TaxForm,
      string
    >
  >;

type TaxUpdateForm = TaxForm & {
  reason: string;
};

type TaxUpdateFormErrors =
  TaxFormErrors & {
    reason?: string;
    form?: string;
  };

export function ProviderTaxProfileClient({
  initialProfile,
}: {
  initialProfile:
    ProviderTaxProfile;
}) {
  const router =
    useRouter();

  const operation =
    useRef(false);

  const initialForm =
    useMemo(
      () =>
        formFromProfile(
          initialProfile,
        ),
      [initialProfile],
    );

  const [
    canonicalForm,
    setCanonicalForm,
  ] =
    useState(initialForm);

  const [
    form,
    setForm,
  ] =
    useState(initialForm);

  const [
    verificationStatus,
    setVerificationStatus,
  ] =
    useState(
      initialProfile
        .verificationStatus,
    );

  const [
    errors,
    setErrors,
  ] =
    useState<TaxFormErrors>(
      {},
    );

  const [
    saving,
    setSaving,
  ] =
    useState(false);

  const [
    errorMessage,
    setErrorMessage,
  ] =
    useState<
      string | null
    >(null);

  const [
    successMessage,
    setSuccessMessage,
  ] =
    useState<
      string | null
    >(null);

  const [
    pendingUpdate,
    setPendingUpdate,
  ] = useState<ProviderTaxProfilePendingUpdate | null>(
    initialProfile.pendingUpdate ?? null,
  );

  const [
    lastUpdateRejection,
    setLastUpdateRejection,
  ] = useState<ProviderTaxProfileUpdateRejection | null>(
    initialProfile.lastUpdateRejection ?? null,
  );

  const [
    updateDialogOpen,
    setUpdateDialogOpen,
  ] = useState(false);

  const [
    updateForm,
    setUpdateForm,
  ] = useState<TaxUpdateForm>(() => ({
    ...initialForm,
    reason: "",
  }));

  const [
    updateErrors,
    setUpdateErrors,
  ] = useState<TaxUpdateFormErrors>({});

  const [
    requestingUpdate,
    setRequestingUpdate,
  ] = useState(false);

  const [
    updateRequestError,
    setUpdateRequestError,
  ] = useState<string | null>(null);

  const updateOperation = useRef(false);

  const locked =
    verificationStatus ===
      "pending" ||
    verificationStatus ===
      "verified";

  const dirty =
    serializeForm(form) !==
    serializeForm(
      canonicalForm,
    );

  function updateField<
    K extends keyof TaxForm
  >(
    field: K,
    value: TaxForm[K],
  ) {
    setForm(
      (current) => ({
        ...current,
        [field]: value,
      }),
    );

    setErrors(
      (current) => ({
        ...current,
        [field]: undefined,
      }),
    );

    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function discard() {
    if (saving) {
      return;
    }

    setForm(
      canonicalForm,
    );

    setErrors({});
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function submit() {
    if (
      operation.current ||
      saving ||
      locked
    ) {
      return;
    }

    const validated =
      validateForm(form);

    setErrors(
      validated.errors,
    );

    setErrorMessage(null);
    setSuccessMessage(null);

    if (!validated.value) {
      setErrorMessage(
        "Review the highlighted tax information.",
      );
      return;
    }

    operation.current = true;
    setSaving(true);

    try {
      const result =
        await submitProviderTaxProfile(
          validated.value,
        );

      setCanonicalForm({
        birRegisteredName:
          validated.value
            .birRegisteredName,

        tin:
          validated.value.tin,

        taxType:
          validated.value.taxType,
      });

      setForm({
        birRegisteredName:
          validated.value
            .birRegisteredName,

        tin:
          validated.value.tin,

        taxType:
          validated.value.taxType,
      });

      setVerificationStatus(
        result.verificationStatus,
      );

      setErrors({});

      setSuccessMessage(
        result.changed
          ? "Tax profile submitted for administrator review."
          : "Your tax profile is already submitted.",
      );

      feastaToast.success(
        result.changed
          ? "Tax profile submitted."
          : "Tax profile is already submitted.",
      );

      router.refresh();
    } catch (error) {
      const message =
        safeErrorMessage(
          error,
          "The tax profile could not be submitted. Please try again.",
        );

      setErrorMessage(
        message,
      );

      feastaToast.error(
        message,
      );
    } finally {
      operation.current =
        false;

      setSaving(false);
    }
  }

  function openUpdateDialog() {
    if (
      verificationStatus !== "verified" ||
      pendingUpdate !== null ||
      requestingUpdate
    ) {
      return;
    }

    setUpdateForm({
      birRegisteredName: canonicalForm.birRegisteredName,
      tin: canonicalForm.tin,
      taxType: canonicalForm.taxType,
      reason: "",
    });
    setUpdateErrors({});
    setUpdateRequestError(null);
    setUpdateDialogOpen(true);
  }

  function updateRequestField<K extends keyof TaxUpdateForm>(
    field: K,
    value: TaxUpdateForm[K],
  ) {
    setUpdateForm((current) => ({
      ...current,
      [field]: value,
    }));
    setUpdateErrors((current) => ({
      ...current,
      [field]: undefined,
      form: undefined,
    }));
    setUpdateRequestError(null);
  }

  async function submitUpdateRequest() {
    if (
      updateOperation.current ||
      requestingUpdate ||
      verificationStatus !== "verified" ||
      pendingUpdate !== null
    ) {
      return;
    }

    const validated = validateForm(updateForm);
    const nextErrors: TaxUpdateFormErrors = {
      ...validated.errors,
    };

    const trimmedReason = updateForm.reason.trim();
    if (trimmedReason.length < 10) {
      nextErrors.reason =
        "Provide a reason for this tax update with at least 10 characters.";
    } else if (trimmedReason.length > 500) {
      nextErrors.reason =
        "The update reason must not exceed 500 characters.";
    }

    const canonicalTinDigits = canonicalForm.tin.replace(/\D/gu, "");
    const unchanged =
      validated.value !== null &&
      validated.value.birRegisteredName ===
        canonicalForm.birRegisteredName.trim() &&
      validated.value.tin === canonicalTinDigits &&
      validated.value.taxType === canonicalForm.taxType;

    if (unchanged) {
      nextErrors.form =
        "Change at least one tax field before requesting an update.";
    }

    setUpdateErrors(nextErrors);
    setUpdateRequestError(null);

    if (!validated.value || Object.keys(nextErrors).length > 0) {
      setUpdateRequestError(
        nextErrors.form ?? "Review the highlighted update information.",
      );
      return;
    }

    updateOperation.current = true;
    setRequestingUpdate(true);

    try {
      const result = await requestProviderTaxProfileUpdate({
        birRegisteredName: validated.value.birRegisteredName,
        tin: validated.value.tin,
        taxType: validated.value.taxType,
        reason: trimmedReason,
      });

      setPendingUpdate({
        birRegisteredName: validated.value.birRegisteredName,
        tin: validated.value.tin,
        taxType: validated.value.taxType,
        reason: trimmedReason,
        submittedAt: new Date().toISOString(),
      });
      setLastUpdateRejection(null);
      setUpdateDialogOpen(false);
      setUpdateErrors({});
      setUpdateRequestError(null);
      setErrorMessage(null);
      setSuccessMessage(
        result.changed
          ? "Tax profile update requested. Your verified tax profile stays active until approved."
          : "Your tax profile update request is already pending review.",
      );

      feastaToast.success(
        result.changed
          ? "Tax profile update requested."
          : "Tax profile update is already pending review.",
      );

      router.refresh();
    } catch (error) {
      const message = safeErrorMessage(
        error,
        "The tax profile update could not be submitted. Please try again.",
      );
      setUpdateRequestError(message);
      feastaToast.error(message);
    } finally {
      updateOperation.current = false;
      setRequestingUpdate(false);
    }
  }

  const actionLabel =
    verificationStatus ===
      "rejected"
      ? "Resubmit Tax Profile"
      : "Submit Tax Profile";

  return (
    <div className="grid min-w-0 gap-6">
      <div className="flex items-center">
        <Button asChild variant="secondary" size="compact">
          <Link href="/provider/reports?tab=payments">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to reports
          </Link>
        </Button>
      </div>
      <PageHeading
        eyebrow="Business"
        title="Tax Profile"
        description="Manage the tax identity FEASTA uses for provider-side financial records."
      />

      <section
        aria-labelledby="tax-status-title"
        className="grid gap-4 rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
      >
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            <ShieldCheck
              aria-hidden="true"
              className="size-5"
            />
          </div>

          <div className="min-w-0">
            <h2
              id="tax-status-title"
              className="text-xl font-bold"
            >
              Tax verification
            </h2>

            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Provider tax verification is separate from business registration,
              provider approval, and FEASTA&apos;s own platform tax settings.
            </p>
          </div>
        </div>

        <StatusCard
          status={
            verificationStatus
          }
          rejectionReason={
            initialProfile
              .rejectionReason
          }
        />

        {verificationStatus === "verified" && pendingUpdate ? (
          <PendingUpdateCard
            current={canonicalForm}
            pendingUpdate={pendingUpdate}
          />
        ) : null}

        {verificationStatus === "verified" &&
        !pendingUpdate &&
        lastUpdateRejection ? (
          <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive-subtle p-4">
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-destructive"
            />

            <div className="min-w-0">
              <p className="font-semibold text-foreground">
                Previous update request was not approved
              </p>

              <p className="mt-1 text-sm text-muted-foreground">
                {lastUpdateRejection.reason}
              </p>

              <p className="mt-1 text-xs text-muted-foreground">
                Your currently verified tax profile remains active. You can
                submit a corrected update request below.
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 rounded-lg border border-border bg-muted/30 p-4 text-sm leading-6 text-muted-foreground">
          <p>
            Having a TIN does not automatically mean a provider is
            VAT-registered.
          </p>

          <p>
            Being registered as a business or operating as an individual also
            does not automatically determine VAT status.
          </p>
        </div>
      </section>

      <form
        aria-label="Provider tax profile"
        aria-busy={
          saving ||
          undefined
        }
        className="grid gap-6"
        onSubmit={(
          event,
        ) => {
          event.preventDefault();
          void submit();
        }}
        noValidate
      >
        <section
          aria-labelledby="tax-information-title"
          className="grid gap-5 rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
        >
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-primary/10 p-2 text-primary">
              <FileText
                aria-hidden="true"
                className="size-5"
              />
            </div>

            <div>
              <h2
                id="tax-information-title"
                className="text-xl font-bold"
              >
                Registered tax information
              </h2>

              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Enter the information that should be reviewed for this
                provider&apos;s tax profile.
              </p>
            </div>
          </div>

          {locked ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <LockKeyhole
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                />

                <p className="text-sm leading-6 text-muted-foreground">
                  {verificationStatus === "verified"
                    ? pendingUpdate
                      ? "This verified tax profile remains active for bookings while your requested update is under administrator review."
                      : "This verified tax profile is locked while active for bookings. Request an update if your registered BIR information changes."
                    : "This tax profile is locked while an administrator reviews the submitted information."}
                </p>
              </div>

              {verificationStatus === "verified" && !pendingUpdate ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  className="shrink-0"
                  onClick={openUpdateDialog}
                >
                  <Pencil aria-hidden="true" className="size-4" />
                  Request update
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-5 md:grid-cols-2">
            <div className="grid gap-2 md:col-span-2">
              <label
                htmlFor="provider-tax-registered-name"
                className="font-semibold text-foreground"
              >
                BIR registered name
              </label>

              <Input
                id="provider-tax-registered-name"
                value={
                  form
                    .birRegisteredName
                }
                disabled={
                  saving ||
                  locked
                }
                maxLength={160}
                autoComplete="organization"
                aria-invalid={
                  errors
                    .birRegisteredName
                    ? "true"
                    : undefined
                }
                aria-describedby={
                  errors
                    .birRegisteredName
                    ? "provider-tax-registered-name-error"
                    : "provider-tax-registered-name-help"
                }
                onChange={(
                  event,
                ) =>
                  updateField(
                    "birRegisteredName",
                    event
                      .currentTarget
                      .value,
                  )
                }
              />

              {errors
                .birRegisteredName ? (
                <p
                  id="provider-tax-registered-name-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {
                    errors
                      .birRegisteredName
                  }
                </p>
              ) : (
                <p
                  id="provider-tax-registered-name-help"
                  className="text-sm text-muted-foreground"
                >
                  Use the registered name shown in the provider&apos;s BIR
                  records.
                </p>
              )}
            </div>

            <div className="grid gap-2">
              <label
                htmlFor="provider-tax-tin"
                className="font-semibold text-foreground"
              >
                TIN
              </label>

              <Input
                id="provider-tax-tin"
                value={form.tin}
                disabled={
                  saving ||
                  locked
                }
                inputMode="numeric"
                autoComplete="off"
                maxLength={24}
                aria-invalid={
                  errors.tin
                    ? "true"
                    : undefined
                }
                aria-describedby={
                  errors.tin
                    ? "provider-tax-tin-error"
                    : "provider-tax-tin-help"
                }
                onChange={(
                  event,
                ) =>
                  updateField(
                    "tin",
                    event
                      .currentTarget
                      .value,
                  )
                }
              />

              {errors.tin ? (
                <p
                  id="provider-tax-tin-error"
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {errors.tin}
                </p>
              ) : (
                <p
                  id="provider-tax-tin-help"
                  className="text-sm text-muted-foreground"
                >
                  Enter 9–15 digits. Spaces and hyphens are accepted while
                  typing.
                </p>
              )}
            </div>

            <fieldset
              disabled={
                saving ||
                locked
              }
              className="grid gap-3"
              aria-describedby="provider-tax-type-help"
            >
              <legend className="font-semibold text-foreground">
                Tax classification
              </legend>

              <label className="flex cursor-pointer gap-3 rounded-lg border border-border bg-background p-4">
                <input
                  type="radio"
                  name="providerTaxType"
                  value="non_vat"
                  checked={
                    form.taxType ===
                    "non_vat"
                  }
                  onChange={() =>
                    updateField(
                      "taxType",
                      "non_vat",
                    )
                  }
                  className="mt-1 size-4 shrink-0 accent-primary"
                />

                <span className="grid gap-1">
                  <span className="font-semibold text-foreground">
                    Non-VAT
                  </span>

                  <span className="text-sm leading-5 text-muted-foreground">
                    Use only when this provider&apos;s tax registration is
                    classified as non-VAT.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer gap-3 rounded-lg border border-border bg-background p-4">
                <input
                  type="radio"
                  name="providerTaxType"
                  value="vat_registered"
                  checked={
                    form.taxType ===
                    "vat_registered"
                  }
                  onChange={() =>
                    updateField(
                      "taxType",
                      "vat_registered",
                    )
                  }
                  className="mt-1 size-4 shrink-0 accent-primary"
                />

                <span className="grid gap-1">
                  <span className="font-semibold text-foreground">
                    VAT Registered
                  </span>

                  <span className="text-sm leading-5 text-muted-foreground">
                    Use only when the provider is actually registered under a
                    VAT classification.
                  </span>
                </span>
              </label>

              {errors.taxType ? (
                <p
                  role="alert"
                  className="text-sm text-destructive"
                >
                  {errors.taxType}
                </p>
              ) : (
                <p
                  id="provider-tax-type-help"
                  className="text-sm text-muted-foreground"
                >
                  FEASTA does not infer this choice from TIN,
                  business-registration type, or provider-verification status.
                </p>
              )}
            </fieldset>
          </div>
        </section>

        {!locked ? (
          <section
            aria-label="Tax profile save controls"
            className="sticky bottom-3 z-10 grid gap-3 rounded-card border border-border bg-card/95 p-4 shadow-card backdrop-blur sm:flex sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-bold">
                {verificationStatus ===
                "rejected"
                  ? "Correct the rejected information before resubmitting."
                  : dirty
                    ? "You have unsaved tax-profile changes."
                    : "Complete the tax profile before submission."}
              </p>

              <p className="text-sm text-muted-foreground">
                Submitted information becomes locked while it is under review.
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                disabled={
                  saving ||
                  !dirty
                }
                onClick={discard}
              >
                <RefreshCcw
                  aria-hidden="true"
                  className="size-4"
                />
                Discard changes
              </Button>

              <Button
                type="submit"
                loading={saving}
                disabled={
                  saving ||
                  (
                    verificationStatus !==
                      "rejected" &&
                    !dirty
                  )
                }
              >
                <Save
                  aria-hidden="true"
                  className="size-4"
                />
                {actionLabel}
              </Button>
            </div>
          </section>
        ) : null}

        {successMessage ? (
          <AuthStatus
            message={
              successMessage
            }
            tone="success"
          />
        ) : null}

        {errorMessage ? (
          <AuthStatus
            message={
              errorMessage
            }
            tone="error"
          />
        ) : null}
      </form>

      <Dialog
        open={updateDialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !requestingUpdate) {
            setUpdateDialogOpen(false);
          }
        }}
      >
        <DialogContent className="gap-0 overflow-y-auto rounded-card border border-border bg-card p-0 shadow-modal sm:max-w-xl">
          <form
            aria-label="Request tax profile update"
            aria-busy={requestingUpdate || undefined}
            className="grid"
            onSubmit={(event) => {
              event.preventDefault();
              void submitUpdateRequest();
            }}
            noValidate
          >
            <div className="grid gap-4 px-6 pb-5 pt-6 sm:px-7">
              <DialogHeader className="gap-1 text-left">
                <DialogTitle className="text-xl font-extrabold tracking-tight text-foreground">
                  Request tax profile update
                </DialogTitle>
                <DialogDescription className="text-sm leading-6 text-muted-foreground">
                  Submit updated BIR details for administrator review. Your
                  currently verified tax profile stays active for bookings until
                  approved.
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-4">
                <div className="grid gap-1.5">
                  <label
                    htmlFor="provider-tax-update-registered-name"
                    className="text-sm font-semibold text-foreground"
                  >
                    BIR registered name
                  </label>
                  <Input
                    id="provider-tax-update-registered-name"
                    value={updateForm.birRegisteredName}
                    disabled={requestingUpdate}
                    maxLength={160}
                    autoComplete="organization"
                    aria-invalid={
                      updateErrors.birRegisteredName ? "true" : undefined
                    }
                    onChange={(event) =>
                      updateRequestField(
                        "birRegisteredName",
                        event.currentTarget.value,
                      )
                    }
                  />
                  {updateErrors.birRegisteredName ? (
                    <p role="alert" className="text-sm text-destructive">
                      {updateErrors.birRegisteredName}
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-1.5">
                  <label
                    htmlFor="provider-tax-update-tin"
                    className="text-sm font-semibold text-foreground"
                  >
                    TIN
                  </label>
                  <Input
                    id="provider-tax-update-tin"
                    value={updateForm.tin}
                    disabled={requestingUpdate}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={24}
                    aria-invalid={updateErrors.tin ? "true" : undefined}
                    onChange={(event) =>
                      updateRequestField("tin", event.currentTarget.value)
                    }
                  />
                  {updateErrors.tin ? (
                    <p role="alert" className="text-sm text-destructive">
                      {updateErrors.tin}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Enter 9–15 digits. Spaces and hyphens are accepted while
                      typing.
                    </p>
                  )}
                </div>

                <fieldset
                  disabled={requestingUpdate}
                  className="grid gap-2.5"
                >
                  <legend className="text-sm font-semibold text-foreground">
                    Tax classification
                  </legend>

                  <label className="flex cursor-pointer gap-3 rounded-lg border border-border bg-background p-3.5">
                    <input
                      type="radio"
                      name="providerTaxUpdateType"
                      value="non_vat"
                      checked={updateForm.taxType === "non_vat"}
                      onChange={() => updateRequestField("taxType", "non_vat")}
                      className="mt-1 size-4 shrink-0 accent-primary"
                    />
                    <span className="grid gap-0.5">
                      <span className="text-sm font-semibold text-foreground">
                        Non-VAT
                      </span>
                      <span className="text-xs leading-5 text-muted-foreground">
                        Use only when this provider&apos;s tax registration is
                        classified as non-VAT.
                      </span>
                    </span>
                  </label>

                  <label className="flex cursor-pointer gap-3 rounded-lg border border-border bg-background p-3.5">
                    <input
                      type="radio"
                      name="providerTaxUpdateType"
                      value="vat_registered"
                      checked={updateForm.taxType === "vat_registered"}
                      onChange={() =>
                        updateRequestField("taxType", "vat_registered")
                      }
                      className="mt-1 size-4 shrink-0 accent-primary"
                    />
                    <span className="grid gap-0.5">
                      <span className="text-sm font-semibold text-foreground">
                        VAT Registered
                      </span>
                      <span className="text-xs leading-5 text-muted-foreground">
                        Use only when the provider is actually registered under
                        a VAT classification.
                      </span>
                    </span>
                  </label>

                  {updateErrors.taxType ? (
                    <p role="alert" className="text-sm text-destructive">
                      {updateErrors.taxType}
                    </p>
                  ) : null}
                </fieldset>

                <div className="grid gap-1.5">
                  <label
                    htmlFor="provider-tax-update-reason"
                    className="text-sm font-semibold text-foreground"
                  >
                    Reason for update
                  </label>
                  <Textarea
                    id="provider-tax-update-reason"
                    value={updateForm.reason}
                    disabled={requestingUpdate}
                    rows={3}
                    maxLength={500}
                    placeholder="e.g., Updated BIR Certificate of Registration from VAT-registered to Non-VAT."
                    aria-invalid={updateErrors.reason ? "true" : undefined}
                    onChange={(event) =>
                      updateRequestField("reason", event.currentTarget.value)
                    }
                  />
                  {updateErrors.reason ? (
                    <p role="alert" className="text-sm text-destructive">
                      {updateErrors.reason}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Explain what changed in your BIR records (at least 10
                      characters).
                    </p>
                  )}
                </div>

                {updateRequestError ? (
                  <p
                    role="alert"
                    className="text-sm font-semibold text-destructive"
                  >
                    {updateRequestError}
                  </p>
                ) : null}
              </div>
            </div>

            <DialogFooter className="border-t border-border bg-secondary/30 px-6 py-4 sm:px-7">
              <Button
                type="button"
                variant="secondary"
                size="compact"
                disabled={requestingUpdate}
                onClick={() => setUpdateDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="compact"
                loading={requestingUpdate}
                disabled={requestingUpdate}
              >
                <Save aria-hidden="true" className="size-4" />
                Submit update request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PendingUpdateCard({
  current,
  pendingUpdate,
}: {
  current: TaxForm;
  pendingUpdate: ProviderTaxProfilePendingUpdate;
}) {
  const currentTinDigits = current.tin.replace(/\D/gu, "");
  const nameChanged =
    pendingUpdate.birRegisteredName.trim() !==
    current.birRegisteredName.trim();
  const tinChanged = pendingUpdate.tin !== currentTinDigits;
  const typeChanged = pendingUpdate.taxType !== current.taxType;

  return (
    <div className="grid gap-3 rounded-lg border border-warning/30 bg-warning-subtle p-4">
      <div className="flex items-start gap-3">
        <Clock
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-warning"
        />
        <div className="min-w-0">
          <p className="font-semibold text-foreground">
            Update request pending review
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Your currently verified tax profile remains active for bookings
            until an administrator approves these requested changes.
          </p>
        </div>
      </div>

      <dl className="grid gap-2.5 rounded-lg border border-border/70 bg-card/80 p-3.5 text-sm sm:grid-cols-3">
        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <span>Requested BIR name</span>
            {nameChanged ? (
              <span className="rounded-full bg-primary-tint px-1.5 py-0.5 text-[10px] font-bold text-link">
                Changed
              </span>
            ) : null}
          </dt>
          <dd className="mt-0.5 font-semibold text-foreground">
            {pendingUpdate.birRegisteredName}
          </dd>
        </div>

        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <span>Requested TIN</span>
            {tinChanged ? (
              <span className="rounded-full bg-primary-tint px-1.5 py-0.5 text-[10px] font-bold text-link">
                Changed
              </span>
            ) : null}
          </dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
            {pendingUpdate.tin}
          </dd>
        </div>

        <div>
          <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <span>Requested classification</span>
            {typeChanged ? (
              <span className="rounded-full bg-primary-tint px-1.5 py-0.5 text-[10px] font-bold text-link">
                Changed
              </span>
            ) : null}
          </dt>
          <dd className="mt-0.5 font-semibold text-foreground">
            {formatTaxTypeLabel(pendingUpdate.taxType)}
          </dd>
        </div>

        <div className="sm:col-span-3">
          <dt className="text-xs font-semibold text-muted-foreground">
            Reason provided
          </dt>
          <dd className="mt-0.5 text-sm text-foreground">
            {pendingUpdate.reason}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function formatTaxTypeLabel(
  taxType: TaxRegistrationStatus,
): string {
  return taxType === "vat_registered" ? "VAT Registered" : "Non-VAT";
}

function StatusCard({
  status,
  rejectionReason,
}: {
  status:
    ProviderTaxProfile[
      "verificationStatus"
    ];

  rejectionReason:
    string | null;
}) {
  if (
    status === "verified"
  ) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-success/30 bg-success-subtle p-4">
        <BadgeCheck
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-success"
        />

        <div>
          <p className="font-semibold text-foreground">
            Verified
          </p>

          <p className="mt-1 text-sm text-muted-foreground">
            An administrator has verified this provider tax profile.
          </p>
        </div>
      </div>
    );
  }

  if (
    status === "pending"
  ) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning-subtle p-4">
        <ShieldCheck
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-warning"
        />

        <div>
          <p className="font-semibold text-foreground">
            Pending review
          </p>

          <p className="mt-1 text-sm text-muted-foreground">
            The submitted tax information is waiting for administrator review.
          </p>
        </div>
      </div>
    );
  }

  if (
    status === "rejected"
  ) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive-subtle p-4">
        <CircleAlert
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-destructive"
        />

        <div>
          <p className="font-semibold text-foreground">
            Correction required
          </p>

          <p className="mt-1 text-sm text-muted-foreground">
            {rejectionReason ??
              "Review and correct the tax information before resubmitting."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-4">
      <FileText
        aria-hidden="true"
        className="mt-0.5 size-5 shrink-0 text-muted-foreground"
      />

      <div>
        <p className="font-semibold text-foreground">
          Not submitted
        </p>

        <p className="mt-1 text-sm text-muted-foreground">
          Complete the provider tax information and submit it for review.
        </p>
      </div>
    </div>
  );
}

function formFromProfile(
  profile:
    ProviderTaxProfile,
): TaxForm {
  return {
    birRegisteredName:
      profile
        .birRegisteredName,

    tin:
      profile.tin,

    taxType:
      profile.taxType ??
      "",
  };
}

function serializeForm(
  value: TaxForm,
): string {
  return JSON.stringify(
    value,
  );
}

function validateForm(
  value: TaxForm,
): {
  value: {
    birRegisteredName:
      string;

    tin: string;

    taxType:
      TaxRegistrationStatus;
  } | null;

  errors:
    TaxFormErrors;
} {
  const errors:
    TaxFormErrors = {};

  const birRegisteredName =
    value
      .birRegisteredName
      .trim();

  if (
    birRegisteredName
      .length < 2 ||
    birRegisteredName
      .length > 160
  ) {
    errors
      .birRegisteredName =
      "BIR registered name must be between 2 and 160 characters.";
  }

  const tinSource =
    value.tin.trim();

  if (
    !/^[0-9\s-]+$/u.test(
      tinSource,
    )
  ) {
    errors.tin =
      "TIN may contain only digits, spaces, and hyphens.";
  }

  const tin =
    tinSource.replace(
      /\D/gu,
      "",
    );

  if (
    tin.length < 9 ||
    tin.length > 15
  ) {
    errors.tin =
      "TIN must contain between 9 and 15 digits.";
  }

  if (
    value.taxType !==
      "non_vat" &&
    value.taxType !==
      "vat_registered"
  ) {
    errors.taxType =
      "Choose Non-VAT or VAT Registered.";
  }

  if (
    Object.keys(
      errors,
    ).length > 0 ||
    (
      value.taxType !==
        "non_vat" &&
      value.taxType !==
        "vat_registered"
    )
  ) {
    return {
      value: null,
      errors,
    };
  }

  return {
    value: {
      birRegisteredName,
      tin,
      taxType:
        value.taxType,
    },
    errors,
  };
}

function safeErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (
    error instanceof Error
  ) {
    const message =
      error.message.trim();

    if (
      message.length > 0 &&
      message.length <= 240
    ) {
      return message;
    }
  }

  return fallback;
}
