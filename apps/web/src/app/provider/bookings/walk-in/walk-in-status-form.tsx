"use client";

import {startTransition, useActionState, useId, useState} from "react";
import {Check} from "lucide-react";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {Button} from "@/components/ui/button";
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {saveWalkIn, type WalkInActionState} from "./actions";

export function WalkInStatusForm({id}: {id: string}) {
  const [open, setOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const reasonId = useId();
  const [completed, complete, completing] = useActionState(async (previous: WalkInActionState, form: FormData) => {
    const result = await saveWalkIn(previous, form);
    if (result.message) setCompleteOpen(false);
    return result;
  }, {});
  const [cancelled, cancel, cancelling] = useActionState(async (previous: WalkInActionState, form: FormData) => {
    const result = await saveWalkIn(previous, form);
    if (result.message) setOpen(false);
    return result;
  }, {});
  return (
    <div data-print-hidden="" className="border-t border-border pt-5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Dialog open={open} onOpenChange={(next) => {
          if (cancelling) return;
          setOpen(next);
          if (!next) {
            setReason("");
            setReasonError(false);
          }
        }}>
          <DialogTrigger asChild>
            <Button variant="secondary" size="compact"
              className="border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15"
              disabled={completing}>Cancel Booking</Button>
          </DialogTrigger>
          <DialogContent showCloseButton={!cancelling} onEscapeKeyDown={(event) => {if (cancelling) event.preventDefault();}}
            onInteractOutside={(event) => {if (cancelling) event.preventDefault();}}>
            <DialogHeader>
              <DialogTitle>Cancel booking?</DialogTitle>
              <DialogDescription>This will cancel the walk-in booking and release its slot on the event date.</DialogDescription>
            </DialogHeader>
            <form action={cancel} className="grid gap-5" noValidate onSubmit={(event) => {
              if (reason.trim()) return;
              event.preventDefault();
              setReasonError(true);
              event.currentTarget.querySelector("textarea")?.focus();
            }}>
              <input type="hidden" name="reference" value={id} />
              <input type="hidden" name="action" value="cancelled" />
              <div className="grid gap-1.5">
                <label htmlFor={reasonId} className="text-sm font-semibold">Cancellation reason</label>
                <textarea id={reasonId} name="cancellation reason" rows={3} maxLength={500} required
                  aria-invalid={reasonError || undefined} aria-describedby={reasonError ? `${reasonId}-error` : undefined}
                  value={reason} disabled={cancelling} onChange={(event) => {
                    setReason(event.target.value);
                    if (event.target.value.trim()) setReasonError(false);
                  }}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2" />
                {reasonError && <p id={`${reasonId}-error`} className="text-sm text-destructive">Enter a cancellation reason.</p>}
                {cancelled.error && <p role="alert" className="text-sm text-destructive">{cancelled.error}</p>}
              </div>
              <DialogFooter>
                <DialogClose asChild><Button variant="secondary" size="compact" disabled={cancelling}>Keep booking</Button></DialogClose>
                <Button type="submit" variant="destructive" size="compact" loading={cancelling} loadingLabel="Cancelling…">
                  Confirm cancellation
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
        <Button
          type="button"
          size="compact"
          loading={completing}
          loadingLabel="Completing…"
          disabled={cancelling}
          onClick={() => setCompleteOpen(true)}
        >
          <Check aria-hidden="true" className="size-4" /> Mark as Completed
        </Button>
        <ConfirmationDialog
          open={completeOpen}
          onOpenChange={(next) => {
            if (!completing) setCompleteOpen(next);
          }}
          title="Mark booking as completed?"
          description="This will mark the walk-in booking as completed."
          confirmLabel="Mark as completed"
          cancelLabel="Cancel"
          loading={completing}
          loadingLabel="Completing…"
          error={completed.error ?? null}
          onConfirm={() => {
            startTransition(() => {
              const form = new FormData();
              form.set("reference", id);
              form.set("action", "completed");
              complete(form);
            });
          }}
        />
      </div>
      {(completed.error || completed.message || cancelled.message) && <p role="status" className="mt-2 text-sm">
        {completed.error ?? completed.message ?? cancelled.message}
      </p>}
    </div>
  );
}
