"use client";

import {
  CheckCircle2,
  Download,
  ExternalLink,
  PauseCircle,
  RotateCcw,
  XCircle,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect, useRef, useState} from "react";
import {providerVerificationLabel} from "@/lib/admin/provider-verification/provider-verification-labels";

import {
  DetailFieldList,
} from "@/components/data/detail-field-list";
import {feastaToast} from "@/components/feedback/toast";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {
  type ProviderReviewAction,
  type ProviderTaxReviewAction,
  reviewProviderTaxProfile,
  reviewProviderVerification,
} from "@/lib/admin/provider-verification/provider-verification-client";
import type {
  ProviderVerificationReviewDetail,
} from "@/lib/admin/provider-verification/provider-verification-types";
import {
  serviceCategoryName,
  type ServiceCategoryOption,
} from "@/lib/service-categories/service-category-types";

type PendingDecision = {
  action: ProviderReviewAction;
  label: string;
  title: string;
  description: string;
  destructive: boolean;
} | null;

function ProviderVerificationReviewPanel({
  application,
  serviceCategoryOptions,
  onBusyChange,
  onUpdated,
}: {
  application: ProviderVerificationReviewDetail;
  serviceCategoryOptions: readonly ServiceCategoryOption[];
  onBusyChange?: (busy: boolean) => void;
  onUpdated?: () => Promise<void>;
}) {
  const router = useRouter();
  const [remarks, setRemarks] = useState("");
  const [pendingDecision, setPendingDecision] =
    useState<PendingDecision>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decisionKeys = useRef(new Map<ProviderReviewAction, string>());
  useEffect(() => {
    onBusyChange?.(submitting);
    return () => onBusyChange?.(false);
  }, [submitting, onBusyChange]);

  const decide = async () => {
    if (!pendingDecision || submitting) return;
    if (
      ["reject", "require_resubmission", "suspend", "restore"].includes(
        pendingDecision.action,
      ) &&
      remarks.trim().length < 10
    ) {
      setError("Enter meaningful remarks with at least 10 characters.");
      return;
    }
    setSubmitting(true);
    setError(null);
    const idempotencyKey = decisionKeys.current.get(pendingDecision.action) ??
      createDecisionKey(application.id, pendingDecision.action);
    decisionKeys.current.set(pendingDecision.action, idempotencyKey);
    try {
      const result = await reviewProviderVerification({
        verificationId: application.id,
        action: pendingDecision.action,
        remarks: remarks.trim() || undefined,
        idempotencyKey,
      });
      decisionKeys.current.delete(pendingDecision.action);
      setPendingDecision(null);
      setRemarks("");
      feastaToast.success(
        result.idempotentReplay
          ? "This decision was already saved."
          : `Provider status updated to ${providerVerificationLabel(result.status)}.`,
      );
      if (onUpdated) await onUpdated();
      else router.refresh();
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : "The review decision could not be saved.";
      setError(message);
      feastaToast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const requiresMeaningfulRemarks = pendingDecision != null &&
    ["reject", "require_resubmission", "suspend", "restore"].includes(
      pendingDecision.action,
    );
  const remarksValid = !requiresMeaningfulRemarks ||
    remarks.trim().length >= 10;
  const selectDecision = (decision: Exclude<PendingDecision, null>) => {
    if (
      ["reject", "require_resubmission", "suspend", "restore"].includes(
        decision.action,
      ) &&
      remarks.trim().length < 10
    ) {
      setError("Enter meaningful remarks with at least 10 characters.");
      return;
    }
    setError(null);
    setPendingDecision(decision);
  };

  return (
    <div className="grid w-full min-w-0 gap-4 md:grid-cols-12 md:items-start">
      <div className="grid min-w-0 gap-4 md:col-span-7">
        <section aria-labelledby="owner-heading" className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <h3 id="owner-heading" className="text-sm font-bold tracking-tight text-foreground">
            Owner profile
          </h3>
          <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Detail label="Name" value={application.owner.name} />
            <Detail label="Email" value={application.owner.email} />
            <Detail label="Phone" value={application.owner.phone} />
          </dl>
        </section>

        <section aria-labelledby="business-heading" className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <h3 id="business-heading" className="text-sm font-bold tracking-tight text-foreground">
            Business information
          </h3>
          <div className="mt-3 flex flex-wrap items-start gap-4">
            <MediaPreview
              label="Business logo"
              path={application.media.logoUrl}
              aspect="square"
            />
            <MediaPreview
              label="Cover photo"
              path={application.media.coverImageUrl}
              aspect="wide"
            />
          </div>
          <dl className="mt-4 grid grid-cols-1 gap-x-4 gap-y-3 border-t border-border/70 pt-3 sm:grid-cols-2">
            <Detail label="Business name" value={application.business.name} />
            <Detail label="Business email" value={application.business.email} />
            <Detail label="Business phone" value={application.business.phone} />
            <Detail
              label="Address"
              value={[
                application.business.address,
                application.business.city,
                application.business.province,
              ].join(", ")}
              wide
            />
            <Detail
              label="Description"
              value={application.business.description}
              wide
            />
          </dl>
        </section>

        <section aria-labelledby="operations-heading" className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <h3 id="operations-heading" className="text-sm font-bold tracking-tight text-foreground">
            Services and operations
          </h3>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            <Detail
              label="Service categories"
              value={application.operations.serviceCategories.length > 0
                ? application.operations.serviceCategories
                    .map((code) =>
                      serviceCategoryName(
                        code,
                        serviceCategoryOptions,
                      ),
                    )
                    .join(", ")
                : "Not configured"}
            />
            <Detail
              label="Event types"
              value={listLabel(application.operations.eventTypes)}
            />
            <Detail
              label="Coverage areas"
              value={listLabel(application.operations.serviceAreas)}
            />
            <Detail
              label="Max service distance"
              value={application.operations.maximumServiceDistance}
            />
            <Detail
              label="Guest capacity"
              value={application.operations.guestCapacity}
            />
            <Detail
              label="Events per day"
              value={application.operations.eventsPerDay}
            />
            <Detail label="Staff" value={application.operations.staffCount} />
            <Detail
              label="Equipment"
              value={application.operations.equipmentCount}
            />
            <Detail
              label="Operating days"
              value={listLabel(application.operations.operatingDays)}
            />
            <Detail
              label="Booking lead time"
              value={application.operations.bookingLeadTime}
            />
            <Detail
              label="Unavailable dates"
              value={listLabel(application.operations.unavailableDates)}
              wide
            />
          </dl>
        </section>

        <section aria-labelledby="documents-heading" className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="documents-heading" className="text-sm font-bold tracking-tight text-foreground">
              Verification documents
            </h3>
            <p className="text-xs text-muted-foreground">
              Submitted with this application
            </p>
          </div>
          {application.documents.length === 0 ? (
            <p className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
              No verification documents are registered.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border/70 rounded-lg border border-border/80">
              {application.documents.map((document) => (
                <li
                  key={document.id}
                  className="grid gap-2.5 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-foreground">
                        {document.title}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground/80">
                          {document.requirementKind === "one_of"
                            ? "One of the required documents"
                            : document.isRequired ? "Required" : "Optional"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="break-all">
                          {document.fileName} ({document.fileSize})
                        </span>
                      </div>
                    </div>
                    <StatusBadge status={document.status} />
                  </div>
                  {document.reviewNote ? (
                    <p className="text-xs text-destructive">
                      Review note: {document.reviewNote}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button asChild variant="secondary" size="compact" className="h-8 min-h-8 px-2.5 text-xs">
                      <a
                        href={document.viewPath}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                        View document
                      </a>
                    </Button>
                    <Button asChild variant="secondary" size="compact" className="h-8 min-h-8 px-2.5 text-xs">
                      <a href={document.downloadPath}>
                        <Download aria-hidden="true" className="size-3.5" />
                        Download
                      </a>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <details
          open={application.taxProfile?.pendingUpdate ? true : undefined}
          className="rounded-xl border border-border bg-card p-4 shadow-xs"
        >
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-bold text-foreground">
            <span>Additional business information</span>
            {application.taxProfile?.pendingUpdate ? (
              <span className="inline-flex items-center rounded-full border border-warning/30 bg-warning-subtle px-2.5 py-0.5 text-xs font-semibold text-warning">
                Tax update requested
              </span>
            ) : null}
          </summary>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Tax information is separate from provider approval.
          </p>
          <div className="mt-3">
            <TaxProfileReviewSection
              providerId={application.providerId}
              taxProfile={application.taxProfile}
              onUpdated={onUpdated}
            />
          </div>
        </details>
      </div>

      <div className="grid min-w-0 gap-4 md:col-span-5 md:sticky md:top-0">
        <section aria-labelledby="review-status-heading" className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="review-status-heading" className="text-sm font-bold tracking-tight text-foreground">
              Review status
            </h3>
            <StatusBadge status={application.status} label={providerVerificationLabel(application.status)} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            <Detail label="Submitted" value={application.submittedAt} />
            <Detail label="Last reviewed" value={application.reviewedAt} />
            <Detail
              label="Reviewer reference"
              value={application.reviewedBy ?? "Not assigned"}
            />
            <Detail
              label="Policy consent"
              value={[
                application.termsPolicyVersion
                  ? `Terms ${application.termsPolicyVersion}`
                  : "Terms version unavailable",
                application.privacyPolicyVersion
                  ? `Privacy ${application.privacyPolicyVersion}`
                  : "Privacy version unavailable",
              ].join(" · ")}
            />
          </dl>
          <ExistingRemarks application={application} />
        </section>

        <section aria-labelledby="decision-heading" className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <h3 id="decision-heading" className="text-sm font-bold tracking-tight text-foreground">
            Review decision
          </h3>
          <label htmlFor="provider-review-remarks" className="mt-3 grid gap-1.5 text-xs font-semibold text-foreground">
            Admin remarks
            <Textarea
              id="provider-review-remarks"
              rows={3}
              className="min-h-20 text-sm"
              value={remarks}
              maxLength={2000}
              disabled={submitting}
              onChange={(event) => setRemarks(event.currentTarget.value)}
              placeholder="Explain your decision. Rejection, updated documents, suspension, and restoration require at least 10 characters."
            />
          </label>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Saved in activity history and may be included in the provider notification.
          </p>
          {error ? (
            <p role="alert" className="mt-2.5 text-xs font-semibold text-destructive">
              {error}
            </p>
          ) : null}
          <DecisionActions
            status={application.status}
            draftOrigin={application.draftOrigin}
            disabled={submitting}
            hasDocuments={application.documents.length > 0}
            onSelect={selectDecision}
          />
          {requiresMeaningfulRemarks && !remarksValid ? (
            <p role="status" className="mt-2.5 text-xs text-warning">
              Enter at least 10 characters before confirming this action.
            </p>
          ) : null}
        </section>

        <section
          aria-labelledby="history-heading"
          className="rounded-xl border border-border bg-card p-4 shadow-xs"
        >
          <h3 id="history-heading" className="text-sm font-bold tracking-tight text-foreground">
            Verification history
          </h3>
          {application.history.length === 0 ? (
            <p className="mt-2.5 text-xs text-muted-foreground">
              No verification updates have been recorded yet.
            </p>
          ) : (
            <ol className="mt-3 divide-y divide-border/70">
              {application.history.map((entry) => (
                <li
                  key={entry.id}
                  className="py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{humanize(entry.eventType)}</p>
                    <time className="text-[11px] text-muted-foreground">
                      {entry.createdAt}
                    </time>
                  </div>
                  {entry.fromStatus || entry.toStatus ? (
                    <p className="mt-1 text-xs text-foreground">
                      {entry.fromStatus
                        ? humanize(entry.fromStatus)
                        : "Initial state"}
                      {" → "}
                      {entry.toStatus
                        ? humanize(entry.toStatus)
                        : "No status change"}
                    </p>
                  ) : null}
                  {entry.documentType ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Document: {humanize(entry.documentType)}
                      {entry.documentStatus
                        ? ` · ${humanize(entry.documentStatus)}`
                        : ""}
                    </p>
                  ) : null}
                  {entry.remarks ? (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-foreground">
                      Remarks: {entry.remarks}
                    </p>
                  ) : null}
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      {humanize(entry.actorRole)}
                    </span>
                    {entry.auditLogId !== "Unavailable" ? (
                      <Link
                        className="text-xs font-semibold text-primary-strong underline underline-offset-4"
                        href={`/admin/audit-logs/${entry.auditLogId}`}
                      >
                        View activity details
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <ConfirmationDialog
        open={pendingDecision != null}
        onOpenChange={(open) => {
          if (!open) setPendingDecision(null);
        }}
        title={pendingDecision?.title ?? "Confirm provider review"}
        description={pendingDecision?.description ?? ""}
        confirmLabel={pendingDecision?.label ?? "Confirm"}
        destructive={pendingDecision?.destructive}
        loading={submitting}
        onConfirm={decide}
      />
    </div>
  );
}

function TaxProfileReviewSection({
  providerId,
  taxProfile,
  onUpdated,
}: {
  providerId: string;

  taxProfile:
    ProviderVerificationReviewDetail[
      "taxProfile"
    ];

  onUpdated?: () => void;
}) {
  const router =
    useRouter();

  const [
    reason,
    setReason,
  ] =
    useState("");

  const [
    pendingAction,
    setPendingAction,
  ] =
    useState<
      ProviderTaxReviewAction | null
    >(null);

  const [
    submitting,
    setSubmitting,
  ] =
    useState(false);

  const [
    error,
    setError,
  ] =
    useState<string | null>(
      null,
    );

  if (!taxProfile) {
    return (
      <section
        aria-labelledby="tax-review-heading"
        className="rounded-card border border-border bg-card p-4 shadow-card"
      >
        <h3
          id="tax-review-heading"
          className="text-lg font-bold"
        >
          Tax profile verification
        </h3>

        <p className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
          This provider has not submitted a tax profile for administrator
          review.
        </p>

        <p className="mt-3 text-sm text-muted-foreground">
          Provider approval and tax verification remain separate decisions.
        </p>
      </section>
    );
  }

  const isPendingUpdate =
    taxProfile.verificationStatus === "verified" &&
    taxProfile.pendingUpdate != null;

  const canReview =
    taxProfile.verificationStatus === "pending" || isPendingUpdate;

  const requiresReason =
    pendingAction ===
      "reject";

  const reasonValid =
    !requiresReason ||
    reason.trim().length >= 10;

  const selectAction = (
    action:
      ProviderTaxReviewAction,
  ) => {
    if (
      action === "reject" &&
      reason.trim().length < 10
    ) {
      setError(
        "Enter a tax rejection reason with at least 10 characters.",
      );
      return;
    }

    setError(null);
    setPendingAction(action);
  };

  const decide = async () => {
    if (
      !pendingAction ||
      submitting
    ) {
      return;
    }

    if (
      pendingAction ===
        "reject" &&
      reason.trim().length < 10
    ) {
      setError(
        "Enter a tax rejection reason with at least 10 characters.",
      );
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const result =
        await reviewProviderTaxProfile(
          {
            providerId,
            action:
              pendingAction,
            reason:
              reason.trim() ||
              undefined,
          },
        );

      setPendingAction(
        null,
      );

      setReason("");

      if (isPendingUpdate || result.reviewKind === "update") {
        feastaToast.success(
          pendingAction === "verify"
            ? "Provider tax profile update approved."
            : "Provider tax profile update rejected. Verified profile kept active.",
        );
      } else {
        feastaToast.success(
          result.verificationStatus ===
            "verified"
            ? "Provider tax profile verified."
            : "Provider tax profile rejected.",
        );
      }

      router.refresh();
      onUpdated?.();
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "The tax-profile decision could not be saved.";

      setError(message);

      feastaToast.error(
        message,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="tax-review-heading"
      className="rounded-card border border-border bg-card p-4 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          id="tax-review-heading"
          className="text-lg font-bold"
        >
          Tax profile verification
        </h3>

        <StatusBadge
          status={
            taxProfile
              .verificationStatus
          }
        />
      </div>

      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Review the provider-declared tax identity independently from provider
        approval and independently from FEASTA&apos;s platform tax settings.
      </p>

      <DetailFieldList className="mt-4">
        <Detail
          label="BIR registered name"
          value={
            taxProfile
              .birRegisteredName
          }
        />

        <Detail
          label="TIN"
          value={
            taxProfile.tin
          }
        />

        <Detail
          label="Provider tax classification"
          value={
            humanize(
              taxProfile.taxType,
            )
          }
        />

        <Detail
          label="Tax profile submitted"
          value={
            taxProfile
              .submittedAt
          }
        />

        <Detail
          label="Tax profile verified"
          value={
            taxProfile
              .verifiedAt
          }
        />

        <Detail
          label="Tax profile rejected"
          value={
            taxProfile
              .rejectedAt
          }
        />
      </DetailFieldList>

      {taxProfile.pendingUpdate ? (
        <div className="mt-4 grid gap-3 rounded-lg border border-warning/40 bg-warning-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-foreground">
              Requested tax profile update
            </h4>
            <span className="text-xs font-medium text-muted-foreground">
              Requested {taxProfile.pendingUpdate.submittedAt}
            </span>
          </div>

          <p className="text-xs leading-5 text-muted-foreground">
            The currently verified tax profile above stays active until you
            approve this update. Rejecting keeps the verified profile active.
          </p>

          <DetailFieldList className="rounded-lg border border-border/70 bg-card/80 p-3">
            <Detail
              label={
                taxProfile.pendingUpdate.birRegisteredName !==
                taxProfile.birRegisteredName
                  ? "Requested BIR registered name (changed)"
                  : "Requested BIR registered name"
              }
              value={taxProfile.pendingUpdate.birRegisteredName}
            />
            <Detail
              label={
                taxProfile.pendingUpdate.tin !== taxProfile.tin
                  ? "Requested TIN (changed)"
                  : "Requested TIN"
              }
              value={taxProfile.pendingUpdate.tin}
            />
            <Detail
              label={
                taxProfile.pendingUpdate.taxType !== taxProfile.taxType
                  ? "Requested tax classification (changed)"
                  : "Requested tax classification"
              }
              value={humanize(taxProfile.pendingUpdate.taxType)}
            />
            <Detail
              label="Provider reason for update"
              value={taxProfile.pendingUpdate.reason}
            />
          </DetailFieldList>
        </div>
      ) : null}

      {!taxProfile.pendingUpdate && taxProfile.lastUpdateRejection ? (
        <p className="mt-4 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
          Last update request rejected ({taxProfile.lastUpdateRejection.rejectedAt}):{" "}
          {taxProfile.lastUpdateRejection.reason}
        </p>
      ) : null}

      {taxProfile
        .rejectionReason ? (
        <p className="mt-4 rounded-lg border border-destructive/30 bg-destructive-subtle p-3 text-sm">
          Previous tax rejection reason:{" "}
          {
            taxProfile
              .rejectionReason
          }
        </p>
      ) : null}

      <p className="mt-4 rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
        Verifying or rejecting this tax profile does not approve, reject, or
        suspend the provider account.
      </p>

      {canReview ? (
        <>
          <label
            htmlFor="provider-tax-review-reason"
            className="mt-4 grid gap-2 text-sm font-semibold"
          >
            Tax review reason
            <Textarea
              id="provider-tax-review-reason"
              value={reason}
              maxLength={1000}
              disabled={
                submitting
              }
              onChange={(
                event,
              ) =>
                setReason(
                  event
                    .currentTarget
                    .value,
                )
              }
              placeholder={
                isPendingUpdate
                  ? "Optional when approving update. Required when rejecting."
                  : "Optional for verification. Required when rejecting a tax profile."
              }
            />
          </label>

          <p className="mt-2 text-sm text-muted-foreground">
            {isPendingUpdate
              ? "Rejection requires at least 10 characters. Approval replaces the verified tax details for future bookings."
              : "Rejection requires at least 10 characters. Verification may be recorded without a note."}
          </p>

          {error ? (
            <p
              role="alert"
              className="mt-3 text-sm font-semibold text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button
              type="button"
              variant="primary"
              disabled={
                submitting
              }
              onClick={() =>
                selectAction(
                  "verify",
                )
              }
            >
              <CheckCircle2
                aria-hidden="true"
              />
              {isPendingUpdate ? "Approve Tax Update" : "Verify Tax Profile"}
            </Button>

            <Button
              type="button"
              variant="destructive"
              disabled={
                submitting
              }
              onClick={() =>
                selectAction(
                  "reject",
                )
              }
            >
              <XCircle
                aria-hidden="true"
              />
              {isPendingUpdate ? "Reject Tax Update" : "Reject Tax Profile"}
            </Button>
          </div>
        </>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          No tax-profile transition is available from this status. A verified
          provider may request an update, and a rejected provider may correct
          and resubmit from the provider workspace.
        </p>
      )}

      <ConfirmationDialog
        open={
          pendingAction != null
        }
        onOpenChange={(
          open,
        ) => {
          if (!open) {
            setPendingAction(
              null,
            );
          }
        }}
        title={
          isPendingUpdate
            ? pendingAction === "verify"
              ? "Approve this tax profile update?"
              : "Reject this tax profile update?"
            : pendingAction === "verify"
              ? "Verify this tax profile?"
              : "Reject this tax profile?"
        }
        description={
          isPendingUpdate
            ? pendingAction === "verify"
              ? "This replaces the provider's active verified tax details for future bookings. It does not change provider approval."
              : "This rejects only the requested update. The provider's currently verified tax profile remains active."
            : pendingAction === "verify"
              ? "This marks only the provider tax profile as verified. It does not approve the provider account."
              : "This marks only the provider tax profile as rejected and allows the provider to correct and resubmit it."
        }
        confirmLabel={
          isPendingUpdate
            ? pendingAction === "verify"
              ? "Approve Tax Update"
              : "Reject Tax Update"
            : pendingAction === "verify"
              ? "Verify Tax Profile"
              : "Reject Tax Profile"
        }
        destructive={
          pendingAction ===
            "reject"
        }
        loading={
          submitting
        }
        onConfirm={
          decide
        }
      />

      {requiresReason &&
      !reasonValid ? (
        <p
          role="status"
          className="mt-3 text-sm text-warning"
        >
          Enter at least 10 characters before rejecting this tax profile.
        </p>
      ) : null}
    </section>
  );
}

function DecisionActions({
  status,
  draftOrigin,
  disabled,
  hasDocuments,
  onSelect,
}: {
  status: ProviderVerificationReviewDetail["status"];
  draftOrigin?: ProviderVerificationReviewDetail["draftOrigin"];
  disabled: boolean;
  hasDocuments: boolean;
  onSelect: (decision: Exclude<PendingDecision, null>) => void;
}) {
  const actions: Exclude<PendingDecision, null>[] = status === "submitted"
    ? [{
        action: "start_review",
        label: "Start review",
        title: "Start reviewing this provider?",
        description:
          "This locks the application in under-review status until an " +
          "authorized administrator records a decision.",
        destructive: false,
      }]
    : status === "under_review"
      ? [
          {
            action: "approve",
            label: "Approve provider",
            title: "Approve this provider?",
            description:
              "Required documents will be checked before the provider can offer services on FEASTA.",
            destructive: false,
          },
          {
            action: "require_resubmission",
            label: "Request updated documents",
            title: "Request updated documents?",
            description:
              "The provider becomes inactive and may replace verification " +
              "documents. Meaningful remarks are required.",
            destructive: false,
          },
          {
            action: "reject",
            label: "Reject application",
            title: "Reject this provider?",
            description:
              "The provider remains inactive. Meaningful rejection remarks " +
              "are required.",
            destructive: true,
          },
        ]
      : status === "approved"
        ? [{
            action: "suspend",
            label: "Suspend provider",
            title: "Suspend this approved provider?",
            description:
              "The provider will immediately lose public and operational " +
              "eligibility. A meaningful reason is required.",
            destructive: true,
          }]
        : status === "suspended"
          ? [{
              action: "restore",
              label: "Restore provider",
              title: "Restore this provider?",
              description: "Restoring this provider rechecks the current verification requirements and, if valid, allows the provider to operate on FEASTA again.",
              destructive: false,
            }]
          : [];

  if (actions.length === 0) {
    const emptyMessage =
      status === "draft"
        ? draftOrigin === "onboarding"
          ? "This provider saved their registration as a draft and has not finished onboarding yet. Review actions unlock once they submit their application."
          : "This provider saved their application as a draft and has not submitted it for review yet. Review actions unlock once submitted."
        : "No review action is available for this application right now.";
    return (
      <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {actions.map((action) => (
        <Button
          key={action.action}
          size="compact"
          variant={action.destructive ? "destructive" : "primary"}
          disabled={disabled || (action.action === "approve" && !hasDocuments)}
          onClick={() => onSelect(action)}
        >
          {action.action === "approve" ? <CheckCircle2 aria-hidden="true" className="size-4" /> : null}
          {action.action === "reject" ? <XCircle aria-hidden="true" className="size-4" /> : null}
          {action.action === "require_resubmission"
            ? <RotateCcw aria-hidden="true" className="size-4" />
            : null}
          {action.action === "suspend" ? <PauseCircle aria-hidden="true" className="size-4" /> : null}
          {action.label}
        </Button>
      ))}
    </div>
  );
}

const MUTED_PLACEHOLDERS = new Set([
  "not available",
  "not configured",
  "not assigned",
  "not provided",
  "none",
]);

function Detail({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: string;
  wide?: boolean;
}) {
  const isMuted = MUTED_PLACEHOLDERS.has(value.trim().toLowerCase());
  return (
    <div className={wide ? "col-span-full min-w-0" : "min-w-0"}>
      <dt className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </dt>
      <dd
        className={
          isMuted
            ? "mt-0.5 break-words text-xs font-normal text-muted-foreground"
            : "mt-0.5 break-words text-sm font-medium text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}

function MediaPreview({
  label,
  path,
  aspect,
}: {
  label: string;
  path: string | null;
  aspect: "square" | "wide";
}) {
  return (
    <figure className="shrink-0">
      <div className={[
        "relative overflow-hidden rounded-lg border border-border bg-muted/60",
        aspect === "square" ? "size-20" : "h-20 w-36",
      ].join(" ")}>
        {path ? (
          <Image
            src={path}
            alt={label}
            fill
            unoptimized
            className="object-cover"
            sizes={aspect === "square" ? "80px" : "144px"}
          />
        ) : (
          <span className="grid size-full place-items-center p-2 text-center text-[11px] leading-tight text-muted-foreground">
            No image
          </span>
        )}
      </div>
      <figcaption className="mt-1.5 text-xs font-medium text-muted-foreground">
        {label}
      </figcaption>
    </figure>
  );
}

function ExistingRemarks({
  application,
}: {
  application: ProviderVerificationReviewDetail;
}) {
  const entries = [
    ["Remarks", application.remarks],
    ["Rejection reason", application.rejectionReason],
    ["Resubmission reason", application.resubmissionReason],
    ["Suspension reason", application.suspensionReason],
  ].filter((entry): entry is [string, string] => entry[1] != null);
  return entries.length > 0 ? (
    <dl className="mt-3 grid gap-2.5 border-t border-border/70 pt-3">
      {entries.map(([label, value]) => (
        <Detail key={label} label={label} value={value} />
      ))}
    </dl>
  ) : null;
}

function listLabel(values: readonly string[]): string {
  return values.length > 0
    ? values.map(humanize).join(", ")
    : "Not configured";
}

function humanize(value: string): string {
  if (value === "resubmission_required") return "Updated documents needed";
  return value.replaceAll("_", " ").replace(/\b\w/gu, (letter) =>
    letter.toUpperCase()
  );
}

function createDecisionKey(
  verificationId: string,
  action: ProviderReviewAction,
): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${verificationId}:${action}:${random}`;
}

export {ProviderVerificationReviewPanel};
