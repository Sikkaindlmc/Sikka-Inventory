import { normalizeDuplicateValue } from "@/lib/duplicateValidation";
import { isBinToBinTransfer, normalizeTransitType } from "@/lib/transitType";

export type DuplicateTransactionType = "INWARD" | "OUTWARD";

export type DuplicateTransactionValues = {
  type: DuplicateTransactionType;
  plantCode: string;
  binNo: string;
  truckNo: string;
  documentNo: string;
  qty: number;
};

export type ExistingDuplicateTransaction = Omit<DuplicateTransactionValues, "type"> & {
  type: string;
  dateTime: Date | string;
  createdBy: { fullName: string };
  isDeleted?: boolean;
};

export function shouldCheckTransactionDuplicate(values: Pick<
  DuplicateTransactionValues, "type" | "truckNo" | "documentNo"
> & { transitType: string }) {
  if (!normalizeDuplicateValue(values.truckNo) || !normalizeDuplicateValue(values.documentNo) ||
      isBinToBinTransfer(values.transitType)) return false;
  return values.type === "INWARD" ||
    (values.type === "OUTWARD" && normalizeTransitType(values.transitType) === "DISPATCH");
}

export function transactionDuplicateLockKey(type: DuplicateTransactionType, plantCode: string, binNo: string) {
  return `transactionDuplicate:${type}:${normalizeDuplicateValue(plantCode)}:${normalizeDuplicateValue(binNo)}`;
}

export function matchesDuplicateTransaction(
  existing: Omit<DuplicateTransactionValues, "type"> & { type: string; isDeleted?: boolean },
  candidate: DuplicateTransactionValues
) {
  return existing.isDeleted !== true &&
    existing.type === candidate.type &&
    existing.plantCode === candidate.plantCode &&
    existing.binNo === candidate.binNo &&
    existing.qty === candidate.qty &&
    normalizeDuplicateValue(existing.truckNo) === normalizeDuplicateValue(candidate.truckNo) &&
    normalizeDuplicateValue(existing.documentNo) === normalizeDuplicateValue(candidate.documentNo);
}

export function duplicateTransactionMessage(existing: ExistingDuplicateTransaction) {
  const date = new Date(existing.dateTime);
  const userName = existing.createdBy.fullName;
  return existing.type === "INWARD"
    ? `This entry already taken on ${date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} by ${userName}`
    : `This Outward Entry already taken on ${date.toLocaleDateString("en-IN", { dateStyle: "medium" })} by ${userName}`;
}
