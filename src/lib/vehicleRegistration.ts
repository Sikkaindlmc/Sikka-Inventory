export const INDIAN_REGISTRATION_STATE_CODES = new Set([
  "AN", "AP", "AR", "AS", "BR", "BH", "CG", "CH", "DD", "DL", "DH", "DN",
  "GA", "GJ", "HR", "HP", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML",
  "MN", "MP", "MZ", "NL", "OD", "OR", "PB", "PY", "RJ", "SK", "TN", "TR",
  "TS", "UK", "UP", "WB"
]);

export const INDIAN_TRUCK_NUMBER_MESSAGE =
  "Enter a valid Indian vehicle registration number (for example RJ14AB1234).";

export function normalizeTruckNumber(value: string) {
  return value.replace(/[\s-]+/g, "").toUpperCase();
}

export function filterTruckNumbersByPrefix(truckNumbers: string[], prefix: string) {
  const normalizedPrefix = normalizeTruckNumber(prefix);
  if (!normalizedPrefix) return [];
  return truckNumbers.filter(truckNo =>
    normalizeTruckNumber(truckNo).startsWith(normalizedPrefix)
  );
}

export function isValidIndianTruckNumber(value: string) {
  const normalized = normalizeTruckNumber(value);
  if (!normalized) return true;
  const match = /^([A-Z]{2})([0-9]{2})([A-Z]{0,3})([0-9]{4})$/.exec(normalized);
  return Boolean(match && INDIAN_REGISTRATION_STATE_CODES.has(match[1]));
}

export function uniqueRecentTruckNumbers(records: Array<{ truckNo: string; dateTime: Date | string }>) {
  const latestByNumber = new Map<string, number>();
  for (const record of records) {
    const truckNo = normalizeTruckNumber(record.truckNo || "");
    if (!truckNo || !isValidIndianTruckNumber(truckNo)) continue;
    const time = new Date(record.dateTime).getTime();
    if (!Number.isFinite(time)) continue;
    const latest = latestByNumber.get(truckNo);
    if (latest === undefined || time > latest) latestByNumber.set(truckNo, time);
  }
  return Array.from(latestByNumber.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([truckNo]) => truckNo);
}

export type TruckKeyboardSection = "state" | "rto" | "series" | "final";
export type TruckKeyboardMode = "text" | "numeric";

export function truckKeyboardSection(value: string, cursor: number) {
  const text = normalizeTruckNumber(value);
  const position = Math.max(0, Math.min(cursor, text.length));
  if (position <= 1) return "state" as TruckKeyboardSection;
  if (position <= 3) return "rto" as TruckKeyboardSection;

  const afterRto = text.slice(4);
  if (/^[0-9]/.test(afterRto)) return "final" as TruckKeyboardSection;
  const seriesLength = (afterRto.match(/^[A-Z]*/)?.[0] || "").length;
  if (seriesLength >= 3 || position >= 7) return "final" as TruckKeyboardSection;
  return "series" as TruckKeyboardSection;
}

export function truckKeyboardMode(value: string, cursor: number): TruckKeyboardMode {
  const section = truckKeyboardSection(value, cursor);
  return section === "state" || section === "series" ? "text" : "numeric";
}
