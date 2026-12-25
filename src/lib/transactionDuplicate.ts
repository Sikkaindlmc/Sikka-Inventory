import { normalizeDuplicateValue } from "@/lib/duplicateValidation";

export type DuplicateTransactionType = "INWARD" | "OUTWARD";

export type DuplicateTransactionValues = {
  type: DuplicateTransactionType;
  plantCode: string;
  binNo: string;
  stackCardId: string;
  truckNo: string;
  documentNo: string;
  qty: number;
};

export type ExistingDuplicateTransaction = {
  type: string;
  stackCardId?: unknown;
  plantCode?: string;
  binNo?: string;
  truckNo?: string;
  qty: number;
  documentNo: string;
  dateTime: Date | string;
  createdBy: { fullName: string };
  isDeleted?: boolean;
};

export function shouldCheckTransactionDuplicate(values: { documentNo?: string } & Record<string, unknown>) {
  const truckNo = normalizeDuplicateValue(String(values.truckNo || ""));
  const documentNo = normalizeDuplicateValue(String(values.documentNo || ""));
  return Boolean(truckNo && documentNo);
}

export function transactionDuplicateLockKey(
  type: DuplicateTransactionType,
  plantCode: string,
  binNo: string,
  truckNo = "",
  documentNo = "",
  qty: number | string = ""
) {
  return `transactionDuplicate:${type}:${normalizeDuplicateValue(binNo)}:${normalizeDuplicateValue(truckNo)}:${normalizeDuplicateValue(documentNo)}:${String(Number(qty))}`;
}

export function matchesDuplicateTransaction(
  existing: {
    type: string;
    binNo: string;
    truckNo?: string;
    documentNo: string;
    qty: number;
    isDeleted?: boolean;
  },
  candidate: DuplicateTransactionValues
) {
  return existing.isDeleted !== true &&
    existing.type === candidate.type &&
    normalizeDuplicateValue(existing.truckNo || "") === normalizeDuplicateValue(candidate.truckNo) &&
    normalizeDuplicateValue(existing.documentNo) === normalizeDuplicateValue(candidate.documentNo) &&
    normalizeDuplicateValue(existing.binNo) === normalizeDuplicateValue(candidate.binNo) &&
    Math.abs(existing.qty - candidate.qty) < 1e-9;
}

export function duplicateTransactionMessage(existing: ExistingDuplicateTransaction) {
  const date = new Date(existing.dateTime);
  const userName = existing.createdBy.fullName;
  const documentNo = (existing.documentNo || "").normalize("NFKC").trim().toUpperCase();
  const qty = (existing as { qty?: number }).qty || 0;
  const day = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .format(date).replaceAll(" ", "-");
  return `Duplicate Entry – Document ${documentNo} against already taken entry of Qty ${qty} by user ${userName} on dated ${day}`;
}
