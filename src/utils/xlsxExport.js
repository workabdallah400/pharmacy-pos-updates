/**
 * Real Excel (.xlsx) export helpers.
 *
 * The app used to label CSV downloads as "Excel"; this module writes actual
 * OOXML workbooks with the SheetJS library that is already part of the bundle.
 */
import * as XLSX from 'xlsx';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function normalizeFilename(filename) {
  const base = String(filename || 'export').replace(/\.(csv|xls|xlsx)$/i, '');
  return `${base}.xlsx`;
}

function cellValue(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}

/** Export a header array + array-of-arrays rows as a real .xlsx workbook. */
export function downloadXlsxRows(filename, headers = [], rows = [], sheetName = 'Data') {
  const worksheet = XLSX.utils.aoa_to_sheet([
    headers.map((h) => cellValue(h)),
    ...rows.map((row) => (Array.isArray(row) ? row : []).map(cellValue))
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, String(sheetName || 'Data').slice(0, 31));
  const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  triggerDownload(
    new Blob([data], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }),
    normalizeFilename(filename)
  );
}

/**
 * Export `{ key, label }` columns over object rows (same signature the old
 * printTable.downloadCsv used) as a real .xlsx workbook.
 */
export function downloadXlsx(filename, columns = [], rows = [], sheetName = 'Data') {
  const safeColumns = Array.isArray(columns) ? columns : [];
  const headers = safeColumns.map((c) => c.label ?? c.key ?? '');
  const body = (Array.isArray(rows) ? rows : []).map((row) =>
    safeColumns.map((c) => cellValue(row ? row[c.key] : ''))
  );
  downloadXlsxRows(filename, headers, body, sheetName);
}