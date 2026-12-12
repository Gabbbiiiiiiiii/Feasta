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
import {useCallback, useEffect, useRef, useState} from "react";

import {
  deleteProviderReportArchiveAction,
  loadProviderReportArchiveDetailAction,
  loadProviderReportArchivesAction,
} from "@/app/provider/reports/actions";
import {CursorPagination} from "@/components/data/cursor-pagination";
import {DataTable, type DataTableColumn} from "@/components/data/data-table";
import {feastaToast} from "@/components/feedback/toast";
import {ProviderReportArchiveDetailsDrawer} from "@/components/provider/reports/provider-report-archive-details-drawer";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {downloadSubModuleReportPdf} from "@/lib/admin/reports/admin-report-pdf";
import {printSubModuleReport} from "@/lib/admin/reports/admin-report-print";
import {computeTotalPages, formatPageLabel} from "@/lib/pagination";
import {
  DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS,
  providerArchiveExportMetadataFromItem,
  type ProviderReportArchiveDetail,
  type ProviderReportArchiveListFilters,
  type ProviderReportArchiveListItem,
  type ProviderReportArchiveListPayload,
} from "@/lib/provider/reports/provider-report-archive-types";
import {buildProviderPaymentsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import {
  downloadProviderPaymentsReportCsv,
  downloadProviderPaymentsReportExcel,
} from "@/lib/provider/reports/provider-report-spreadsheet";

const ARCHIVE_PAGE_SIZE = 10;

const menuItemClassName =
  "flex cursor-pointer select-none items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground outline-none hover:bg-muted focus:bg-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

type ProviderReportArchivesPanelProps = {
  initialPayload: ProviderReportArchiveListPayload;
};

function displayAmount(value: string, visible: boolean): string {
  if (visible) return value;
  const trimmed = value.trim();
  if (trimmed.startsWith("₱") || trimmed.startsWith("-₱")) {
    return maskSensitiveAmount("₱");
  }
  return value;
}

export function ProviderReportArchivesPanel({
  initialPayload,
}: ProviderReportArchivesPanelProps) {
  const [payload, setPayload] =
    useState<ProviderReportArchiveListPayload>(initialPayload);
  const [filters, setFilters] = useState<ProviderReportArchiveListFilters>(
    initialPayload.filters,
  );
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [amountsVisible, setAmountsVisible] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<
    "excel" | "pdf" | null
  >(null);
  const [busyArchiveId, setBusyArchiveId] = useState<string | null>(null);

  const [selectedArchiveForDrawer, setSelectedArchiveForDrawer] =
    useState<ProviderReportArchiveListItem | null>(null);
  const [archiveDrawerOpen, setArchiveDrawerOpen] = useState(false);
  const [archiveDetail, setArchiveDetail] =
    useState<ProviderReportArchiveDetail | null>(null);
  const [archiveDetailLoading, setArchiveDetailLoading] = useState(false);
  const [archiveDetailError, setArchiveDetailError] = useState<string | null>(
    null,
  );

  const [pendingDeleteArchive, setPendingDeleteArchive] =
    useState<ProviderReportArchiveListItem | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const listRequestId = useRef(0);
  const detailRequestId = useRef(0);

  useEffect(
    () => () => {
      listRequestId.current += 1;
      detailRequestId.current += 1;
    },
    [],
  );

  const fetchArchives = useCallback(
    (nextFilters: ProviderReportArchiveListFilters) => {
      const reqId = ++listRequestId.current;
      setLoadError(null);
      setActionError(null);
      setLoading(true);

      void loadProviderReportArchivesAction(nextFilters)
        .then((result) => {
          if (listRequestId.current !== reqId) return;
          setPayload(result);
          setFilters(result.filters);
          setPageIndex(0);
        })
        .catch((err: unknown) => {
          if (listRequestId.current !== reqId) return;
          setLoadError(
            err instanceof Error && err.message.trim()
              ? err.message
              : "Archived reports could not be loaded. Please try again.",
          );
        })
        .finally(() => {
          if (listRequestId.current === reqId) {
            setLoading(false);
          }
        });
    },
    [],
  );

  const openArchiveDetails = useCallback(
    (archive: ProviderReportArchiveListItem) => {
      const reqId = ++detailRequestId.current;
      setSelectedArchiveForDrawer(archive);
      setArchiveDetail(null);
      setArchiveDetailError(null);
      setArchiveDetailLoading(true);
      setArchiveDrawerOpen(true);

      void loadProviderReportArchiveDetailAction(archive.archiveId)
        .then((result) => {
          if (detailRequestId.current !== reqId) return;
          setArchiveDetail(result);
        })
        .catch((err: unknown) => {
          if (detailRequestId.current !== reqId) return;
          setArchiveDetailError(
            err instanceof Error && err.message.trim()
              ? err.message
              : "Archived snapshot details could not be loaded. Please try again.",
          );
        })
        .finally(() => {
          if (detailRequestId.current === reqId) {
            setArchiveDetailLoading(false);
          }
        });
    },
    [],
  );

  const runArchiveExport = async (
    detail: ProviderReportArchiveDetail,
    format: "excel" | "csv" | "pdf" | "print",
  ) => {
    const metadata = providerArchiveExportMetadataFromItem(detail.archive);
    setActionError(null);
    if (format === "excel") {
      setExportingFormat("excel");
      try {
        await downloadProviderPaymentsReportExcel(detail.payload, metadata);
      } catch {
        setActionError(
          "The archived Excel report could not be generated. Please try again.",
        );
      } finally {
        setExportingFormat(null);
      }
      return;
    }
    if (format === "csv") {
      try {
        downloadProviderPaymentsReportCsv(detail.payload, metadata);
      } catch {
        setActionError(
          "The archived CSV report could not be generated. Please try again.",
        );
      }
      return;
    }
    const spec = buildProviderPaymentsReportSpec(detail.payload, metadata);
    if (format === "pdf") {
      setExportingFormat("pdf");
      try {
        await downloadSubModuleReportPdf(spec);
      } catch {
        setActionError(
          "The archived PDF report could not be generated. Please try again.",
        );
      } finally {
        setExportingFormat(null);
      }
      return;
    }
    try {
      printSubModuleReport(spec);
    } catch {
      setActionError("Print preview could not be opened. Please try again.");
    }
  };

  const handleExportArchiveRow = async (
    archive: ProviderReportArchiveListItem,
    format: "excel" | "csv" | "pdf" | "print",
  ) => {
    setActionError(null);
    setBusyArchiveId(archive.archiveId);
    try {
      const detail = await loadProviderReportArchiveDetailAction(
        archive.archiveId,
      );
      await runArchiveExport(detail, format);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error && err.message.trim()
          ? err.message
          : "The archived report could not be loaded for export. Please try again.",
      );
    } finally {
      setBusyArchiveId(null);
    }
  };

  const handleConfirmDeleteArchive = async () => {
    if (!pendingDeleteArchive || deleteSubmitting) return;
    setDeleteSubmitting(true);
    try {
      const target = pendingDeleteArchive;
      await deleteProviderReportArchiveAction(target.archiveId);
      setPendingDeleteArchive(null);
      if (selectedArchiveForDrawer?.archiveId === target.archiveId) {
        setArchiveDrawerOpen(false);
        setSelectedArchiveForDrawer(null);
        setArchiveDetail(null);
      }
      feastaToast.success(`Deleted archived report "${target.title}".`);
      fetchArchives(filters);
    } catch (err: unknown) {
      feastaToast.error(
        err instanceof Error && err.message.trim()
          ? err.message
          : "This archived report could not be deleted.",
      );
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const rows = payload.rows;
  const totalPages = computeTotalPages(rows.length, ARCHIVE_PAGE_SIZE) ?? 1;
  const safePageIndex = Math.min(pageIndex, Math.max(0, totalPages - 1));
  const start = safePageIndex * ARCHIVE_PAGE_SIZE;
  const pageRows = rows.slice(start, start + ARCHIVE_PAGE_SIZE);

  const exportingLabel =
    exportingFormat === "excel"
      ? "Exporting Excel..."
      : exportingFormat === "pdf"
        ? "Exporting PDF..."
        : null;

  const columns: readonly DataTableColumn<ProviderReportArchiveListItem>[] = [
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
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-foreground">Archives</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Immutable archived payment report snapshots with retention locks.
            Export snapshots to Excel, CSV, or PDF, print them, or permanently
            delete them once their retention date passes.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2" data-print-hidden>
          <SensitiveAmountsToggleButton
            visible={amountsVisible}
            onToggle={() => setAmountsVisible((current) => !current)}
          />
        </div>
      </div>

      <section
        aria-label="Archives filters"
        className="grid gap-4 rounded-card border border-border bg-card p-4 shadow-card"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-1.5 text-xs font-semibold text-muted-foreground">
            <span>Retention status</span>
            <Select
              aria-label="Archive retention status"
              value={filters.retentionStatus}
              disabled={loading}
              onChange={(event) =>
                setFilters({
                  retentionStatus: event.target
                    .value as ProviderReportArchiveListFilters["retentionStatus"],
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
              className="flex-1 sm:flex-none"
              disabled={loading}
              onClick={() => fetchArchives(filters)}
            >
              Apply filters
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="compact"
              disabled={loading}
              onClick={() => {
                setFilters(DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS);
                fetchArchives(DEFAULT_PROVIDER_REPORT_ARCHIVE_FILTERS);
              }}
              aria-label="Reset archive filters"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Reset
            </Button>
          </div>
        </div>
        <p className="text-xs font-medium text-muted-foreground">
          Default platform retention policy:{" "}
          <strong className="text-foreground">
            {payload.defaultRetentionYears}{" "}
            {payload.defaultRetentionYears === 1 ? "year" : "years"}
          </strong>
          . Deleting an expired archive removes only the saved snapshot and
          never affects live payments or earnings records.
        </p>
      </section>

      {actionError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm font-semibold text-destructive"
        >
          {actionError}
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
        >
          <span className="font-semibold">{loadError}</span>
          <Button
            type="button"
            size="compact"
            variant="secondary"
            onClick={() => fetchArchives(filters)}
          >
            Try again
          </Button>
        </div>
      ) : null}

      <dl aria-label="Archives summary" className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-card border border-border bg-card px-4 py-3.5 shadow-card">
          <dt className="text-xs font-semibold text-muted-foreground">
            Archived reports
          </dt>
          <dd className="mt-1 truncate text-xl font-black tabular-nums text-primary-strong">
            {new Intl.NumberFormat("en-PH").format(payload.summary.totalCount)}
          </dd>
        </div>
        <div className="rounded-card border border-border bg-card px-4 py-3.5 shadow-card">
          <dt className="text-xs font-semibold text-muted-foreground">
            Protected (under retention)
          </dt>
          <dd className="mt-1 truncate text-xl font-black tabular-nums text-primary-strong">
            {new Intl.NumberFormat("en-PH").format(
              payload.summary.protectedCount,
            )}
          </dd>
        </div>
        <div className="rounded-card border border-border bg-card px-4 py-3.5 shadow-card">
          <dt className="text-xs font-semibold text-muted-foreground">
            Eligible for deletion
          </dt>
          <dd className="mt-1 truncate text-xl font-black tabular-nums text-primary-strong">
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
          caption="Archived payment reports"
          className={[
            "[&_table]:min-w-[54rem]",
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
          emptyTitle="No archived payment reports found"
          emptyDescription="Archive a snapshot from the Payments tab to preserve it with a retention date."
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
                  onClick={() => openArchiveDetails(row)}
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
                      <MoreHorizontal aria-hidden="true" className="size-4" />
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
                          window.setTimeout(() => {
                            void handleExportArchiveRow(row, "excel");
                          }, 0);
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
                          window.setTimeout(() => {
                            void handleExportArchiveRow(row, "csv");
                          }, 0);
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
                          window.setTimeout(() => {
                            void handleExportArchiveRow(row, "pdf");
                          }, 0);
                        }}
                      >
                        <FileDown aria-hidden="true" className="size-4" />
                        <span>Export PDF (.pdf)</span>
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className={menuItemClassName}
                        onSelect={() => {
                          window.setTimeout(() => {
                            void handleExportArchiveRow(row, "print");
                          }, 0);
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
                              () => setPendingDeleteArchive(row),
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
            <article className="grid gap-3 rounded-card border border-border bg-card p-4 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-bold text-foreground">
                    {row.title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {row.periodLabel} ·{" "}
                    {new Intl.NumberFormat("en-PH").format(row.rowCount)}{" "}
                    {row.rowCount === 1 ? "record" : "records"}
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
                  {displayAmount(row.headlineMetricFormatted, amountsVisible)}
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
                  onClick={() => openArchiveDetails(row)}
                >
                  View snapshot
                </Button>
                {row.canDelete ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="compact"
                    onClick={() => setPendingDeleteArchive(row)}
                  >
                    Delete
                  </Button>
                ) : null}
              </div>
            </article>
          )}
        />

        {totalPages > 1 ? (
          <CursorPagination
            previousCursor={safePageIndex > 0 ? safePageIndex - 1 : null}
            nextCursor={
              safePageIndex + 1 < totalPages ? safePageIndex + 1 : null
            }
            loading={loading}
            pageLabel={formatPageLabel(safePageIndex + 1, totalPages)}
            onPrevious={(prev) => setPageIndex(prev)}
            onNext={(next) => setPageIndex(next)}
          />
        ) : null}
      </div>

      <ProviderReportArchiveDetailsDrawer
        archive={selectedArchiveForDrawer}
        detail={archiveDetail}
        open={archiveDrawerOpen}
        loading={archiveDetailLoading}
        error={archiveDetailError}
        exportingLabel={exportingLabel}
        amountsVisible={amountsVisible}
        onToggleAmountsVisible={() =>
          setAmountsVisible((current) => !current)
        }
        onOpenChange={(open) => {
          setArchiveDrawerOpen(open);
          if (!open) {
            detailRequestId.current += 1;
            setArchiveDetailLoading(false);
          }
        }}
        onRetry={() => {
          if (selectedArchiveForDrawer) {
            openArchiveDetails(selectedArchiveForDrawer);
          }
        }}
        onExportExcel={(detail) => {
          void runArchiveExport(detail, "excel");
        }}
        onExportCsv={(detail) => {
          void runArchiveExport(detail, "csv");
        }}
        onExportPdf={(detail) => {
          void runArchiveExport(detail, "pdf");
        }}
        onPrint={(detail) => {
          void runArchiveExport(detail, "print");
        }}
        onRequestDelete={(archive) => setPendingDeleteArchive(archive)}
      />

      {pendingDeleteArchive ? (
        <ConfirmationDialog
          open
          title={`Delete "${pendingDeleteArchive.title}"?`}
          description={`Retention ended on ${pendingDeleteArchive.retainUntilLabel}. This permanently deletes the archived snapshot. Live payment and earnings records in FEASTA are not affected. Export a copy first if you still need it.`}
          confirmLabel="Delete archive"
          destructive
          loading={deleteSubmitting}
          onConfirm={() => {
            void handleConfirmDeleteArchive();
          }}
          onOpenChange={(open) => {
            if (!open && !deleteSubmitting) {
              setPendingDeleteArchive(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}
