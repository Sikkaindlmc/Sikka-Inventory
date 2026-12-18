import { z } from "zod";
import { isBinToBinTransfer, isConversionTransitType } from "@/lib/transitType";

type TransactionIdentity = {
  stackCardId?: unknown;
  plantCode: string;
  binNo: string;
  materialId: unknown;
  category: string;
};

export const transactionDeleteConfirmationSchema = z.object({
  confirmation: z.string().trim().refine(value => normalizeDeleteConfirmation(value) === "delete", "Confirmation text must be Delete.")
}).strict();

export function normalizeDeleteConfirmation(value: string) {
  return value.trim().toLowerCase();
}

export function assertTransactionDeleteAdmin(role: string) {
  if (role !== "admin") throw new Error("FORBIDDEN");
}

type TransactionAccessRecord = {
  type: string;
  createdBy?: { userId?: unknown };
};

function assertTransactionOwner(role: string, userId: string, transaction: TransactionAccessRecord) {
  if (role === "admin") return;
  if (transaction.type !== "OPENING" && String(transaction.createdBy?.userId || "") === userId) return;
  throw new Error("FORBIDDEN");
}

export function assertTransactionEditAccess(role: string, userId: string, transaction: TransactionAccessRecord) {
  assertTransactionOwner(role, userId, transaction);
}

export function isBinTransferDestination(transaction: {
  type: string;
  transitType?: string;
  transferOutwardId?: unknown;
}) {
  return transaction.type === "INWARD" &&
    Boolean(transaction.transferOutwardId) &&
    isBinToBinTransfer(transaction.transitType || "");
}

export function isConversionDestination(transaction: {
  type: string;
  conversionOutwardId?: unknown;
}) {
  return transaction.type === "INWARD" && Boolean(transaction.conversionOutwardId);
}

export function isConversionTransaction(transaction: {
  type: string;
  transitType?: string;
  conversionOutwardId?: unknown;
}) {
  return Boolean(transaction.conversionOutwardId) ||
    (transaction.type === "OUTWARD" && isConversionTransitType(transaction.transitType || ""));
}

export function associatedTransactionFilter(transaction: TransactionIdentity, resolvedStackCardId?: unknown) {
  const identity = {
    plantCode: transaction.plantCode,
    binNo: transaction.binNo,
    materialId: transaction.materialId,
    category: transaction.category
  };
  const unlinkedTransactions = { ...identity, stackCardId: { $in: [null] } };
  const stackCardId = resolvedStackCardId ?? transaction.stackCardId;
  return stackCardId === undefined || stackCardId === null
    ? unlinkedTransactions
    : { $or: [{ stackCardId }, unlinkedTransactions] };
}

export function transactionLockKey(transaction: TransactionIdentity) {
  if (transaction.stackCardId !== undefined && transaction.stackCardId !== null) {
    return String(transaction.stackCardId);
  }
  return `legacy:${JSON.stringify([
    transaction.plantCode,
    transaction.binNo,
    String(transaction.materialId),
    transaction.category
  ])}`;
}

export function countRelatedMovements(transactions: Array<{ _id: unknown; type: string }>, openingId: unknown) {
  return transactions.filter(transaction =>
    String(transaction._id) !== String(openingId) &&
    (transaction.type === "INWARD" || transaction.type === "OUTWARD")
  ).length;
}
