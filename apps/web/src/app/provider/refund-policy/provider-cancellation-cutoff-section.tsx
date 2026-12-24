"use client";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {useMemo, useState, type FormEvent} from "react";

import {
  CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
  computeCancellationCutoffDate,
  daysAndHoursToTotalHours,
  DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
  formatCancellationCutoffDuration,
  formatCancellationPolicyVersionLabel,
  hoursToDaysAndHours,
  type AdminDefaultCancellationPolicyDto,
  type ProviderCancellationPolicyDto,
  type ProviderCancellationPolicyVersionDto,
} from "@feasta/shared-types";

import {CursorPagination} from "@/components/data";
import {FormField} from "@/components/forms/form-field";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {formatPageLabel} from "@/lib/pagination";
import {
  saveProviderCancellationPolicy,
  type ProviderCancellationPolicyPayload,
} from "@/lib/provider/refund-policy/provider-refund-policy-client";
import {validateMasterRecordText} from "@/lib/validation/master-record-validation";

const VERSION_HISTORY_PAGE_SIZE = 5;

const FALLBACK_ADMIN_DEFAULT: AdminDefaultCancellationPolicyDto = {
  policyVersion: 1,
  defaultCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
  minCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
  maxCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
  guidanceNote: null,
  changeNote: null,
  changeSummary: null,
  updatedAt: null,
  updatedByLabel: null,
  isSeededFallback: true,
};

const EXAMPLE_EVENT_START = new Date("2026-12-10T06:00:00.000Z"); // Dec 10, 2026, 2:00 PM Asia/Manila

function formatManilaDateTime(date: Date): string {
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}

type ProviderVersionHistoryRow = {
  key: string;
  versionLabel: string;
  status: "current" | "superseded";
  statusLabel: string;
  cutoffDuration: string;
  changeSummary: string;
  changeNote: string | null;
  effectiveAt: string | null;
};

export function ProviderCancellationCutoffSection({
  adminDefault = FALLBACK_ADMIN_DEFAULT,
  providerPolicy = null,
  history = [],
  onSaved,
}: {
  adminDefault?: AdminDefaultCancellationPolicyDto;
  providerPolicy?: ProviderCancellationPolicyDto | null;
  history?: readonly ProviderCancellationPolicyVersionDto[];
  onSaved: (message: string) => void;
}) {
  const initialCustomHours = providerPolicy?.mode === "provider_custom" && providerPolicy.cutoffHoursBeforeEvent
    ? providerPolicy.cutoffHoursBeforeEvent
    : adminDefault.defaultCutoffHoursBeforeEvent;
  const initialParts = hoursToDaysAndHours(initialCustomHours);

  const [showCustomForm, setShowCustomForm] = useState(
    providerPolicy === null || providerPolicy.mode === "provider_custom",
  );
  const [editing, setEditing] = useState(providerPolicy === null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [days, setDays] = useState(String(initialParts.days));
  const [hours, setHours] = useState(String(initialParts.hours));
  const [customChangeNote, setCustomChangeNote] = useState("");
  const [adminDefaultChangeNote, setAdminDefaultChangeNote] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [customChangeNoteError, setCustomChangeNoteError] = useState<string | null>(null);
  const [adminChangeNoteError, setAdminChangeNoteError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingPayload, setPendingPayload] =
    useState<ProviderCancellationPolicyPayload | null>(null);
  const [saving, setSaving] = useState(false);

  const adminDefaultDuration = formatCancellationCutoffDuration(
    adminDefault.defaultCutoffHoursBeforeEvent,
  );
  const minDuration = formatCancellationCutoffDuration(adminDefault.minCutoffHoursBeforeEvent);
  const maxDuration = formatCancellationCutoffDuration(adminDefault.maxCutoffHoursBeforeEvent);

  const effectiveHours = providerPolicy?.mode === "provider_custom" && providerPolicy.cutoffHoursBeforeEvent
    ? providerPolicy.cutoffHoursBeforeEvent
    : adminDefault.defaultCutoffHoursBeforeEvent;

  const activeVersionLabel = formatCancellationPolicyVersionLabel({
    sourceKind: providerPolicy?.mode === "provider_custom" ? "provider_custom" : "admin_default",
    adminPolicyVersion: adminDefault.policyVersion,
    providerPolicyVersion: providerPolicy?.policyVersion ?? null,
  });

  const activeUpdatedAt = providerPolicy?.mode === "provider_custom"
    ? providerPolicy.effectiveAt
    : adminDefault.updatedAt ?? providerPolicy?.effectiveAt ?? null;

  const alreadyUsingAdminDefault = providerPolicy?.mode === "admin_default";

  const customOutOfRange =
    providerPolicy?.mode === "provider_custom" &&
    providerPolicy.cutoffHoursBeforeEvent !== null &&
    (providerPolicy.cutoffHoursBeforeEvent < adminDefault.minCutoffHoursBeforeEvent ||
      providerPolicy.cutoffHoursBeforeEvent > adminDefault.maxCutoffHoursBeforeEvent);

  const parsedCustomHours = useMemo(() => {
    const dRaw = days.trim();
    const hRaw = hours.trim();
    if (dRaw === "" && hRaw === "") return null;
    const d = dRaw === "" ? 0 : Number(dRaw);
    const h = hRaw === "" ? 0 : Number(hRaw);
    const total = daysAndHoursToTotalHours(d, h);
    return Number.isInteger(total) && total > 0 ? total : null;
  }, [days, hours]);

  const customUnchanged =
    providerPolicy?.mode === "provider_custom" &&
    parsedCustomHours !== null &&
    parsedCustomHours === providerPolicy.cutoffHoursBeforeEvent;

  const historyRows = useMemo<ProviderVersionHistoryRow[]>(() => {
    const rows: ProviderVersionHistoryRow[] = [];
    const linkedToAdmin = !providerPolicy || providerPolicy.mode === "admin_default";
    const latestLinkedAdminVersion =
      providerPolicy?.mode === "admin_default"
        ? (providerPolicy.linkedAdminPolicyVersion ?? null)
        : null;
    const showLiveSyncedAdminRow =
      linkedToAdmin &&
      !adminDefault.isSeededFallback &&
      (latestLinkedAdminVersion === null ||
        adminDefault.policyVersion > latestLinkedAdminVersion);

    if (showLiveSyncedAdminRow) {
      rows.push({
        key: `admin-sync-v${adminDefault.policyVersion}`,
        versionLabel: `Admin Default v${adminDefault.policyVersion}`,
        status: "current",
        statusLabel: "Current · Auto-synced",
        cutoffDuration: adminDefaultDuration,
        changeSummary:
          adminDefault.changeSummary ??
          `Automatically synced with FEASTA Admin Default v${adminDefault.policyVersion} (${adminDefaultDuration} before event).`,
        changeNote: adminDefault.changeNote ?? null,
        effectiveAt: adminDefault.updatedAt,
      });
    }

    for (const entry of history) {
      const isCurrentProviderRow = entry.status === "current" && !showLiveSyncedAdminRow;
      const versionLabel =
        entry.mode === "provider_custom"
          ? `Custom Policy v${entry.policyVersion}`
          : entry.linkedAdminPolicyVersion
            ? `Admin Default v${entry.linkedAdminPolicyVersion}`
            : "Admin Default";
      rows.push({
        key: `provider-rev-${entry.policyVersion}`,
        versionLabel,
        status: isCurrentProviderRow ? "current" : "superseded",
        statusLabel: isCurrentProviderRow
          ? entry.mode === "admin_default"
            ? "Current · Auto-synced"
            : "Current"
          : entry.status === "current" && showLiveSyncedAdminRow
            ? "Linked"
            : "Archived",
        cutoffDuration: formatCancellationCutoffDuration(entry.effectiveCutoffHoursBeforeEvent),
        changeSummary: entry.changeSummary,
        changeNote: entry.changeNote,
        effectiveAt: entry.effectiveAt,
      });
    }

    return rows;
  }, [adminDefault, adminDefaultDuration, history, providerPolicy]);

  const totalHistoryPages = Math.max(
    1,
    Math.ceil(historyRows.length / VERSION_HISTORY_PAGE_SIZE),
  );
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const visibleHistoryRows = useMemo(() => {
    const start = (safeHistoryPage - 1) * VERSION_HISTORY_PAGE_SIZE;
    return historyRows.slice(start, start + VERSION_HISTORY_PAGE_SIZE);
  }, [historyRows, safeHistoryPage]);

  function handleApplyAdminDefaultClick() {
    setSaveError(null);
    setValidationError(null);
    if (alreadyUsingAdminDefault) return;
    const noteError = validateMasterRecordText(
      adminDefaultChangeNote,
      "Change note",
      CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
    );
    setAdminChangeNoteError(noteError);
    if (noteError) return;
    const trimmedNote = adminDefaultChangeNote.trim() || null;
    setPendingPayload({
      mode: "admin_default",
      ...(trimmedNote ? {changeNote: trimmedNote} : {}),
    });
  }

  function handleCustomSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    const dRaw = days.trim();
    const hRaw = hours.trim();
    if (dRaw === "" && hRaw === "") {
      setValidationError("Enter days or hours for your cancellation cutoff.");
      return;
    }
    const d = dRaw === "" ? 0 : Number(dRaw);
    const h = hRaw === "" ? 0 : Number(hRaw);
    if (!Number.isInteger(d) || d < 0 || d > 365) {
      setValidationError("Days must be a whole number from 0 to 365.");
      return;
    }
    if (!Number.isInteger(h) || h < 0 || h > 23) {
      setValidationError("Hours must be a whole number from 0 to 23.");
      return;
    }
    const totalHours = daysAndHoursToTotalHours(d, h);
    if (
      !Number.isInteger(totalHours) ||
      totalHours < adminDefault.minCutoffHoursBeforeEvent ||
      totalHours > adminDefault.maxCutoffHoursBeforeEvent
    ) {
      setValidationError(
        `Custom cancellation cutoff must be between ${minDuration} and ${maxDuration} before the event.`,
      );
      return;
    }
    if (
      providerPolicy?.mode === "provider_custom" &&
      totalHours === providerPolicy.cutoffHoursBeforeEvent
    ) {
      setValidationError("Update the cutoff duration before saving a new custom version.");
      return;
    }
    const noteError = validateMasterRecordText(
      customChangeNote,
      "Change note",
      CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH,
    );
    setCustomChangeNoteError(noteError);
    if (noteError) return;

    setValidationError(null);
    const trimmedNote = customChangeNote.trim() || null;
    setPendingPayload({
      mode: "provider_custom",
      cutoffHoursBeforeEvent: totalHours,
      ...(trimmedNote ? {changeNote: trimmedNote} : {}),
    });
  }

  async function confirmSave() {
    if (!pendingPayload || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await saveProviderCancellationPolicy(pendingPayload);
      const message = pendingPayload.mode === "admin_default"
        ? `Admin Default v${saved.linkedAdminPolicyVersion ?? adminDefault.policyVersion} (${adminDefaultDuration} before event) applied.`
        : `Custom Policy v${saved.policyVersion} (${formatCancellationCutoffDuration(pendingPayload.cutoffHoursBeforeEvent)} before event) saved.`;
      setPendingPayload(null);
      setCustomChangeNote("");
      setAdminDefaultChangeNote("");
      setHistoryPage(1);
      setEditing(false);
      onSaved(message);
    } catch (caught) {
      setPendingPayload(null);
      const message = caught instanceof Error && caught.message
        ? caught.message
        : "We could not save your cancellation cutoff policy. Please try again.";
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="provider-cancellation-cutoff" className="grid gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="provider-cancellation-cutoff" className="text-2xl font-black tracking-tight">
            Cancellation Cutoff Policy
          </h2>
          <p className="mt-1 text-muted-foreground">
            Choose how early customers must cancel before an event starts. After this cutoff date passes, new cancellation requests are closed.
          </p>
        </div>
        {providerPolicy && !editing ? (
          <Button
            type="button"
            variant="secondary"
            size="compact"
            onClick={() => {
              setSaveError(null);
              setValidationError(null);
              setCustomChangeNoteError(null);
              setAdminChangeNoteError(null);
              setEditing(true);
              setShowCustomForm(providerPolicy.mode === "provider_custom");
            }}
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            Change Cutoff
          </Button>
        ) : null}
      </div>

      {saveError ? (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive bg-destructive-subtle p-4 text-sm text-destructive">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <p className="font-semibold">{saveError}</p>
        </div>
      ) : null}

      {providerPolicy && !editing ? (
        <div className="grid gap-4 rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge
                status="published"
                label={providerPolicy.mode === "admin_default" ? "Using Admin Default" : "Custom Policy"}
              />
              <span className="text-sm font-semibold text-foreground">
                {activeVersionLabel}
              </span>
              {activeUpdatedAt ? (
                <span className="text-xs text-muted-foreground">
                  Updated {formatManilaDateTime(new Date(activeUpdatedAt))}
                </span>
              ) : null}
            </div>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-primary-strong">
              <CalendarClock aria-hidden="true" className="size-4" />
              {formatCancellationCutoffDuration(effectiveHours)} before event
            </span>
          </div>

          <p className="text-sm text-muted-foreground">
            {providerPolicy.mode === "admin_default"
              ? `Synced with FEASTA's Admin Default v${adminDefault.policyVersion} (${adminDefaultDuration} before event). If Admin publishes a newer version, your future bookings will automatically sync to it.`
              : `Customers must cancel at least ${formatCancellationCutoffDuration(effectiveHours)} (${effectiveHours} ${effectiveHours === 1 ? "hour" : "hours"}) before the scheduled event start. Your custom policy stays independent of Admin Default updates.`}
          </p>

          <div className="rounded-lg bg-muted/60 p-3.5 text-sm">
            <span className="font-semibold text-foreground">Example: </span>
            For an event on <strong>{formatManilaDateTime(EXAMPLE_EVENT_START)}</strong>, customers can cancel until{" "}
            <strong>
              {formatManilaDateTime(computeCancellationCutoffDate(EXAMPLE_EVENT_START, effectiveHours))}
            </strong>.
          </div>

          {customOutOfRange ? (
            <div role="status" className="rounded-lg border border-warning bg-warning-subtle p-3 text-sm">
              Your saved custom cutoff is outside the current platform range ({minDuration}–{maxDuration} under Admin Default v{adminDefault.policyVersion}). It remains active until you edit it.
            </div>
          ) : null}

          {adminDefault.guidanceNote ? (
            <p className="text-xs leading-5 text-muted-foreground">
              <strong className="text-foreground">Admin guidance:</strong> {adminDefault.guidanceNote}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4">
          {!providerPolicy ? (
            <div className="rounded-xl border border-primary/20 bg-secondary/45 p-4 text-sm">
              <p className="font-bold text-primary-strong">
                Choose your cancellation cutoff policy
              </p>
              <p className="mt-1 text-muted-foreground">
                FEASTA recommends <strong>Admin Default v{adminDefault.policyVersion} ({adminDefaultDuration} before the event)</strong>. Apply it with one click, or configure your own cutoff below. Until you choose, new bookings automatically use Admin Default v{adminDefault.policyVersion}.
              </p>
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Option 1: Apply Admin Default */}
            <article className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-bold text-primary-strong">
                    <Sparkles aria-hidden="true" className="size-3.5" />
                    Recommended · Admin Default v{adminDefault.policyVersion}
                  </span>
                  {alreadyUsingAdminDefault ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                      <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      Active
                    </span>
                  ) : null}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">Apply Admin Default</h3>
                  <p className="mt-1 text-2xl font-black text-primary-strong">
                    {adminDefaultDuration} before event
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Stays automatically synced to the latest Admin Default version. Existing bookings always keep their frozen cutoff date and version.
                  </p>
                </div>
                <div className="rounded-lg bg-muted/60 p-3 text-xs leading-5 text-foreground">
                  Example: For a <strong>{formatManilaDateTime(EXAMPLE_EVENT_START)}</strong> event, cancel by{" "}
                  <strong>
                    {formatManilaDateTime(
                      computeCancellationCutoffDate(
                        EXAMPLE_EVENT_START,
                        adminDefault.defaultCutoffHoursBeforeEvent,
                      ),
                    )}
                  </strong>.
                </div>
                {adminDefault.guidanceNote ? (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {adminDefault.guidanceNote}
                  </p>
                ) : null}
                {providerPolicy?.mode === "provider_custom" ? (
                  <FormField
                    id="provider-admin-default-change-note"
                    label="Reason for switching (optional)"
                    error={adminChangeNoteError ?? undefined}
                  >
                    <Input
                      type="text"
                      value={adminDefaultChangeNote}
                      maxLength={CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH}
                      placeholder="Example: Standardizing with platform default."
                      onChange={(event) => {
                        setAdminDefaultChangeNote(event.target.value);
                        setAdminChangeNoteError(null);
                      }}
                    />
                  </FormField>
                ) : null}
              </div>

              <Button
                type="button"
                disabled={saving || alreadyUsingAdminDefault}
                onClick={handleApplyAdminDefaultClick}
              >
                {alreadyUsingAdminDefault ? "Currently Active" : "Apply Admin Default"}
              </Button>
            </article>

            {/* Option 2: Set Up Your Own Custom Cutoff */}
            <article className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
              <div className="grid gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-bold text-foreground">Set Up Your Own Cutoff</h3>
                  {providerPolicy?.mode === "provider_custom" ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                      <CheckCircle2 aria-hidden="true" className="size-3.5" />
                      Active · Custom Policy v{providerPolicy.policyVersion}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  Allowed platform range: <strong>{minDuration}</strong> to <strong>{maxDuration}</strong> before event start.
                </p>

                {showCustomForm ? (
                  <form onSubmit={handleCustomSubmit} noValidate className="grid gap-3">
                    <div className="grid grid-cols-2 gap-3">
                      <FormField id="provider-cutoff-days" label="Days" required>
                        <Input
                          type="number"
                          min={0}
                          max={365}
                          step={1}
                          inputMode="numeric"
                          value={days}
                          onChange={(event) => {
                            setDays(event.target.value);
                            setValidationError(null);
                          }}
                        />
                      </FormField>
                      <FormField id="provider-cutoff-hours" label="Hours (0–23)" required>
                        <Input
                          type="number"
                          min={0}
                          max={23}
                          step={1}
                          inputMode="numeric"
                          value={hours}
                          onChange={(event) => {
                            setHours(event.target.value);
                            setValidationError(null);
                          }}
                        />
                      </FormField>
                    </div>

                    <FormField
                      id="provider-custom-change-note"
                      label="Reason for change (optional)"
                      description="Saved in your policy version history."
                      error={customChangeNoteError ?? undefined}
                    >
                      <Input
                        type="text"
                        value={customChangeNote}
                        maxLength={CANCELLATION_POLICY_CHANGE_NOTE_MAX_LENGTH}
                        placeholder="Example: Ingredient sourcing requires 7 days notice."
                        onChange={(event) => {
                          setCustomChangeNote(event.target.value);
                          setCustomChangeNoteError(null);
                        }}
                      />
                    </FormField>

                    {validationError ? (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {validationError}
                      </p>
                    ) : null}

                    {parsedCustomHours !== null ? (
                      <div className="rounded-lg bg-muted/60 p-3 text-xs leading-5 text-foreground">
                        Preview: <strong>{formatCancellationCutoffDuration(parsedCustomHours)}</strong> before event — for{" "}
                        <strong>{formatManilaDateTime(EXAMPLE_EVENT_START)}</strong>, cancel by{" "}
                        <strong>
                          {formatManilaDateTime(
                            computeCancellationCutoffDate(EXAMPLE_EVENT_START, parsedCustomHours),
                          )}
                        </strong>.
                      </div>
                    ) : null}

                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      {providerPolicy ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="compact"
                          disabled={saving}
                          onClick={() => setEditing(false)}
                        >
                          Cancel
                        </Button>
                      ) : null}
                      <Button
                        type="submit"
                        variant="secondary"
                        disabled={saving || customUnchanged}
                      >
                        Save Custom Cutoff
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap justify-end gap-2 pt-2">
                    {providerPolicy ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="compact"
                        onClick={() => setEditing(false)}
                      >
                        Cancel
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setShowCustomForm(true)}
                    >
                      Set Up Your Own Cutoff
                    </Button>
                  </div>
                )}
              </div>
            </article>
          </div>
        </div>
      )}

      {historyRows.length > 0 ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <button
            type="button"
            aria-expanded={historyOpen}
            aria-controls="provider-cancellation-version-history"
            onClick={() => setHistoryOpen((current) => !current)}
            className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left text-sm font-bold text-foreground hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span className="inline-flex items-center gap-2">
              <History aria-hidden="true" className="size-4 text-primary" />
              Cancellation Policy Version History ({historyRows.length})
            </span>
            {historyOpen ? (
              <ChevronUp aria-hidden="true" className="size-4 text-muted-foreground" />
            ) : (
              <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
            )}
          </button>

          {historyOpen ? (
            <div
              id="provider-cancellation-version-history"
              className="border-t border-border"
            >
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-border bg-muted/35 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">Policy Version</th>
                      <th scope="col" className="px-4 py-2.5">Cutoff</th>
                      <th scope="col" className="px-4 py-2.5">Summary &amp; Note</th>
                      <th scope="col" className="px-4 py-2.5">Effective Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleHistoryRows.map((row) => (
                      <tr key={row.key} className="align-top">
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-foreground">{row.versionLabel}</span>
                            <StatusBadge
                              status={row.status === "current" ? "published" : "archived"}
                              label={row.statusLabel}
                            />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-foreground">
                          {row.cutoffDuration}
                        </td>
                        <td className="min-w-[14rem] px-4 py-3">
                          <p className="text-foreground">{row.changeSummary}</p>
                          {row.changeNote ? (
                            <p className="mt-1 text-xs text-primary-strong">
                              <span className="font-semibold">Note:</span> {row.changeNote}
                            </p>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {row.effectiveAt
                            ? formatManilaDateTime(new Date(row.effectiveAt))
                            : "Date unavailable"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-border bg-muted/15 px-4 py-3">
                <CursorPagination
                  previousCursor={safeHistoryPage > 1 ? safeHistoryPage - 1 : null}
                  nextCursor={
                    safeHistoryPage < totalHistoryPages ? safeHistoryPage + 1 : null
                  }
                  onPrevious={(previousPage) => setHistoryPage(previousPage)}
                  onNext={(nextPage) => setHistoryPage(nextPage)}
                  pageLabel={formatPageLabel(safeHistoryPage, totalHistoryPages)}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <ConfirmationDialog
        open={pendingPayload !== null}
        onOpenChange={(open) => {
          if (!open) setPendingPayload(null);
        }}
        title={
          pendingPayload?.mode === "admin_default"
            ? "Apply Admin default cancellation cutoff?"
            : "Save custom cancellation cutoff?"
        }
        description={
          pendingPayload?.mode === "admin_default"
            ? `Future bookings will allow customer cancellations until ${adminDefaultDuration} before event start under Admin Default v${adminDefault.policyVersion} (staying automatically synced with future Admin updates). Existing bookings keep their frozen cutoff date.`
            : pendingPayload?.mode === "provider_custom"
              ? `Future bookings will allow customer cancellations until ${formatCancellationCutoffDuration(pendingPayload.cutoffHoursBeforeEvent)} before event start. Existing bookings keep their frozen cutoff date.`
              : ""
        }
        cancelLabel="Cancel"
        confirmLabel={
          pendingPayload?.mode === "admin_default" ? "Apply Default" : "Save Custom Cutoff"
        }
        loadingLabel="Saving cancellation cutoff"
        loading={saving}
        onConfirm={confirmSave}
      />
    </section>
  );
}
