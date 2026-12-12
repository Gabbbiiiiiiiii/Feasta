"use client";

import {ArrowLeft, Maximize2, Minimize2, Printer} from "lucide-react";
import {useCallback, useEffect, useRef, useState, type ReactNode} from "react";

import {FeastaPrintLogo} from "@/components/shared/feasta-print-logo";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type DetailDrawerProps = {
  title: string;
  description: string;
  children: ReactNode;
  trigger?: ReactNode;
  headerMeta?: ReactNode;
  footer?: ReactNode;
  footerMeta?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  fullScreen?: boolean;
  allowFullView?: boolean;
  fullViewMaxWidth?: "default" | "narrow";
  backLabel?: string;
  printable?: boolean;
  printLabel?: string;
  printEyebrow?: string;
  onPrint?: () => void;
};

function DetailDrawer({
  title,
  description,
  children,
  trigger,
  headerMeta,
  footer,
  footerMeta,
  open,
  onOpenChange,
  fullScreen = false,
  allowFullView = false,
  fullViewMaxWidth = "default",
  backLabel = "Back",
  printable = false,
  printLabel = "Print",
  printEyebrow = "FEASTA · Provider Review Sheet",
  onPrint,
}: DetailDrawerProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [expandedFullView, setExpandedFullView] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open === false) {
      setExpandedFullView(false);
    }
  }

  const canToggleFullView = allowFullView && !fullScreen;
  const isFullView = fullScreen || (canToggleFullView && expandedFullView);
  const fullWidthContainerClass =
    fullViewMaxWidth === "narrow" ? "max-w-4xl" : "max-w-6xl";

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setExpandedFullView(false);
      }
      onOpenChange?.(nextOpen);
    },
    [onOpenChange],
  );

  const expandDetailsForPrint = useCallback(() => {
    const container = bodyRef.current;
    if (!container) return;
    for (const element of container.querySelectorAll("details")) {
      if (!element.hasAttribute("open")) {
        element.setAttribute("open", "");
        element.setAttribute("data-print-opened", "true");
      }
    }
  }, []);

  const restoreDetailsAfterPrint = useCallback(() => {
    const container = bodyRef.current;
    if (!container) return;
    for (const element of container.querySelectorAll("details[data-print-opened='true']")) {
      element.removeAttribute("open");
      element.removeAttribute("data-print-opened");
    }
  }, []);

  useEffect(() => {
    if (!printable || open === false) return;
    window.addEventListener("beforeprint", expandDetailsForPrint);
    window.addEventListener("afterprint", restoreDetailsAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", expandDetailsForPrint);
      window.removeEventListener("afterprint", restoreDetailsAfterPrint);
      restoreDetailsAfterPrint();
    };
  }, [printable, open, expandDetailsForPrint, restoreDetailsAfterPrint]);

  const handlePrint = () => {
    if (onPrint) {
      onPrint();
      return;
    }
    expandDetailsForPrint();
    window.print();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {trigger ? <DialogTrigger asChild>{trigger}</DialogTrigger> : null}
      <DialogContent
        showCloseButton={!isFullView}
        overlayClassName={isFullView ? "bg-background" : undefined}
        data-drawer-mode={isFullView ? "full" : "side"}
        data-printable-detail-drawer={printable ? "true" : undefined}
        className={
          isFullView
            ? "inset-0 left-0 right-0 top-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-background p-0 shadow-none transition-opacity duration-200 ease-out data-[state=closed]:opacity-0 data-[state=open]:opacity-100"
            : "inset-y-0 right-0 left-auto top-0 flex h-dvh max-h-dvh w-[min(100vw,32rem)] max-w-[100vw] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden overflow-x-hidden rounded-none border-y-0 border-r-0 p-0 transition-[transform,opacity] duration-200 ease-out data-[state=closed]:translate-x-4 data-[state=closed]:opacity-0 data-[state=open]:translate-x-0 data-[state=open]:opacity-100 sm:rounded-l-dialog"
        }
      >
        <DialogHeader
          data-printable-detail-header={printable ? "true" : undefined}
          className={
            isFullView
              ? "shrink-0 border-b border-border bg-card p-0"
              : "shrink-0 border-b border-border bg-card p-4 pr-14 sm:p-5 sm:pr-16"
          }
        >
          <div
            className={
              isFullView
                ? `mx-auto flex w-full ${fullWidthContainerClass} flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6`
                : "grid min-w-0 gap-3"
            }
          >
            <div className={isFullView ? "flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5" : "grid min-w-0 gap-1.5"}>
              {printable ? (
                <div className="hidden w-full items-center gap-3 pb-1 print:flex">
                  <FeastaPrintLogo className="h-6 w-auto shrink-0" />
                  <p className="text-[10px] font-bold uppercase tracking-widest text-primary">
                    {printEyebrow}
                  </p>
                </div>
              ) : null}
              <DialogTitle className={isFullView ? "text-lg font-bold tracking-tight sm:text-xl" : undefined}>
                {title}
              </DialogTitle>
              {headerMeta ? (
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {headerMeta}
                </div>
              ) : null}
              <DialogDescription
                className={
                  headerMeta
                    ? "sr-only"
                    : isFullView
                      ? "w-full text-sm text-muted-foreground"
                      : undefined
                }
              >
                {description}
              </DialogDescription>
            </div>
            {canToggleFullView || printable ? (
              <div
                className={
                  isFullView
                    ? "flex shrink-0 items-center gap-2 print:hidden"
                    : "flex flex-wrap items-center gap-2 print:hidden"
                }
                data-print-hidden=""
              >
                {canToggleFullView ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    aria-pressed={expandedFullView}
                    className={
                      isFullView
                        ? "h-9 min-h-9 rounded-lg px-3 text-sm font-medium shadow-none"
                        : "h-8 min-h-8 rounded-lg px-2.5 text-xs font-semibold shadow-none"
                    }
                    onClick={() => setExpandedFullView((current) => !current)}
                  >
                    {expandedFullView ? (
                      <>
                        <Minimize2 aria-hidden="true" className="size-4" />
                        <span>Side view</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 aria-hidden="true" className="size-3.5" />
                        <span>Full view</span>
                      </>
                    )}
                  </Button>
                ) : null}
                {printable ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    className={
                      isFullView
                        ? "h-9 min-h-9 rounded-lg px-3 text-sm font-medium shadow-none"
                        : "h-8 min-h-8 rounded-lg px-2.5 text-xs font-semibold shadow-none"
                    }
                    onClick={handlePrint}
                  >
                    <Printer aria-hidden="true" className={isFullView ? "size-4" : "size-3.5"} />
                    {printLabel}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </DialogHeader>
        <div
          ref={bodyRef}
          data-printable-detail-body={printable ? "true" : undefined}
          className={
            isFullView
              ? "min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-background px-4 py-5 sm:px-6 sm:py-6"
              : "@container min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden bg-background px-4 py-4 sm:px-5 sm:py-5"
          }
        >
          {isFullView ? (
            <div className={`@container mx-auto w-full ${fullWidthContainerClass}`}>
              <div data-print-hidden="" className="mb-5 flex print:hidden">
                <DialogClose asChild>
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    className="h-9 min-h-9 rounded-full px-3.5 text-sm font-medium shadow-none"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    {backLabel}
                  </Button>
                </DialogClose>
              </div>
              {children}
            </div>
          ) : (
            children
          )}
        </div>
        {footer || footerMeta ? (
          <DialogFooter
            data-printable-detail-footer={printable ? "true" : undefined}
            className={
              isFullView
                ? "mt-auto shrink-0 border-t border-border bg-card px-4 py-3.5 sm:px-6 print:hidden"
                : "mt-auto shrink-0 border-t border-border bg-card px-4 py-3 sm:px-5 print:hidden"
            }
          >
            {isFullView ? (
              <div className={`mx-auto flex w-full ${fullWidthContainerClass} flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
                <div className="min-w-0 text-xs text-muted-foreground">{footerMeta}</div>
                {footer ? (
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                    {footer}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex w-full flex-col gap-2">
                {footerMeta ? (
                  <div className="min-w-0 text-xs text-muted-foreground">{footerMeta}</div>
                ) : null}
                {footer ? (
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                    {footer}
                  </div>
                ) : null}
              </div>
            )}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export {DetailDrawer, type DetailDrawerProps};
