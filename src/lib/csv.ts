export type CsvCell = string | number | boolean | null | undefined

/**
 * Quotes a cell for CSV. Text starting with = + - @ (or tab/CR) would run as a formula
 * when the export is opened in Excel/Sheets, and public form answers end up in exports,
 * so such text is prefixed with an apostrophe. Real numbers are left alone.
 */
export function csvCell(cell: CsvCell): string {
  let text = String(cell ?? "")
  if (typeof cell !== "number" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function toCsv(headers: string[], rows: CsvCell[][]) {
  const all: CsvCell[][] = [headers, ...rows]
  const body = all.map((row) => row.map(csvCell).join(",")).join("\r\n")
  return `\uFEFF${body}`
}

export function csvResponse(filename: string, headers: string[], rows: CsvCell[][]) {
  return new Response(toCsv(headers, rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  })
}

export function isoDate(value: Date | string | null | undefined) {
  return value ? new Date(value).toISOString() : ""
}
