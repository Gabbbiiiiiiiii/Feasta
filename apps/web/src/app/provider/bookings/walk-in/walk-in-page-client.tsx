"use client";

import {Plus} from "lucide-react";
import {usePathname, useRouter} from "next/navigation";
import {useEffect, useState, type ReactNode} from "react";

import {DetailDrawer} from "@/components/data";
import {CopyTextButton} from "@/components/shared/copy-text-button";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {WalkInOffer} from "@/lib/provider/bookings/walk-in-booking-service";
import {
  printBookingSheet,
  type PrintableBookingSheet,
} from "@/lib/provider/print-booking-sheet";

import {WalkInForm, type WalkInOccasionOption} from "./walk-in-form";

type WalkInDetailMeta = {
  reference: string;
  status: string;
  recordedLabel: string | null;
};

type WalkInPageClientProps = {
  children: ReactNode;
  detail: ReactNode;
  detailOpen: boolean;
  detailTitle: string;
  detailDescription: string;
  detailMeta?: WalkInDetailMeta | null;
  printSheet?: PrintableBookingSheet | null;
  openNew?: boolean;
  initialEventDate?: string;
  packages: WalkInOffer[];
  catalogUnavailable?: boolean;
  occasionOptions?: readonly WalkInOccasionOption[];
  agreementDefaults?: {date: string; time: string};
};

export function WalkInPageClient({
  children,
  detail,
  detailOpen,
  detailTitle,
  detailDescription,
  detailMeta = null,
  printSheet = null,
  openNew = false,
  initialEventDate = "",
  packages,
  catalogUnavailable = false,
  occasionOptions = [],
  agreementDefaults,
}: WalkInPageClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [newOpen, setNewOpen] = useState(openNew);

  useEffect(() => {
    setNewOpen(openNew);
  }, [openNew]);

  const closeNew = (nextOpen: boolean) => {
    setNewOpen(nextOpen);
    if (!nextOpen && openNew) {
      router.replace(pathname, {scroll: false});
    }
  };

  const closeDetail = (nextOpen: boolean) => {
    if (!nextOpen) {
      router.push("/provider/bookings/walk-in", {scroll: false});
    }
  };

  return (
    <div className="grid min-w-0 gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold">Walk-in Bookings</h1>
          <p className="text-muted-foreground">
            View and manage bookings arranged outside FEASTA.
          </p>
        </div>
        <Button type="button" size="compact" onClick={() => setNewOpen(true)}>
          <Plus aria-hidden="true" className="size-4" />
          New Walk-in
        </Button>
      </header>

      {children}

      <Dialog open={newOpen} onOpenChange={closeNew}>
        <DialogContent
          className="flex max-h-[min(92vh,56rem)] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:p-0"
          showCloseButton
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="shrink-0 border-b border-border bg-card px-5 pb-4 pt-5 sm:px-6">
            <DialogHeader className="pr-10">
              <DialogTitle>Add Walk-In Booking</DialogTitle>
              <DialogDescription>
                Record a booking arranged outside FEASTA. Availability is checked
                before you confirm.
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6">
            <WalkInForm
              variant="modal"
              packages={packages}
              catalogUnavailable={catalogUnavailable}
              occasionOptions={occasionOptions}
              agreementDefaults={agreementDefaults}
              initialEventDate={initialEventDate}
              onCancel={() => closeNew(false)}
              onSaved={(savedReference) => {
                setNewOpen(false);
                router.push(
                  `/provider/bookings/walk-in?saved=${encodeURIComponent(savedReference)}`,
                );
                router.refresh();
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      <DetailDrawer
        open={detailOpen}
        onOpenChange={closeDetail}
        fullScreen
        backLabel="Back to Walk-ins"
        title={detailTitle}
        description={detailDescription}
        printable={Boolean(printSheet)}
        onPrint={printSheet ? () => printBookingSheet(printSheet) : undefined}
        headerMeta={
          detailMeta ? (
            <>
              <StatusBadge status={detailMeta.status} />
              <span className="rounded-full bg-muted px-2.5 py-1 font-semibold text-muted-foreground">
                Walk-in
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted/60 px-2 py-0.5 font-mono text-xs font-semibold text-foreground">
                <span className="max-w-[14rem] truncate sm:max-w-none">{detailMeta.reference}</span>
                <CopyTextButton
                  value={detailMeta.reference}
                  ariaLabel="Copy booking reference"
                  className="p-0.5"
                />
              </span>
              {detailMeta.recordedLabel ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span aria-hidden="true">·</span>
                  Recorded {detailMeta.recordedLabel}
                </span>
              ) : null}
            </>
          ) : undefined
        }
      >
        {detail}
      </DetailDrawer>
    </div>
  );
}
