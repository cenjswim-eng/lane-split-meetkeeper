/**
 * Shared safety helpers for CSV and XML SpreadsheetML exports.
 * Prevents formula injection (CWE-1236) and XML markup injection in Excel/Sheets/LibreOffice.
 */

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function neutralizeSpreadsheetFormula(value: unknown): string {
  const raw = String(value ?? "");
  return FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
}

export function sanitizeCsvCell(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const safe = neutralizeSpreadsheetFormula(value).replace(/"/g, '""');
  return `"${safe}"`;
}

export function escapeXmlCell(value: unknown): string {
  return neutralizeSpreadsheetFormula(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
