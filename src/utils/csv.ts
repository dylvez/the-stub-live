/**
 * One spreadsheet cell, quoted. A cell that starts with =, +, -, @, a tab or a return is kept
 * as text with a leading apostrophe, so a spreadsheet never runs it as a formula.
 */
export function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Rows as CSV text, lines ending CRLF as spreadsheets expect. */
export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
