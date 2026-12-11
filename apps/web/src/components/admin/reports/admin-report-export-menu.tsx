"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ChevronDown,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
} from "lucide-react";

import {Button} from "@/components/ui/button";

type AdminReportExportMenuProps = {
  disabled?: boolean;
  exportingLabel?: string | null;
  label?: string;
  variant?: "primary" | "secondary";
  onExportExcel: () => void;
  onExportCsv: () => void;
  onExportPdf: () => void;
};

const menuItemClassName =
  "flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-foreground outline-none hover:bg-muted focus:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

export function AdminReportExportMenu({
  disabled = false,
  exportingLabel = null,
  label = "Export",
  variant = "primary",
  onExportExcel,
  onExportCsv,
  onExportPdf,
}: AdminReportExportMenuProps) {
  const isBusy = Boolean(exportingLabel);

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant={variant}
          size="compact"
          disabled={disabled || isBusy}
          aria-busy={isBusy}
        >
          <Download aria-hidden="true" className="size-4" />
          <span>{exportingLabel ?? label}</span>
          <ChevronDown aria-hidden="true" className="size-3.5 opacity-80" />
        </Button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          className="z-50 min-w-52 overflow-hidden rounded-lg border border-border bg-card p-1 shadow-lg"
        >
          <DropdownMenu.Item
            className={menuItemClassName}
            onSelect={() => {
              window.setTimeout(onExportExcel, 0);
            }}
          >
            <FileSpreadsheet aria-hidden="true" className="size-4 text-primary" />
            <span>Export Excel (.xlsx)</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={menuItemClassName}
            onSelect={() => {
              window.setTimeout(onExportCsv, 0);
            }}
          >
            <FileText aria-hidden="true" className="size-4 text-primary" />
            <span>Export CSV (.csv)</span>
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={menuItemClassName}
            onSelect={() => {
              window.setTimeout(onExportPdf, 0);
            }}
          >
            <FileDown aria-hidden="true" className="size-4 text-muted-foreground" />
            <span>Export PDF (.pdf)</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
