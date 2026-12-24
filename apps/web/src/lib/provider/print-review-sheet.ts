import {buildFeastaPrintLogoSvg} from "@/lib/print/feasta-print-logo";

export type PrintableProviderReviewSheet = {
  documentTitle: string;
  fileTitle: string;
  customerDisplayName: string;
  rating: number;
  comment: string;
  visibility: "visible" | "hidden";
  visibilityLabel: string;
  visibilityDescription: string;
  receivedDate: string;
  eventType: string;
  eventDate: string;
  serviceSummary: string;
  createdAt: string;
  updatedAt: string;
  providerReply?: {
    body: string;
    repliedAt: string;
  } | null;
  footerText: string;
};

const PRINT_FRAME_ATTR = "data-feasta-print-frame";

export function escapeReviewPrintHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderStarsSvg(rating: number): string {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  const stars = [1, 2, 3, 4, 5]
    .map((index) => {
      const filled = index <= clamped;
      const fill = filled ? "#d97706" : "none";
      const stroke = filled ? "#d97706" : "#9ca3af";
      return `<svg width="14" height="14" viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
    })
    .join("");
  return `<span class="stars-row" aria-label="${clamped} out of 5 stars">${stars}<span class="rating-score">${clamped}/5</span></span>`;
}

export function buildPrintableProviderReviewSheetHtml(
  sheet: PrintableProviderReviewSheet,
): string {
  const visibilityClass =
    sheet.visibility === "visible"
      ? "status-tag status-tag--visible"
      : "status-tag status-tag--hidden";

  const replySection = sheet.providerReply
    ? `
    <section class="section section--reply section--keep">
      <div class="section-title">Your Reply</div>
      <div class="reply-box pre-wrap">${escapeReviewPrintHtml(sheet.providerReply.body)}</div>
      <div class="meta-line">Replied ${escapeReviewPrintHtml(sheet.providerReply.repliedAt)}</div>
    </section>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeReviewPrintHtml(sheet.fileTitle)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #123b30;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 9.5pt;
      line-height: 1.45;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }

    .sheet {
      width: 100%;
      padding: 13mm 15mm 14mm;
    }

    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 10px;
      border-bottom: 2px solid #093b26;
      margin-bottom: 14px;
    }

    .brand-block {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }

    .brand-bar {
      width: 5px;
      align-self: stretch;
      min-height: 40px;
      background: #093b26;
      border-radius: 2px;
      flex-shrink: 0;
    }

    .brand-logo {
      line-height: 0;
      margin-bottom: 3px;
    }

    .brand-logo-svg {
      display: block;
      height: 28px;
      width: auto;
    }

    .doc-subtitle {
      font-size: 8.5pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #374151;
      margin-top: 3px;
    }

    .doc-meta {
      text-align: right;
      font-size: 8.5pt;
      line-height: 1.6;
    }

    .status-tag {
      display: inline-block;
      padding: 1.5px 8px;
      border-radius: 999px;
      font-size: 8pt;
      font-weight: 700;
    }

    .status-tag--visible {
      border: 1px solid #166534;
      background: #ecfdf3;
      color: #166534;
    }

    .status-tag--hidden {
      border: 1px solid #9ca3af;
      background: #f3f4f4;
      color: #374151;
    }

    .rating-pill {
      display: inline-block;
      padding: 1.5px 8px;
      border: 1px solid #d9dedc;
      border-radius: 999px;
      background: #f7f8f8;
      color: #123b30;
      font-size: 8pt;
      font-weight: 700;
      margin-left: 4px;
    }

    .section {
      border: 1px solid #cfd6d4;
      border-radius: 6px;
      padding: 11px 13px;
      margin-bottom: 12px;
      background: #ffffff;
    }

    .section--reply {
      border-color: #b7d7ca;
      background: #f5faf8;
    }

    .section--keep {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .section-title {
      font-size: 7.5pt;
      font-weight: 800;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #093b26;
      padding-bottom: 6px;
      margin-bottom: 9px;
      border-bottom: 1px solid #e5e9e8;
      break-after: avoid;
      page-break-after: avoid;
    }

    .review-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 10px;
    }

    .customer-label {
      font-size: 7.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #4b5563;
    }

    .customer-name {
      font-size: 12pt;
      font-weight: 800;
      color: #123b30;
      margin-top: 1px;
    }

    .stars-row {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 4px 10px;
      border: 1px solid #d9dedc;
      border-radius: 999px;
      background: #f7f8f8;
    }

    .rating-score {
      margin-left: 4px;
      font-size: 9pt;
      font-weight: 800;
      color: #123b30;
    }

    .quote-box {
      background: #f7f8f8;
      border-left: 3px solid #093b26;
      border-radius: 0 4px 4px 0;
      padding: 10px 12px;
      font-size: 9.8pt;
      line-height: 1.55;
      color: #123b30;
    }

    .reply-box {
      font-size: 9.2pt;
      line-height: 1.5;
      color: #123b30;
    }

    .meta-line {
      margin-top: 7px;
      font-size: 8pt;
      color: #4b5563;
    }

    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border: 1px solid #cfd6d4;
      border-radius: 6px;
      margin-bottom: 12px;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .two-col > .col {
      padding: 10px 12px;
    }

    .two-col > .col + .col {
      border-left: 1px solid #cfd6d4;
    }

    .kv-table {
      width: 100%;
      border-collapse: collapse;
    }

    .kv-table th,
    .kv-table td {
      padding: 3.5px 0;
      vertical-align: top;
      text-align: left;
      font-size: 8.8pt;
    }

    .kv-table th {
      width: 96px;
      font-weight: 600;
      color: #4b5563;
      padding-right: 8px;
      white-space: nowrap;
    }

    .kv-table td {
      font-weight: 600;
      color: #123b30;
      word-break: break-word;
    }

    .muted {
      color: #4b5563;
      font-weight: 400;
      font-size: 8.2pt;
      margin-top: 2px;
    }

    .pre-wrap {
      white-space: pre-wrap;
      word-break: break-word;
    }

    .doc-footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #cfd6d4;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 7.8pt;
      color: #6b7280;
    }
  </style>
</head>
<body>
  <main class="sheet">
    <header class="doc-header">
      <div class="brand-block">
        <div class="brand-bar" aria-hidden="true"></div>
        <div>
          <div class="brand-logo">${buildFeastaPrintLogoSvg({height: 28, className: "brand-logo-svg", idPrefix: "review-sheet-logo"})}</div>
          <div class="doc-subtitle">${escapeReviewPrintHtml(sheet.documentTitle)}</div>
        </div>
      </div>
      <div class="doc-meta">
        <div>
          <span class="${visibilityClass}">${escapeReviewPrintHtml(sheet.visibilityLabel)}</span>
          <span class="rating-pill">${Math.max(0, Math.min(5, Math.round(sheet.rating)))} / 5 Stars</span>
        </div>
        <div>Received: <strong>${escapeReviewPrintHtml(sheet.receivedDate)}</strong></div>
      </div>
    </header>

    <section class="section section--keep">
      <div class="section-title">Customer Feedback</div>
      <div class="review-top">
        <div>
          <div class="customer-label">Customer</div>
          <div class="customer-name">${escapeReviewPrintHtml(sheet.customerDisplayName)}</div>
        </div>
        ${renderStarsSvg(sheet.rating)}
      </div>
      <div class="quote-box pre-wrap">${escapeReviewPrintHtml(sheet.comment)}</div>
    </section>

    ${replySection}

    <div class="two-col">
      <div class="col">
        <div class="section-title">Event &amp; Service Context</div>
        <table class="kv-table">
          <tbody>
            <tr>
              <th>Event type</th>
              <td>${escapeReviewPrintHtml(sheet.eventType)}</td>
            </tr>
            <tr>
              <th>Event date</th>
              <td>${escapeReviewPrintHtml(sheet.eventDate)}</td>
            </tr>
            <tr>
              <th>Service / package</th>
              <td>${escapeReviewPrintHtml(sheet.serviceSummary)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="col">
        <div class="section-title">Visibility &amp; Activity</div>
        <table class="kv-table">
          <tbody>
            <tr>
              <th>Visibility</th>
              <td>
                <span class="${visibilityClass}">${escapeReviewPrintHtml(sheet.visibilityLabel)}</span>
                <div class="muted">${escapeReviewPrintHtml(sheet.visibilityDescription)}</div>
              </td>
            </tr>
            <tr>
              <th>Created</th>
              <td>${escapeReviewPrintHtml(sheet.createdAt)}</td>
            </tr>
            <tr>
              <th>Last updated</th>
              <td>${escapeReviewPrintHtml(sheet.updatedAt)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <footer class="doc-footer">
      <span>${escapeReviewPrintHtml(sheet.footerText)}</span>
      <span>Printed from FEASTA Provider Portal</span>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * Prints a standalone A4 Provider Review Sheet inside an isolated hidden iframe
 * so FEASTA workspace chrome and browser URL headers never leak onto paper.
 */
export function printProviderReviewSheet(
  sheet: PrintableProviderReviewSheet,
): void {
  if (typeof document === "undefined") return;

  for (const existing of document.querySelectorAll(`iframe[${PRINT_FRAME_ATTR}]`)) {
    existing.remove();
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute(PRINT_FRAME_ATTR, "true");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";

  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDoc = frameWindow?.document;
  if (!frameWindow || !frameDoc) {
    iframe.remove();
    return;
  }

  const html = buildPrintableProviderReviewSheetHtml(sheet);
  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const cleanup = () => {
    iframe.remove();
  };

  frameWindow.addEventListener("afterprint", cleanup, {once: true});
  frameWindow.focus();
  frameWindow.print();
}
