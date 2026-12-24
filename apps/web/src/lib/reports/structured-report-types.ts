export type StructuredReportColumn = {
  key: string;
  header: string;
  weight: number;
  align?: "left" | "right";
};

export type StructuredReportSummaryItem = {
  label: string;
  value: string;
};

export type StructuredReportSection = {
  title: string;
  columns: StructuredReportColumn[];
  rows: Array<Record<string, string>>;
  emptyMessage?: string;
};

export type StructuredReportSpec = {
  fileSlug: string;
  title: string;
  subtitle: string;
  periodLabel: string;
  filterSummary: string;
  generatedAt: string;
  footerLabel?: string;
  tableTitle?: string;
  emptyMessage?: string;
  summary: StructuredReportSummaryItem[];
  columns: StructuredReportColumn[];
  rows: Array<Record<string, string>>;
  extraSections?: readonly StructuredReportSection[];
};
