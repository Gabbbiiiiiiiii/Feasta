"use client";

import {useCallback, useEffect, useRef, useState} from "react";
import type {NewInactiveOccasionInput} from "@feasta/shared-types/provider-package-v2";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {Badge} from "@/components/ui/badge";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {feastaToast} from "@/components/feedback/toast";
import {listAdminOccasions, saveAdminOccasion, deleteAdminOccasion, addAdminOccasionApplicableServices, previewAdminOccasionImpact,
  inspectAdminOccasionAtomicReadiness, checkAdminOccasionActivationReadiness,
  changeAdminOccasionState,
  type AdminOccasion, type AdminOccasionCatalog, type OccasionImpact,
  type OccasionMutation, type OccasionReadiness} from "@/lib/admin/file-maintenance/admin-occasion-client";
import type {AdminServiceCategory} from "@/lib/admin/file-maintenance/admin-service-category-types";
import {
  areMasterRecordNamesSimilar,
  validateMasterRecordName,
  validateMasterRecordSpelling,
  validateMasterRecordText,
} from "@/lib/validation/master-record-validation";

const empty = (): NewInactiveOccasionInput => ({id: "", label: "", aliases: [],
  sortOrder: 0, applicableServiceCategoryCodes: []});
// Matches the backend occasion-v2-validation canonical ID contract.
const validId = (id: string) => /^[a-z][a-z0-9_]{1,63}$/.test(id);
export function generateOccasionId(name: string, items: readonly AdminOccasion[] = []) {
  const slug = name.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s_-]/g, "")
    .trim().replace(/[\s_-]+/g, "_").replace(/^_+|_+$/g, "");
  const base = validId(slug.slice(0, 64)) ? slug : slug ? `event_${slug}` : "event";
  const used = new Set(items.map((occasion) => occasion.id));
  let id = base.slice(0, 64);
  for (let index = 2; used.has(id); index++) {
    const suffix = `_${index}`;
    id = `${base.slice(0, 64 - suffix.length)}${suffix}`;
  }
  return id;
}

// Match the catalog's transactional name and alias comparison.
const normalizeOccasionName = (name: string) =>
  name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase("und");
const message = (error: unknown) => error instanceof Error ? error.message : "The request failed. Try again.";

export function OccasionManagementClient({categories, onDirtyChange}: {
  categories: AdminServiceCategory[]; onDirtyChange: (dirty: boolean) => void;
}) {
  const [catalog, setCatalog] = useState<AdminOccasionCatalog>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const sort = "name";
  const [status, setStatus] = useState("all");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editor, setEditor] = useState<"create" | AdminOccasion | null>(null);
  const [draft, setDraft] = useState(empty);
  const nameInput = useRef<HTMLInputElement>(null);
  const baseline = useRef("");
  const [reason, setReason] = useState("");
  const [reasonFieldError, setReasonFieldError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [impact, setImpact] = useState<OccasionImpact>();
  const [readinessItem, setReadinessItem] = useState<AdminOccasion>();
  const [readiness, setReadiness] = useState<OccasionReadiness>();
  const [readinessError, setReadinessError] = useState("");
  const [checkingReadiness, setCheckingReadiness] = useState(false);
  const readinessRequest = useRef(0);
  const [lifecycleReason, setLifecycleReason] = useState("");
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [lifecycleError, setLifecycleError] = useState("");
  const lifecyclePending = useRef<{signature: string; key: string} | undefined>(undefined);
  const [deleteItem, setDeleteItem] = useState<AdminOccasion>();
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deletePending = useRef<{signature: string; key: string} | undefined>(undefined);
  const [previewItem, setPreviewItem] = useState<AdminOccasion>();
  const [previewOperation, setPreviewOperation] = useState<"activate" | "deactivate" | "applicability">("activate");
  const [proposedCategories, setProposedCategories] = useState<string[]>([]);
  const pending = useRef<{signature: string; input: OccasionMutation} | undefined>(undefined);

  const load = useCallback(async () => {
    readinessRequest.current++; setReadinessItem(undefined); setReadiness(undefined);
    setLifecycleReason(""); setLifecycleError(""); lifecyclePending.current = undefined;
    setDeleteItem(undefined); setDeleteReason(""); setDeleteError(""); deletePending.current = undefined;
    setCheckingReadiness(false);
    setLoading(true); setError(""); setCatalog(undefined);
    try {setCatalog(await listAdminOccasions());} catch (e) {setError(message(e));}
    finally {setLoading(false);}
  }, []);
  useEffect(() => {
    let ignore = false;
    listAdminOccasions().then((value) => {if (!ignore) setCatalog(value);},
      (e) => {if (!ignore) setError(message(e));})
      .finally(() => {if (!ignore) setLoading(false);});
    return () => {ignore = true;};
  }, []);
  useEffect(() => {
    const hasUnsaved = dirty || !!lifecycleReason || !!deleteReason;
    onDirtyChange(hasUnsaved);
    const prevent = (event: BeforeUnloadEvent) => {event.preventDefault();};
    const guardLink = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (anchor && !window.confirm("Discard unsaved occasion changes?")) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    if (hasUnsaved) window.addEventListener("beforeunload", prevent);
    if (hasUnsaved) document.addEventListener("click", guardLink, true);
    return () => {
      window.removeEventListener("beforeunload", prevent);
      document.removeEventListener("click", guardLink, true); onDirtyChange(false);
    };
  }, [dirty, lifecycleReason, deleteReason, onDirtyChange]);

  useEffect(() => {
    if (!openMenuId) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) ||
          !target.closest("[data-occasion-menu]")) {
        setOpenMenuId(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenuId(null);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuId]);
  function open(item: "create" | AdminOccasion) {
    setConfirm(false); setDiscard(false);
    const highest = Math.max(0, ...(catalog?.items ?? []).map((o) => o.sortOrder));
    const next = item === "create" ? {...empty(), sortOrder: Math.min(Number.MAX_SAFE_INTEGER, highest + 1)} : {id: item.id, label: item.label,
      aliases: [...item.aliases], sortOrder: item.sortOrder,
      applicableServiceCategoryCodes: [...item.applicableServiceCategoryCodes]};
    baseline.current = JSON.stringify(next); setEditor(item); setDraft(next);
    setReason(""); setReasonFieldError(""); setDirty(false); setFormError(""); pending.current = undefined;
  }
  function close() {
    if (busy || confirm || discard) return;
    if (JSON.stringify(draft) !== baseline.current || reason) setDiscard(true); else resetEditor();
  }
  function resetEditor() {
    setEditor(null); setDraft(empty()); setReason(""); setReasonFieldError(""); setDirty(false); setDiscard(false);
    setConfirm(false); pending.current = undefined;
  }
  function nameExists(name: string, excludeId?: string) {
    const normalized = normalizeOccasionName(name);
    if (!normalized) return false;
    return catalog?.items.some((item) =>
      item.id !== excludeId &&
      [item.label, ...item.aliases].some((label) =>
        normalizeOccasionName(label) === normalized ||
        areMasterRecordNamesSimilar(name, label),
      ),
    );
  }
  const duplicateNameError = "This event type name (or a very similar variant) already exists. Choose another name or use the existing event type.";
  const editingOccasionId = editor && editor !== "create" ? editor.id : undefined;
  const createNameError = editor
    ? (draft.label.trim().length > 0
      ? (validateMasterRecordName(draft.label, "Event Type Name", 2, 60, {allowDigits: false, skipUnusualDoubles: true}) ??
        (nameExists(draft.label, editingOccasionId) ? duplicateNameError : null) ??
        validateMasterRecordSpelling(draft.label, "Event Type Name") ??
        "")
      : "")
    : "";
  const liveReasonError = editor && reason.trim().length > 0
    ? (validateMasterRecordText(reason, "Reason", 500, {minLength: 10}) ?? "")
    : "";
  const displayedReasonError = liveReasonError || reasonFieldError;
  const activeServiceCategoryCodes = categories
    .filter((c) => c.status === "active")
    .map((c) => c.code);
  const allActiveServicesSelected =
    activeServiceCategoryCodes.length > 0 &&
    activeServiceCategoryCodes.every((code) =>
      draft.applicableServiceCategoryCodes.includes(code),
    );
  const liveLifecycleReasonError =
    readinessItem && lifecycleReason.trim().length > 0
      ? (validateMasterRecordText(lifecycleReason, "Reason", 500, {minLength: 10}) ?? "")
      : "";
  const liveDeleteReasonError =
    deleteItem && deleteReason.trim().length > 0
      ? (validateMasterRecordText(deleteReason, "Reason", 500, {minLength: 10}) ?? "")
      : "";
  const categoryName = (code: string) => categories.find((category) => category.code === code)?.name ?? "Unknown service category";
  const originalApplicableCodes =
    editor !== null && editor !== "create"
      ? editor.applicableServiceCategoryCodes
      : [];
  const applicabilityChanged = editor !== null && editor !== "create" &&
    (draft.applicableServiceCategoryCodes.length !== originalApplicableCodes.length ||
      draft.applicableServiceCategoryCodes.some((code) => !originalApplicableCodes.includes(code)));
  function validate() {
    if (createNameError) return createNameError;
    if (editor && editor !== "create" &&
        (draft.applicableServiceCategoryCodes.length !== originalApplicableCodes.length ||
          draft.applicableServiceCategoryCodes.some((code) => !originalApplicableCodes.includes(code)))) {
      const added = draft.applicableServiceCategoryCodes
        .filter((code) => !originalApplicableCodes.includes(code));
      const removed = originalApplicableCodes
        .filter((code) => !draft.applicableServiceCategoryCodes.includes(code));
      if (editor.active || removed.length || added.length === 0) {
        return "Only adding services to inactive occasions is supported. Active occasion edits and service removals require release safeguards.";
      }
      if (draft.label !== editor.label || draft.sortOrder !== editor.sortOrder ||
          JSON.stringify(draft.aliases) !== JSON.stringify(editor.aliases)) {
        return "Save name, aliases, or sort order separately before adding services. No changes were saved.";
      }
    }
    if (!Number.isSafeInteger(draft.sortOrder)) return "Sort order must be a safe integer.";
    if (!draft.applicableServiceCategoryCodes.length || draft.applicableServiceCategoryCodes.some((code) =>
      !categories.some((c) => c.code === code && c.status === "active"))) return "Choose at least one active service category.";
    const labelError = validateMasterRecordName(draft.label, "Event Type Name", 2, 60, {allowDigits: false, skipUnusualDoubles: true});
    if (labelError) return labelError;
    if (nameExists(draft.label, editingOccasionId)) return duplicateNameError;
    const labelSpellingError = validateMasterRecordSpelling(draft.label, "Event Type Name");
    if (labelSpellingError) return labelSpellingError;
    for (const alias of draft.aliases) {
      const aliasError = validateMasterRecordName(alias, "Alias", 2, 60, {allowDigits: false, skipUnusualDoubles: true});
      if (aliasError) return aliasError;
      if (nameExists(alias, editingOccasionId)) return duplicateNameError;
      const aliasSpellingError = validateMasterRecordSpelling(alias, "Alias");
      if (aliasSpellingError) return aliasSpellingError;
    }
    const reasonError = validateMasterRecordText(reason, "Reason", 500, {minLength: 10});
    if (reasonError) return reasonError;
    return "";
  }
  async function save() {
    if (!catalog || !editor || busy) return;
    const validation = validate();
    if (validation) {setFormError(validation); setConfirm(false); return;}
    setBusy(true); setFormError("");
    const occasion = editor === "create" ? {...draft, id: generateOccasionId(draft.label, catalog.items)} : draft;
    const input: OccasionMutation = {occasion, reason,
      expectedCatalogRevision: catalog.revision,
      ...(editor === "create" ? {} : {expectedOccasionRevision: editor.revision}),
      idempotencyKey: ""};
    const signature = JSON.stringify(input);
    if (pending.current?.signature !== signature) pending.current = {signature,
      input: {...input, idempotencyKey: crypto.randomUUID()}};
    try {
      const applicabilityChanged = editor !== "create" &&
        (draft.applicableServiceCategoryCodes.length !== originalApplicableCodes.length ||
          draft.applicableServiceCategoryCodes.some((code) => !originalApplicableCodes.includes(code)));
      if (applicabilityChanged) {
        await addAdminOccasionApplicableServices({occasionId: editor.id,
          applicableServiceCategoryCodes: draft.applicableServiceCategoryCodes,
          expectedCatalogRevision: catalog.revision,
          expectedOccasionRevision: editor.revision,
          reason, idempotencyKey: pending.current.input.idempotencyKey});
      } else {
        await saveAdminOccasion(pending.current.input, editor === "create");
      }
      resetEditor(); await load();
    } catch (e) {setFormError(message(e)); setConfirm(false);}
    finally {setBusy(false);}
  }
  async function preview() {
    if (!previewItem || !catalog) return;
    setBusy(true); setFormError(""); setImpact(undefined);
    try {setImpact(await previewAdminOccasionImpact({occasionId: previewItem.id,
      expectedOccasionRevision: previewItem.revision, expectedCatalogRevision: catalog.revision,
      operation: previewOperation, ...(previewOperation === "applicability" ?
        {applicableServiceCategoryCodes: proposedCategories} : {})}));}
    catch (e) {setFormError(message(e));} finally {setBusy(false);}
  }
  async function checkReadiness(item: AdminOccasion) {
    if (!catalog) return;
    const requestId = ++readinessRequest.current;
    setReadinessItem(item); setReadiness(undefined); setReadinessError("");
    setLifecycleReason(""); setLifecycleError(""); lifecyclePending.current = undefined;
    setCheckingReadiness(true);
    try {
      let result: OccasionReadiness;
      try {
        result = await inspectAdminOccasionAtomicReadiness({
          action: item.active ? "deactivate" : "activate",
          occasionId: item.id,
          expectedOccasionRevision: item.revision,
          expectedCatalogRevision: catalog.revision,
        });
      } catch (atomicError) {
        // Never hide authorization, validation or server failures.
        // Legacy readiness is advisory, never permission to activate.
        const errorCode = atomicError &&
          typeof atomicError === "object" &&
          "code" in atomicError ?
          (atomicError as {code?: unknown}).code : null;

        const endpointMissing =
          errorCode === "functions/not-found" ||
          errorCode === "functions/unimplemented";

        if (item.active || !endpointMissing) {
          throw atomicError;
        }

        const legacy = await checkAdminOccasionActivationReadiness({
          occasionId: item.id,
          expectedOccasionRevision: item.revision,
          expectedCatalogRevision: catalog.revision,
        });
        result = {...legacy, status: "BLOCKED", lifecycleAvailable: false};
      }
      if (requestId === readinessRequest.current) setReadiness(result);
    } catch (error) {
      if (requestId === readinessRequest.current) setReadinessError(message(error));
    } finally {
      if (requestId === readinessRequest.current) setCheckingReadiness(false);
    }
  }
  function closeLifecycle() {
    if (lifecycleBusy) return;
    readinessRequest.current++;
    setReadinessItem(undefined);
    setReadiness(undefined);
    setCheckingReadiness(false);
    setLifecycleReason("");
    setLifecycleError("");
    setReadinessError("");
    lifecyclePending.current = undefined;
  }
  async function executeLifecycle() {
    if (!catalog || !readinessItem || !readiness?.lifecycleAvailable ||
        readiness.status !== "ELIGIBLE_FOR_TRANSACTION" || lifecycleBusy) return;
    const text = lifecycleReason.trim();
    const textError = validateMasterRecordText(text, "Reason", 500, {minLength: 10});
    if (textError) {
      setLifecycleError(textError);
      return;
    }
    const action = readinessItem.active ? "deactivate" : "activate";
    const input = {occasionId: readinessItem.id,
      expectedOccasionRevision: readinessItem.revision,
      expectedCatalogRevision: catalog.revision, reason: text};
    const signature = JSON.stringify({action, ...input});
    if (lifecyclePending.current?.signature !== signature) {
      lifecyclePending.current = {signature, key: crypto.randomUUID()};
    }
    setLifecycleBusy(true); setLifecycleError("");
    try {
      await changeAdminOccasionState(action, {
        ...input, idempotencyKey: lifecyclePending.current.key,
      });
      setReadinessItem(undefined);
      setReadiness(undefined); setLifecycleReason("");
      lifecyclePending.current = undefined;
      await load();
    } catch (error) {
      setLifecycleError(message(error));
    } finally {setLifecycleBusy(false);}
  }
  function openDelete(item: AdminOccasion) {
    if (item.active) return;
    setDeleteItem(item);
    setDeleteReason("");
    setDeleteError("");
    deletePending.current = undefined;
  }
  function closeDelete() {
    if (deleteBusy) return;
    setDeleteItem(undefined);
    setDeleteReason("");
    setDeleteError("");
    deletePending.current = undefined;
  }
  async function executeDelete() {
    if (!catalog || !deleteItem || deleteItem.active || deleteBusy) return;
    const text = deleteReason.trim();
    const textError = validateMasterRecordText(text, "Reason", 500, {minLength: 10});
    if (textError) {
      setDeleteError(textError);
      return;
    }
    const input = {
      occasionId: deleteItem.id,
      expectedOccasionRevision: deleteItem.revision,
      expectedCatalogRevision: catalog.revision,
      reason: text,
    };
    const signature = JSON.stringify(input);
    if (deletePending.current?.signature !== signature) {
      deletePending.current = {signature, key: crypto.randomUUID()};
    }
    const deletedLabel = deleteItem.label;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await deleteAdminOccasion({
        ...input,
        idempotencyKey: deletePending.current.key,
      });
      setDeleteItem(undefined);
      setDeleteReason("");
      deletePending.current = undefined;
      feastaToast.success(`Deleted "${deletedLabel}".`);
      await load();
    } catch (error) {
      setDeleteError(message(error));
    } finally {
      setDeleteBusy(false);
    }
  }
  const items = (catalog?.items ?? []).filter((o) =>
    `${o.id} ${o.label} ${o.aliases.join(" ")}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()) &&
    (status === "all" || o.active === (status === "active")))
    .sort((a, b) => sort === "name" ? a.label.localeCompare(b.label) :
      a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const lifecycleEligible = !!readiness?.lifecycleAvailable &&
    readiness.status === "ELIGIBLE_FOR_TRANSACTION";
  const lifecycleAction = readinessItem?.active ? "deactivate" : "activate";
  const blockedChecks = readiness?.checks.filter((check) => check.status === "BLOCKED") ?? [];
  return <section className="grid gap-5" aria-label="Event Types / Occasions">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">Event Types / Occasions</h2>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!catalog || loading || busy} onClick={() => open("create")}>Add Occasion</Button>
      </div>
    </div>

    {error && <div role="alert">{error} <Button variant="secondary" onClick={() => void load()}>Retry catalog</Button></div>}
    {loading ? <div
  role="status"
  aria-label="Loading occasions"
  aria-busy="true"
  className="grid gap-3"
>
  {Array.from({length: 6}, (_, index) => (
    <div
      key={`occasion-skeleton-${index}`}
      data-testid="occasion-skeleton"
      aria-hidden="true"
      className="rounded-[20px] border border-border bg-card px-4 py-4 sm:px-5"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-5 w-32 animate-pulse rounded-md bg-muted" />
            <div className="h-6 w-20 animate-pulse rounded-full bg-muted" />
          </div>
          <div className="h-3.5 w-48 max-w-full animate-pulse rounded bg-muted" />
          <div className="h-3.5 w-64 max-w-full animate-pulse rounded bg-muted" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="h-10 w-20 animate-pulse rounded-full bg-muted" />
          <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
        </div>
      </div>
    </div>
  ))}
  <span className="sr-only">Loading event types and occasions</span>
</div> : catalog && <>
      <div className="grid gap-3 sm:grid-cols-3" aria-label="Occasion overview">
        {[
          {label: "Total occasions", value: catalog.items.length},
          {label: "Active", value: catalog.items.filter((o) => o.active).length},
          {label: "Inactive", value: catalog.items.filter((o) => !o.active).length},
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          aria-label="Search occasions"
          placeholder="Search event types"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          aria-label="Occasion status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" role="status">
          Showing {items.length} of {catalog.items.length} occasions
        </p>
      </div>

      {!items.length && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          No occasions match this view.
        </p>
      )}

      <div className="grid gap-2" aria-label="Occasion list">
        {items.map((o) => (
          <article
            key={o.id}
            className={`relative flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 ${
              openMenuId === o.id ? "z-40" : "z-0"
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{o.label}</h3>
                <Badge>{o.active ? "Active" : "Inactive"}</Badge>
              </div>
              <p className="mt-1 break-words text-xs text-muted-foreground">
                {o.applicableServiceCategoryCodes.map(categoryName).join(", ") || "No service categories"}
              </p>
              {o.aliases.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Aliases: {o.aliases.join(", ")}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">

              <Button
                type="button"
                variant="secondary"
                className="h-10 min-h-10 gap-2 rounded-full px-4 text-sm"
                disabled={busy || lifecycleBusy || deleteBusy}
                onClick={() => {
                  setOpenMenuId(null);
                  open(o);
                }}
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
                Edit
              </Button>
              <div className="relative shrink-0" data-occasion-menu>
                <button
                  type="button"
                  aria-label={`More actions for ${o.label}`}
                  aria-expanded={openMenuId === o.id}
                  aria-controls={`occasion-actions-${o.id}`}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border bg-background text-lg transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2"
                  onClick={() => setOpenMenuId(
                    openMenuId === o.id ? null : o.id
                  )}
                >
                  <span aria-hidden="true">⋯</span>
                </button>

                {openMenuId === o.id && (
                  <div
                    id={`occasion-actions-${o.id}`}
                    role="group"
                    aria-label={`Actions for ${o.label}`}
                    className="absolute right-0 top-full z-50 mt-2 grid w-64 max-w-[calc(100vw-3rem)] gap-1 rounded-xl border bg-popover p-2 shadow-lg"
                  >

                    <Button
                      variant="secondary"
                      disabled={busy || checkingReadiness || lifecycleBusy || deleteBusy}
                      onClick={() => {
                        setOpenMenuId(null);
                        void checkReadiness(o);
                      }}
                    >
                      {o.active ? "Deactivate" : "Activate"} {o.label}
                    </Button>
                    {!o.active && (
                      <Button
                        variant="destructive"
                        disabled={busy || checkingReadiness || lifecycleBusy || deleteBusy}
                        onClick={() => {
                          setOpenMenuId(null);
                          openDelete(o);
                        }}
                      >
                        Delete {o.label}
                      </Button>
                    )}


                  </div>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>}
    <ConfirmationDialog
      open={!!readinessItem}
      stopEscapePropagation
      onOpenChange={(open) => {if (!open) closeLifecycle();}}
      title={`${readinessItem?.active ? "Deactivate" : "Activate"} Event Type: ${readinessItem?.label ?? ""}`}
      description={readinessItem?.active
        ? "This event type will become unavailable for new bookings. Existing bookings and payments remain unchanged. Provider content is not automatically withdrawn."
        : "This event type will become active. Existing provider content will not be automatically published or withdrawn."}
      confirmLabel={readinessItem?.active ? "Deactivate occasion" : "Activate occasion"}
      confirmDisabled={
        checkingReadiness ||
        !!readinessError ||
        !lifecycleEligible ||
        !!liveLifecycleReasonError ||
        lifecycleReason.trim().length < 10
      }
      loading={lifecycleBusy}
      error={lifecycleError || null}
      onConfirm={() => void executeLifecycle()}
    >
      {checkingReadiness ? (
        <p role="status" className="text-sm text-muted-foreground">
          Checking event type availability…
        </p>
      ) : null}
      {readinessError ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive-subtle p-3 text-sm">
          <p className="font-medium text-destructive">{readinessError}</p>
          <p className="mt-1 text-destructive">
            Readiness could not be verified. No change was made.
          </p>
        </div>
      ) : null}
      {readiness && !lifecycleEligible ? (
        <div role="alert" className="rounded-lg border p-3 text-sm">
          <p className="font-semibold">
            {lifecycleAction === "deactivate"
              ? "Deactivation is not available yet"
              : "Activation is not available yet"}
          </p>
          {blockedChecks.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {blockedChecks.map((check) => (
                <li key={check.code}>{check.message}</li>
              ))}
            </ul>
          ) : (readiness.blockers?.length ?? 0) > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {readiness.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-muted-foreground">
              {lifecycleAction === "deactivate"
                ? "Safety verification is incomplete."
                : "The server has not confirmed activation readiness or provided a specific blocking reason. No change has been made."}
            </p>
          )}
        </div>
      ) : null}
      {lifecycleEligible ? (
        <div className="grid gap-1 text-sm">
          <label className="grid gap-1">
            <span>{readinessItem?.active ? "Reason for deactivation" : "Reason for activation"}</span>
            <Input
              aria-label="Lifecycle reason"
              aria-invalid={Boolean(liveLifecycleReasonError) || undefined}
              disabled={lifecycleBusy}
              value={lifecycleReason}
              minLength={10}
              maxLength={500}
              onChange={(e) => {
                setLifecycleReason(e.target.value);
                setLifecycleError("");
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            {lifecycleReason.trim().length}/500 characters (minimum 10).
          </p>
          {liveLifecycleReasonError ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {liveLifecycleReasonError}
            </p>
          ) : null}
        </div>
      ) : null}
    </ConfirmationDialog>
    <ConfirmationDialog
      open={!!deleteItem}
      stopEscapePropagation
      destructive
      onOpenChange={(open) => {if (!open) closeDelete();}}
      title={`Delete Event Type: ${deleteItem?.label ?? ""}`}
      description={`Permanently delete “${deleteItem?.label ?? ""}”? Only inactive event types that are not referenced by any bookings or packages can be deleted. This action cannot be undone.`}
      confirmLabel="Delete occasion"
      confirmDisabled={
        deleteBusy ||
        !!liveDeleteReasonError ||
        deleteReason.trim().length < 10
      }
      loading={deleteBusy}
      error={deleteError || null}
      onConfirm={() => void executeDelete()}
    >
      <div className="grid gap-1 text-sm">
        <label className="grid gap-1">
          <span>Reason for deletion</span>
          <Input
            aria-label="Reason for deletion"
            aria-invalid={Boolean(liveDeleteReasonError) || undefined}
            disabled={deleteBusy}
            placeholder="Explain why this inactive occasion should be deleted."
            value={deleteReason}
            minLength={10}
            maxLength={500}
            onChange={(e) => {
              setDeleteReason(e.target.value);
              setDeleteError("");
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          {deleteReason.trim().length}/500 characters (minimum 10).
        </p>
        {liveDeleteReasonError ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {liveDeleteReasonError}
          </p>
        ) : null}
      </div>
    </ConfirmationDialog>
    <Dialog open={!!editor} onOpenChange={(open) => {if (!open) close();}}><DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 [&>button]:z-10"
      onEscapeKeyDown={(e) => {if (busy || confirm || discard) e.preventDefault();}}
      onInteractOutside={(e) => {if (busy || confirm || discard) e.preventDefault();}}>
      <DialogHeader className="shrink-0 border-b p-5 pr-16"><DialogTitle>{editor === "create" ? "Add Occasion" : "Edit Occasion"}</DialogTitle><DialogDescription>Permanent IDs cannot be changed. New occasions are approved and inactive.</DialogDescription></DialogHeader>
      <form
        noValidate
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          const currentReasonError =
            validateMasterRecordText(reason, "Reason", 500, {minLength: 10}) ?? "";
          setReasonFieldError(currentReasonError);
          const validation = validate();
          setFormError(validation);
          if (!validation && !currentReasonError) setConfirm(true);
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <fieldset disabled={busy} className="grid gap-4">
          <div className="grid gap-1">
            <label className="grid gap-1">
              <span>Event Type Name</span>
              <Input
                ref={nameInput}
                required
                minLength={2}
                maxLength={60}
                aria-invalid={Boolean(createNameError) || undefined}
                aria-describedby="occasion-name-description"
                placeholder="e.g., Birthday, Wedding, Graduation"
                value={draft.label}
                onChange={(e) => {setDraft({...draft, label: e.target.value}); setFormError(""); setDirty(true);}}
              />
            </label>
            <p id="occasion-name-description" className="text-xs text-muted-foreground">
              {draft.label.trim().length}/60 characters. Letters only (no numbers); basic punctuation (&amp;, -, /, &apos;, (, ), ,) allowed.
            </p>
            {createNameError && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {createNameError}
              </p>
            )}
          </div>
          <fieldset disabled={busy} className="grid gap-2">
            <legend>Applicable Services</legend>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                Choose which services this event type applies to.
              </p>
              {activeServiceCategoryCodes.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  disabled={busy}
                  onClick={() => {
                    setFormError("");
                    setDraft((current) => ({
                      ...current,
                      applicableServiceCategoryCodes: allActiveServicesSelected
                        ? current.applicableServiceCategoryCodes.filter(
                            (code) => !activeServiceCategoryCodes.includes(code),
                          )
                        : [
                            ...new Set([
                              ...current.applicableServiceCategoryCodes,
                              ...activeServiceCategoryCodes,
                            ]),
                          ],
                    }));
                    setDirty(true);
                  }}
                >
                  {allActiveServicesSelected ? "Unselect all" : "Select all"}
                </Button>
              )}
            </div>
            {categories.filter((c) => c.status === "active" || (editor !== "create" && draft.applicableServiceCategoryCodes.includes(c.code))).map((c) => <label key={c.code} className="flex items-center gap-2"><input type="checkbox" checked={draft.applicableServiceCategoryCodes.includes(c.code)} disabled={c.status !== "active" || busy} onChange={(e) => {setFormError(""); setDraft({...draft, applicableServiceCategoryCodes: e.target.checked ? [...draft.applicableServiceCategoryCodes, c.code] : draft.applicableServiceCategoryCodes.filter((v) => v !== c.code)}); setDirty(true);}} />{c.name}{c.status !== "active" ? " (inactive)" : ""}</label>)}
          </fieldset>
          {editor !== "create" && <div className="grid gap-1 text-sm" aria-live="polite">
  <p className="text-muted-foreground">
    Adding services to an inactive occasion can be saved after server validation.
    Removing services or changing an active occasion requires separate release safeguards.
  </p>
  <p>
    Added: {draft.applicableServiceCategoryCodes
      .filter((code) => !originalApplicableCodes.includes(code))
      .map(categoryName)
      .join(", ") || "None"}
  </p>
  <p>
    Removed: {originalApplicableCodes
      .filter((code) => !draft.applicableServiceCategoryCodes.includes(code))
      .map(categoryName)
      .join(", ") || "None"}
  </p>
</div>}
          <div className="grid gap-1">
            <label className="grid gap-1">
              <span>{editor === "create" ? "Reason for adding" : "Reason for change"}</span>
              <Input
                placeholder={editor === "create" ? "Explain why this occasion should be added to FEASTA." : "Explain the change."}
                required
                minLength={10}
                maxLength={500}
                aria-invalid={Boolean(displayedReasonError) || undefined}
                aria-describedby="occasion-reason-description"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setReasonFieldError("");
                  setFormError("");
                  setDirty(true);
                }}
              />
            </label>
            <p id="occasion-reason-description" className="text-xs text-muted-foreground">
              {reason.trim().length}/500 characters (minimum 10). Provide a clear administrative reason.
            </p>
            {displayedReasonError && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {displayedReasonError}
              </p>
            )}
          </div>
        </fieldset>
        {formError && formError !== createNameError && formError !== displayedReasonError && (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {formError}
          </p>
        )}
        </div><div className="flex shrink-0 justify-end gap-2 border-t bg-card p-4"><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" disabled={busy}>{editor === "create" ? "Review Occasion" : "Review changes"}</Button></div>
      </form>
    <ConfirmationDialog open={confirm} stopEscapePropagation onCloseAutoFocus={(e) => {e.preventDefault(); nameInput.current?.focus();}} onOpenChange={setConfirm} title={applicabilityChanged ? "Add applicable services?" : "Save occasion metadata?"} description={applicabilityChanged ?
      `Add ${draft.applicableServiceCategoryCodes.filter((code) => !originalApplicableCodes.includes(code))
        .map(categoryName).join(", ")} to ${draft.label}. The occasion stays inactive. Reason: ${reason}` :
      editor === "create"
        ? `Save “${draft.label}” as a new occasion? It will stay inactive until you activate it.`
        : `Save changes to “${draft.label}”? Publication status and eligibility stay unchanged.`} confirmLabel="Save occasion" loading={busy} onConfirm={save} />
    <ConfirmationDialog open={discard} stopEscapePropagation onCloseAutoFocus={(e) => {e.preventDefault(); nameInput.current?.focus();}} cancelLabel="Keep Editing" onOpenChange={setDiscard} title="Discard unsaved changes?" description="Your occasion edits have not been saved." confirmLabel="Discard Changes" onConfirm={resetEditor} />
    </DialogContent></Dialog>
    <Dialog open={!!previewItem} onOpenChange={(open) => {if (!open && !busy) setPreviewItem(undefined);}}><DialogContent>
      <DialogHeader><DialogTitle>Impact preview: {previewItem?.label}</DialogTitle><DialogDescription>Read-only analysis. Lifecycle operations are unavailable.</DialogDescription></DialogHeader>
      <Select aria-label="Proposed operation" disabled={busy} value={previewOperation} onChange={(e) => {setPreviewOperation(e.target.value as typeof previewOperation); setImpact(undefined);}}><option value="activate">Activate</option><option value="deactivate">Deactivate</option><option value="applicability">Change applicability</option></Select>
      {previewOperation === "applicability" && <fieldset disabled={busy} className="grid gap-2"><legend>Proposed service categories</legend>{categories.filter((c) => c.status === "active").map((c) => <label key={c.code}><input type="checkbox" checked={proposedCategories.includes(c.code)} onChange={(e) => {setProposedCategories(e.target.checked ? [...proposedCategories, c.code] : proposedCategories.filter((v) => v !== c.code)); setImpact(undefined);}} /> {c.name}</label>)}</fieldset>}
      <Button disabled={busy} onClick={() => void preview()}>{busy ? "Inspecting…" : "Inspect impact"}</Button>
      {formError && <p role="alert">{formError}</p>}
      {impact && <div className="grid gap-3" role="status"><p>Catalog revision {impact.catalogRevision} · Occasion revision {impact.occasionRevision}</p>{impact.usage.map((u) => <p key={u.collection}>{u.collection}: {u.potentialReferences} potential references in {u.scanned} scanned records{u.truncated ? " (scan truncated)" : ""}</p>)}{impact.mappings.map((m) => <p key={m.code}>{categoryName(m.code)}: {m.valid ? "Active category" : "Invalid or inactive category"}</p>)}{impact.blockers.map((b) => <p key={b}>{b}</p>)}<p className="text-sm">{impact.disclaimer}</p></div>}
      <Button disabled>Apply lifecycle change — unavailable</Button>
    </DialogContent></Dialog>
  </section>;
}
