"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  FileDown,
  FileSpreadsheet,
  FileText,
  Lock,
  MoreHorizontal,
  Printer,
  RotateCcw,
  Trash2,
} from "lucide-react";

import {CursorPagination} from "@/components/data/cursor-pagination";
import {DataTable, type DataTableColumn} from "@/components/data/data-table";
import {TableLoadingSkeleton} from "@/components/feedback/application-states";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {maskSensitiveAmount} from "@/components/ui/sensitive-amount";
import type {
  AdminReportArchiveListFilters,
  AdminReportArchiveListItem,
  AdminReportArchiveListPayload,
  ArchivableAdminReportModuleId,
} from "@/lib/admin/reports/admin-report-archive-types";
import {computeTotalPages, formatPageLabel} from "@/lib/pagination";

const ARCHIVE_PAGE_SIZE = 10;

const menuItemClassName =
  "flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground outline-none hover:bg-muted focus:bg-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

type AdminReportArchivesPanelProps = {
  payload: AdminReportArchiveListPayload | null;
  filters: AdminReportArchiveListFilters;
  loading: boolean;
  error?: string;
  pageIndex: number;
  amountsVisible: boolean;
  busyArchiveId?: string | null;
  onFiltersChange: (next: AdminReportArchiveListFilters) => void;
  onApplyFilters: () => void;
  onResetFilters: () => void;
  onPageChange: (nextIndex: number) => void;
  onViewArchive: (archive: AdminReportArchiveListItem) => void;
  onExportArchive: (
    archive: AdminReportArchiveListItem,
    format: "excel" | "csv" | "pdf" | "print",
  ) => void;
  onRequestDeleteArchive: (archive: AdminReportArchiveListItem) => void;
};

function displayAmount(value: string, visible: boolean): string {
  if (visible) return value;
  const trimmed = value.trim();
  if (trimmed.startsWith("₱") || trimmed.startsWith("-₱")) {
    return maskSensitiveAmount("₱");
  }
  return value;
}

export function AdminReportArchivesPanel({
  payload,
  filters,
  loading,
  error,
  pageIndex,
  amountsVisible,
  busyArchiveId = null,
  onFiltersChange,
  onApplyFilters,
  onResetFilters,
  onPageChange,
  onViewArchive,
  onExportArchive,
  onRequestDeleteArchive,
}: AdminReportArchivesPanelProps) {
  const rows = payload?.rows ?? [];
  const totalPages = computeTotalPages(rows.length, ARCHIVE_PAGE_SIZE) ?? 1;
  const safePageIndex = Math.min(pageIndex, Math.max(0, totalPages - 1));
  const start = safePageIndex * ARCHIVE_PAGE_SIZE;
  const pageRows = rows.slice(start, start + ARCHIVE_PAGE_SIZE);

  const columns: readonly DataTableColumn<AdminReportArchiveListItem>[] = [
    {
      id: "title",
      header: "Archived report",
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-semibold text-foreground">{row.title}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.periodLabel} ·{" "}
            {new Intl.NumberFormat("en-PH").format(row.rowCount)}{" "}
            {row.rowCount === 1 ? "record" : "records"}
          </p>
        </div>
      ),
    },
    {
      id: "module",
      header: "Report type",
      cell: (row) => (
        <Badge tone="neutral" shape="rounded" size="compact">
          {row.moduleLabel}
        </Badge>
      ),
    },
    {
      id: "total",
      header: "Snapshot total",
      cell: (row) => (
        <div className="min-w-0">
          <p className="whitespace-nowrap font-bold tabular-nums text-primary">
            {displayAmount(row.headlineMetricFormatted, amountsVisible)}
          </p>
          <p className="text-xs text-muted-foreground">
            {row.headlineMetricLabel}
          </p>
        </div>
      ),
    },
    {
      id: "archivedAt",
      header: "Archived on",
      cell: (row) => (
        <div className="min-w-0">
          <p className="whitespace-nowrap text-sm tabular-nums text-foreground">
            {row.archivedAtLabel}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {row.archivedByEmail}
          </p>
        </div>
      ),
    },
    {
      id: "retainUntil",
      header: "Retain until",
      cell: (row) => (
        <div className="min-w-0">
          <p className="whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
            {row.retainUntilLabel}
          </p>
          <p className="text-xs text-muted-foreground">
            {row.canDelete
              ? "Retention period ended"
              : `${row.daysUntilEligible} ${row.daysUntilEligible === 1 ? "day" : "days"} remaining`}
          </p>
        </div>
      ),
    },
    {
      id: "retentionStatus",
      header: "Retention status",
      cell: (row) => (
        <Badge
          tone={row.canDelete ? "warning" : "neutral"}
          shape="rounded"
          size="compact"
        >
          {row.retentionStatusLabel}
        </Badge>
      ),
    },
  ];

  return (
    <div className="grid min-w-0 gap-5">
      <section
        aria-label="Archives filters"
        className="grid gap-4 rounded-xl border border-border/80 bg-secondary/35 p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-1.5 text-xs font-bold text-foreground">
            <span>Report type</span>
            <Select
              aria-label="Archived report type"
              value={filters.module}
              disabled={loading}
              onChange={(event) =>
                onFiltersChange({
                  ...filters,
                  module: event.target.value as
                    | "all"
                    | ArchivableAdminReportModuleId,
                })
              }
            >
              <option value="all">All revenue reports</option>
              <option value="total_revenue">Total Revenue</option>
              <option value="service_fees">FEASTA Service Fees</option>
              <option value="subscriptions">Provider Subscriptions</option>
            </Select>
          </label>

          <label className="grid gap-1.5 text-xs font-bold text-foreground">
            <span>Retention status</span>
            <Select
              aria-label="Archive retention status"
              value={filters.retentionStatus}
              disabled={loading}
              onChange={(event) =>
                onFiltersChange({
                  ...filters,
                  retentionStatus: event.target
                    .value as AdminReportArchiveListFilters["retentionStatus"],
                })
              }
            >
              <option value="all">All statuses</option>
              <option value="protected">Protected (under retention)</option>
              <option value="eligible_for_deletion">
                Eligible for deletion
              </option>
            </Select>
          </label>

          <div className="flex items-end gap-2">
            <Button
              type="button"
              size="compact"
              className="flex-1"
              disabled={loading}
              onClick={onApplyFilters}
            >
              Apply filters
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="compact"
              disabled={loading}
              onClick={onResetFilters}
              aria-label="Reset archive filters"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Reset
            </Button>
          </div>
        </div>
        {payload ? (
          <p className="text-xs font-medium text-muted-foreground">
            Default platform retention policy:{" "}
            <strong className="text-foreground">
              {payload.defaultRetentionYears}{" "}
              {payload.defaultRetentionYears === 1 ? "year" : "years"}
            </strong>{" "}
            (configurable in Platform settings). Deleting an expired archive
            removes only the saved snapshot and never affects live payments or
            ledger records.
          </p>
        ) : null}
      </section>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
        >
          <span className="font-semibold">{error}</span>
          <Button
            type="button"
            size="compact"
            variant="secondary"
            onClick={onApplyFilters}
          >
            Try again
          </Button>
        </div>
      ) : null}

      {!payload ? (
        <TableLoadingSkeleton caption="Loading archived revenue reports" />
      ) : (
        <>
          <dl
            aria-label="Archives summary"
            className="grid gap-3 sm:grid-cols-3"
          >
            <div className="rounded-xl border border-border bg-secondary/25 px-4 py-3">
              <dt className="text-xs font-semibold text-muted-foreground">
                Archived reports
              </dt>
              <dd className="mt-1 truncate text-lg font-black tabular-nums text-primary-strong">
                {new Intl.NumberFormat("en-PH").format(
                  payload.summary.totalCount,
                )}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-secondary/25 px-4 py-3">
              <dt className="text-xs font-semibold text-muted-foreground">
                Protected (under retention)
              </dt>
              <dd className="mt-1 truncate text-lg font-black tabular-nums text-primary-strong">
                {new Intl.NumberFormat("en-PH").format(
                  payload.summary.protectedCount,
                )}
              </dd>
            </div>
            <div className="rounded-xl border border-border bg-secondary/25 px-4 py-3">
              <dt className="text-xs font-semibold text-muted-foreground">
                Eligible for deletion
              </dt>
              <dd className="mt-1 truncate text-lg font-black tabular-nums text-primary-strong">
                {new Intl.NumberFormat("en-PH").format(
                  payload.summary.eligibleCount,
                )}
              </dd>
            </div>
          </dl>

          <div className="grid min-w-0 gap-4">
            <DataTable
              columns={columns}
              rows={pageRows}
              getRowId={(row) => row.archiveId}
              caption="Archived revenue reports"
              className={[
                "[&_table]:min-w-[58rem]",
                "[&_th]:px-3",
                "[&_td]:px-3",
                "[&_th:last-child]:sticky",
                "[&_th:last-child]:right-0",
                "[&_th:last-child]:z-10",
                "[&_th:last-child]:bg-secondary",
                "[&_th:last-child]:min-w-[9.5rem]",
                "[&_td:last-child]:sticky",
                "[&_td:last-child]:right-0",
                "[&_td:last-child]:z-10",
                "[&_td:last-child]:bg-card",
                "[&_td:last-child]:whitespace-nowrap",
              ].join(" ")}
              updating={loading}
              emptyTitle="No archived revenue reports found"
              emptyDescription="Archive a snapshot from Total Revenue, FEASTA Service Fees, or Provider Subscriptions to preserve it with a retention date."
              rowActionsLabel="Actions"
              rowActions={(row) => {
                const rowBusy = busyArchiveId === row.archiveId;
                return (
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="compact"
                      disabled={loading || rowBusy}
                      onClick={() => onViewArchive(row)}
                      aria-label={`View ${row.title}`}
                    >
                      View
                    </Button>
                    <DropdownMenu.Root modal={false}>
                      <DropdownMenu.Trigger asChild>
                        <Button
                          type="button"
                          variant="secondary"
                          size="icon"
                          disabled={loading || rowBusy}
                          aria-label={`More actions for ${row.title}`}
                          title={`More actions for ${row.title}`}
                        >
                          <MoreHorizontal
                            aria-hidden="true"
                            className="size-4"
                          />
                        </Button>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          align="end"
                          sideOffset={6}
                          onCloseAutoFocus={(event) => event.preventDefault()}
                          className="z-50 min-w-52 overflow-hidden rounded-lg border border-border bg-card p-1 shadow-lg"
                        >
                          <DropdownMenu.Item
                            className={menuItemClassName}
                            onSelect={() => {
                              window.setTimeout(
                                () => onExportArchive(row, "excel"),
                                0,
                              );
                            }}
                          >
                            <FileSpreadsheet
                              aria-hidden="true"
                              className="size-4 text-primary"
                            />
                            <span>Export Excel (.xlsx)</span>
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className={menuItemClassName}
                            onSelect={() => {
                              window.setTimeout(
                                () => onExportArchive(row, "csv"),
                                0,
                              );
                            }}
                          >
                            <FileText
                              aria-hidden="true"
                              className="size-4 text-primary"
                            />
                            <span>Export CSV (.csv)</span>
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className={menuItemClassName}
                            onSelect={() => {
                              window.setTimeout(
                                () => onExportArchive(row, "pdf"),
                                0,
                              );
                            }}
                          >
                            <FileDown aria-hidden="true" className="size-4" />
                            <span>Export PDF (.pdf)</span>
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            className={menuItemClassName}
                            onSelect={() => {
                              window.setTimeout(
                                () => onExportArchive(row, "print"),
                                0,
                              );
                            }}
                          >
                            <Printer aria-hidden="true" className="size-4" />
                            <span>Print snapshot</span>
                          </DropdownMenu.Item>
                          <DropdownMenu.Separator className="my-1 h-px bg-border" />
                          {row.canDelete ? (
                            <DropdownMenu.Item
                              className="flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm text-destructive outline-none hover:bg-destructive/10 focus:bg-destructive/10"
                              onSelect={() => {
                                window.setTimeout(
                                  () => onRequestDeleteArchive(row),
                                  0,
                                );
                              }}
                            >
                              <Trash2 aria-hidden="true" className="size-4" />
                              <span>Delete archive</span>
                            </DropdownMenu.Item>
                          ) : (
                            <DropdownMenu.Item
                              disabled
                              className={menuItemClassName}
                            >
                              <Lock aria-hidden="true" className="size-4" />
                              <span>Locked until {row.retainUntilLabel}</span>
                            </DropdownMenu.Item>
                          )}
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </div>
                );
              }}
              renderMobileRow={(row) => (
                <article className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-foreground">
                        {row.title}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {row.moduleLabel} · {row.periodLabel}
                      </p>
                    </div>
                    <Badge
                      tone={row.canDelete ? "warning" : "neutral"}
                      shape="rounded"
                      size="compact"
                    >
                      {row.retentionStatusLabel}
                    </Badge>
                  </div>
                  <div className="border-y border-border/70 py-2">
                    <p className="text-xs text-muted-foreground">
                      {row.headlineMetricLabel}
                    </p>
                    <p className="text-lg font-black tabular-nums text-primary">
                      {displayAmount(
                        row.headlineMetricFormatted,
                        amountsVisible,
                      )}
                    </p>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <dt className="font-semibold text-muted-foreground">
                        Archived on
                      </dt>
                      <dd className="mt-0.5 text-foreground">
                        {row.archivedAtLabel}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold text-muted-foreground">
                        Retain until
                      </dt>
                      <dd className="mt-0.5 font-semibold text-foreground">
                        {row.retainUntilLabel}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="compact"
                      className="flex-1"
                      onClick={() => onViewArchive(row)}
                    >
                      View snapshot
                    </Button>
                    {row.canDelete ? (
                      <Button
                        type="button"
                        variant="destructive"
                        size="compact"
                        onClick={() => onRequestDeleteArchive(row)}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </article>
              )}
            />
            <CursorPagination
              previousCursor={
                safePageIndex > 0 ? String(safePageIndex - 1) : null
              }
              nextCursor={
                safePageIndex + 1 < totalPages
                  ? String(safePageIndex + 1)
                  : null
              }
              loading={loading}
              pageLabel={formatPageLabel(safePageIndex + 1, totalPages)}
              onPrevious={() => onPageChange(Math.max(0, safePageIndex - 1))}
              onNext={() =>
                onPageChange(Math.min(totalPages - 1, safePageIndex + 1))
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
