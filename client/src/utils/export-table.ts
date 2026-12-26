/**
 * Report export without any extra package. Excel and Word both open an HTML table saved with their own
 * extension, so the file keeps real tables, a right-to-left layout, colours and column widths.
 */
export interface ExportColumn {
  header: string;
  /** Numbers are aligned apart and kept as numbers in Excel. */
  numeric?: boolean;
  /** Width in characters, used by Excel to size the column. */
  width?: number;
}

export interface ExportDoc {
  title: string;
  /** One line under the title, such as the period or the party. */
  subtitle?: string;
  /** Key figures shown in a small table above the data. */
  summary?: Array<[string, string | number]>;
  columns: ExportColumn[];
  rows: Array<Array<string | number | null | undefined>>;
  /** A closing row, for example the totals. */
  totals?: Array<string | number | null | undefined>;
  /** Notes printed under the table. */
  notes?: string[];
}

const esc = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const STYLE = `
  body{font-family:Tahoma,Arial,sans-serif;direction:rtl;color:#0f172a}
  h1{font-size:20px;color:#1d41a1;margin:0 0 4px}
  .sub{font-size:13px;color:#475569;margin:0 0 12px}
  table{border-collapse:collapse;width:100%;margin-top:10px}
  th,td{border:1px solid #94a3b8;padding:6px 9px;font-size:12px;text-align:right;vertical-align:middle}
  th{background:#1d41a1;color:#ffffff;font-weight:bold}
  td.num{text-align:left;mso-number-format:"#,##0.00"}
  tr.alt td{background:#f1f5f9}
  tr.total td{background:#e2e8f0;font-weight:bold}
  table.summary{width:auto;min-width:360px}
  table.summary td.k{background:#f1f5f9;font-weight:bold}
  .note{font-size:11px;color:#64748b;margin-top:8px}
`;

function body(doc: ExportDoc): string {
  const head = `<tr>${doc.columns.map((c) => `<th>${esc(c.header)}</th>`).join("")}</tr>`;
  const cell = (value: string | number | null | undefined, col: ExportColumn | undefined) => {
    const numeric = Boolean(col?.numeric) && typeof value === "number";
    return `<td${numeric ? ' class="num"' : ""}>${esc(value)}</td>`;
  };
  const rows = doc.rows
    .map((row, i) => `<tr${i % 2 ? ' class="alt"' : ""}>${row.map((v, j) => cell(v, doc.columns[j])).join("")}</tr>`)
    .join("");
  const totals = doc.totals
    ? `<tr class="total">${doc.totals.map((v, j) => cell(v, doc.columns[j])).join("")}</tr>`
    : "";
  const summary = doc.summary?.length
    ? `<table class="summary">${doc.summary
        .map(([k, v]) => `<tr><td class="k">${esc(k)}</td><td>${esc(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const notes = (doc.notes ?? []).map((n) => `<p class="note">${esc(n)}</p>`).join("");
  return `<h1>${esc(doc.title)}</h1>${doc.subtitle ? `<p class="sub">${esc(doc.subtitle)}</p>` : ""}${summary}
    <table><colgroup>${doc.columns.map((c) => `<col${c.width ? ` style="width:${c.width * 7}px"` : ""}>`).join("")}</colgroup>
    <thead>${head}</thead><tbody>${rows}${totals}</tbody></table>${notes}`;
}

function excelHtml(doc: ExportDoc): string {
  const sheet = esc(doc.title).slice(0, 30);
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40" dir="rtl" lang="ar">
<head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>${sheet}</x:Name>
<x:WorksheetOptions><x:DisplayRightToLeft/><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>${STYLE}</style></head><body>${body(doc)}</body></html>`;
}

function wordHtml(doc: ExportDoc): string {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" dir="rtl" lang="ar">
<head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page Section1{size:841.9pt 595.3pt;mso-page-orientation:landscape;margin:36pt}div.Section1{page:Section1}${STYLE}</style></head>
<body><div class="Section1">${body(doc)}</div></body></html>`;
}

function save(content: string, mime: string, fileName: string): void {
  const blob = new Blob(["\uFEFF", content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** An Excel sheet with the report as a styled table. */
export function downloadExcel(fileBase: string, doc: ExportDoc): void {
  save(excelHtml(doc), "application/vnd.ms-excel", `${fileBase}.xls`);
}

/** A Word document with the report as a styled table. */
export function downloadWord(fileBase: string, doc: ExportDoc): void {
  save(wordHtml(doc), "application/msword", `${fileBase}.doc`);
}

/**
 * Opens the print dialog, where the report can be saved as PDF. The report is printed from a hidden frame in the
 * same page: a pop-up window is blocked by many browsers, and on phones it often prints blank.
 */
export function printPdf(doc: ExportDoc): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1100px;height:800px;border:0;";
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const page = frame.contentDocument;
  if (!win || !page) {
    frame.remove();
    return;
  }
  page.open();
  page.write(
    `<html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>@page{size:A4 landscape;margin:12mm}${STYLE}</style></head><body>${body(doc)}</body></html>`,
  );
  page.close();
  const remove = () => frame.remove();
  win.addEventListener("afterprint", () => setTimeout(remove, 500));
  // Give the table a moment to lay out before the dialog opens; drop the frame even if the dialog never reports back.
  setTimeout(() => {
    win.focus();
    win.print();
    setTimeout(remove, 120_000);
  }, 350);
}
