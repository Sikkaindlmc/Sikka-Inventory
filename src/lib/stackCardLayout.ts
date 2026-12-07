export const STACK_CARD_ROWS_PER_PAGE = 20;

export function formatStackCardPageSerial(page: number, totalPages: number) {
  return `Page ${String(page).padStart(2, "0")} of ${String(totalPages).padStart(2, "0")}`;
}

export function splitStackCardRows<T>(rows: T[], pageSize = STACK_CARD_ROWS_PER_PAGE): T[][] {
  const pages: T[][] = [];
  for (let offset = 0; offset < rows.length; offset += pageSize) pages.push(rows.slice(offset, offset + pageSize));
  return pages.length ? pages : [[]];
}

export function stackCardPageCount(rowCounts: number[], pageSize = STACK_CARD_ROWS_PER_PAGE) {
  return rowCounts.reduce((total, rowCount) => total + Math.max(1, Math.ceil(rowCount / pageSize)), 0);
}

export function parseStackCardPageRange(value: string, totalPages: number) {
  const pages = new Set<number>();
  const parts = value.split(",").map(part => part.trim());
  if (!value.trim() || parts.some(part => !part)) throw new Error("Enter a page number or range.");

  for (const part of parts) {
    const match = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw new Error("Use a page number or range, such as 1-2, 4.");
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < start || end > totalPages) {
      throw new Error(`Choose pages between 1 and ${totalPages}.`);
    }
    for (let page = start; page <= end; page += 1) pages.add(page);
  }

  return Array.from(pages).sort((left, right) => left - right);
}
