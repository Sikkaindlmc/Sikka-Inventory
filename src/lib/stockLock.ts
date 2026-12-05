import mongoose from "mongoose";
import { isDuplicateKeyError } from "@/lib/duplicateValidation";
import { StockLock } from "@/lib/models";

function lockId(stackCardId: string) {
  return `stackCard:${stackCardId}`;
}

export async function initializeStockLock(stackCardId: string) {
  try {
    await StockLock.updateOne({ _id: lockId(stackCardId) }, { $setOnInsert: { version: 0 } }, { upsert: true });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
  }
}

export async function acquireStockLock(stackCardId: string, session: mongoose.ClientSession) {
  const result = await StockLock.updateOne({ _id: lockId(stackCardId) }, { $inc: { version: 1 } }, { session });
  if (result.matchedCount !== 1) throw new Error("Unable to lock the stock balance. Please retry.");
}
