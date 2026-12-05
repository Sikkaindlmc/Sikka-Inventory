export const STACK_CARD_ROWS_PER_PAGE = 16;

export function splitStackCardRows<T>(rows: T[], pageSize = STACK_CARD_ROWS_PER_PAGE): T[][] {
  const pages: T[][] = [];
  for (let offset = 0; offset < rows.length; offset += pageSize) pages.push(rows.slice(offset, offset + pageSize));
  return pages.length ? pages : [[]];
}
