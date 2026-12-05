import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { formatBinCode, parseBinCode } from "@/lib/binCode";
import { isDuplicateKeyError, STACK_CARD_DUPLICATE_MESSAGE, stackCardDuplicateFields } from "@/lib/duplicateValidation";
import { BinRange, Material, Plant, StackCard, Transaction, TransactionAudit, TransitTypeEntry } from "@/lib/models";
import { negativeBalanceDate } from "@/lib/stockCalc";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { isInternalTransfer } from "@/lib/transitType";
import { convertQuantity } from "@/lib/weightCalc";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter } from "@/lib/materialPlants";
import {
  associatedTransactionFilter, assertTransactionDeleteAccess, assertTransactionEditAccess, countRelatedMovements,
  transactionDeleteConfirmationSchema, transactionLockKey
} from "@/lib/transactionDeletion";

type Context = { params: { id: string } };
const editSchema = z.object({
  plantCode: z.string().trim().min(1).optional(),
  materialId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  category: z.string().trim().min(1).optional(),
  dateTime: z.coerce.date().optional(),
  qty: z.coerce.number().positive().optional(),
  transitType: z.string().trim().min(1).max(100).optional(),
  truckNo: z.string().trim().max(80).optional(),
  documentNo: z.string().trim().max(80).optional(),
}).strict().refine(value => Object.keys(value).length > 0, "Provide at least one entry change.");
function negativeBalanceMessage(date: Date | string) {
  const formatted = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(date));
  return `This change would make the running balance negative on ${formatted}.`;
}

function valuesEqual(left: unknown, right: unknown) {
  if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime();
  if (left instanceof mongoose.Types.ObjectId || right instanceof mongoose.Types.ObjectId) return String(left) === String(right);
  return Object.is(left, right);
}

function setTracked(document: mongoose.Document, key: string, value: unknown, previous: Record<string, unknown>, next: Record<string, unknown>) {
  const current = document.get(key);
  if (valuesEqual(current, value)) return;
  if (!(key in previous)) previous[key] = current;
  next[key] = value;
  document.set(key, value);
}

async function patchHandler(request: Request, context: Context) {
  try {
    const user = await requireUser("inventory");
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Transaction not found.");
    await connectDB();
    const target = await Transaction.findById(context.params.id)
      .select("stackCardId type plantCode binNo materialId category createdBy.userId").lean();
    if (!target) throw new Error("Transaction not found.");
    allowedPlantFilter(user, target.plantCode);
    assertTransactionEditAccess(user.role, user.id, target);
    const input = editSchema.parse(await request.json());
    if (user.role !== "admin" && ["plantCode", "materialId", "category"].some(key => key in input)) {
      throw new Error("FORBIDDEN");
    }
    const lockCard = target.stackCardId
      ? await StackCard.findById(target.stackCardId).select("_id").lean()
      : await StackCard.findOne({
        plantCode: target.plantCode, binNo: target.binNo, materialId: target.materialId, category: target.category
      }).select("_id").lean();
    if (!lockCard) throw new Error("Stack Card not found.");
    const lockKey = String(lockCard._id);
    await initializeStockLock(lockKey);
    const session = await mongoose.startSession();
    let updated: unknown;
    try {
      await session.withTransaction(async () => {
        await acquireStockLock(lockKey, session);
        const stackCard = await StackCard.findById(lockKey).session(session);
        if (!stackCard) throw new Error("Stack Card not found.");
        const transactions = await Transaction.find(associatedTransactionFilter(target, stackCard._id)).session(session);
        const transaction = transactions.find(row => String(row._id) === context.params.id);
        if (!transaction) throw new Error("Transaction not found.");
        assertTransactionEditAccess(user.role, user.id, transaction);
        if (transaction.isDeleted) throw new Error("Deleted transactions cannot be edited.");
        if (input.transitType !== undefined && transaction.type === "OPENING") throw new Error("Opening stock cannot have a Transit Type.");

        const oldMaterial = await Material.findById(stackCard.materialId).session(session);
        if (!oldMaterial) throw new Error("Current Stack Card material not found.");
        const plantCode = (input.plantCode || stackCard.plantCode).toUpperCase();
        const plant = await Plant.findOne({ plantCode, active: true }).session(session);
        if (!plant) throw new Error("Choose an active plant.");
        const materialId = input.materialId || String(stackCard.materialId);
        const material = await Material.findOne({ _id: materialId, ...materialPlantFilter(plantCode), active: true }).session(session);
        if (!material) throw new Error("Choose an active material for this plant.");
        if (input.transitType !== undefined && input.transitType !== transaction.transitType) {
          const configured = await TransitTypeEntry.exists({
            plantCode, materialId: material._id, inventoryType: transaction.type, transitType: input.transitType
          }).session(session);
          if (!configured) throw new Error("Choose a Transit Type configured for this plant, material and inventory type.");
        }
        const category = input.category || stackCard.category;
        if (!material.category.includes(category)) throw new Error("Choose a valid category for this material.");

        const range = await BinRange.findOne({
          plantCode, prefix: stackCard.binPrefix, active: true,
          fromSequence: { $lte: stackCard.binSequence }, toSequence: { $gte: stackCard.binSequence }
        }).session(session);
        if (!range) throw new Error("This BIN is not registered for the selected plant.");
        const binNo = formatBinCode(stackCard.binPrefix, stackCard.binSequence, parseBinCode(range.from).suffixWidth);
        const duplicateFields = stackCardDuplicateFields(binNo, material.materialCode, category);
        const duplicate = await StackCard.exists({ ...duplicateFields, _id: { $ne: stackCard._id } }).session(session);
        if (duplicate) throw new Error(STACK_CARD_DUPLICATE_MESSAGE);
        const nextTransitType = input.transitType ?? transaction.transitType ?? "";
        const nextTruckNo = nextTransitType && isInternalTransfer(nextTransitType)
          ? ""
          : input.truckNo ?? transaction.truckNo ?? "";
        const nextDocumentNo = nextTransitType && isInternalTransfer(nextTransitType)
          ? ""
          : input.documentNo ?? transaction.documentNo ?? "";
        if (transaction.type !== "OPENING") {
          const duplicateEntry = await Transaction.exists({
            _id: { $ne: transaction._id },
            type: { $in: ["INWARD", "OUTWARD"] },
            isDeleted: { $ne: true },
            plantCode,
            dateTime: input.dateTime ?? transaction.dateTime,
            binNo,
            materialId: material._id,
            truckNo: nextTruckNo,
            documentNo: nextDocumentNo
          }).session(session);
          if (duplicateEntry) {
            throw new Error("An entry with the same Plant, date, BIN, Material, Vehicle Number and Document No already exists.");
          }
        }

        const editor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        const editedAt = new Date();
        const materialChanged = String(material._id) !== String(oldMaterial._id);
        const cardPrevious: Record<string, unknown> = {};
        const cardNext: Record<string, unknown> = {};
        setTracked(stackCard, "plantCode", plantCode, cardPrevious, cardNext);
        setTracked(stackCard, "binNo", binNo, cardPrevious, cardNext);
        setTracked(stackCard, "binNoNormalized", duplicateFields.binNoNormalized, cardPrevious, cardNext);
        setTracked(stackCard, "materialId", material._id, cardPrevious, cardNext);
        setTracked(stackCard, "materialCodeNormalized", duplicateFields.materialCodeNormalized, cardPrevious, cardNext);
        setTracked(stackCard, "category", category, cardPrevious, cardNext);
        setTracked(stackCard, "categoryNormalized", duplicateFields.categoryNormalized, cardPrevious, cardNext);
        setTracked(stackCard, "qtyType", material.qtyType, cardPrevious, cardNext);

        if (materialChanged) {
          const openingQty = convertQuantity(stackCard.openingQty, oldMaterial, material);
          setTracked(stackCard, "openingQty", openingQty, cardPrevious, cardNext);
        }

        const auditEntries: Array<Record<string, unknown>> = [];
        for (const row of transactions) {
          const previousValues: Record<string, unknown> = {};
          const newValues: Record<string, unknown> = {};
          setTracked(row, "stackCardId", stackCard._id, previousValues, newValues);
          setTracked(row, "plantCode", plantCode, previousValues, newValues);
          setTracked(row, "binNo", binNo, previousValues, newValues);
          setTracked(row, "binPrefix", stackCard.binPrefix, previousValues, newValues);
          setTracked(row, "binSequence", stackCard.binSequence, previousValues, newValues);
          setTracked(row, "materialId", material._id, previousValues, newValues);
          setTracked(row, "category", category, previousValues, newValues);
          if (materialChanged) {
            setTracked(row, "qty", convertQuantity(row.qty, oldMaterial, material), previousValues, newValues);
            previousValues.material = {
              materialCode: oldMaterial.materialCode, materialName: oldMaterial.materialName,
              qtyType: oldMaterial.qtyType, packWeight: oldMaterial.packWeight
            };
            newValues.material = {
              materialCode: material.materialCode, materialName: material.materialName,
              qtyType: material.qtyType, packWeight: material.packWeight
            };
          }

          if (row._id.equals(transaction._id)) {
            if (input.dateTime) setTracked(row, "dateTime", input.dateTime, previousValues, newValues);
            if (input.qty !== undefined) setTracked(row, "qty", input.qty, previousValues, newValues);
            if (input.transitType !== undefined) setTracked(row, "transitType", input.transitType, previousValues, newValues);
            if (row.transitType && isInternalTransfer(row.transitType)) {
              setTracked(row, "truckNo", "", previousValues, newValues);
              setTracked(row, "documentNo", "", previousValues, newValues);
            } else {
              if (input.truckNo !== undefined) setTracked(row, "truckNo", input.truckNo, previousValues, newValues);
              if (input.documentNo !== undefined) setTracked(row, "documentNo", input.documentNo, previousValues, newValues);
            }
          }

          if (row.type === "OPENING") {
            if (row.qty !== stackCard.openingQty) setTracked(stackCard, "openingQty", row.qty, cardPrevious, cardNext);
            if (row.dateTime.getTime() !== stackCard.openingDateTime.getTime()) setTracked(stackCard, "openingDateTime", row.dateTime, cardPrevious, cardNext);
          }

          if (Object.keys(previousValues).length) {
            row.editedBy = editor;
            row.editedAt = editedAt;
            row.editHistory.push({ editedBy: editor, editedAt, previousValues, newValues });
            await row.save({ session });
            auditEntries.push({
              transactionId: row._id, stackCardId: stackCard._id, action: "EDIT", actor: { userId: editor.id, fullName: editor.fullName },
              occurredAt: editedAt, previousValues, newValues
            });
          }
        }

        if (input.qty !== undefined && transaction.type === "OPENING") setTracked(stackCard, "openingQty", input.qty, cardPrevious, cardNext);
        if (input.dateTime && transaction.type === "OPENING") setTracked(stackCard, "openingDateTime", input.dateTime, cardPrevious, cardNext);
        if (input.dateTime && transaction.type !== "OPENING" && input.dateTime < stackCard.openingDateTime) {
          throw new Error("Transaction date cannot be before the Stack Card opening date-time.");
        }
        for (const row of transactions) {
          if (row.type !== "OPENING" && row.dateTime < stackCard.openingDateTime) {
            throw new Error("Transaction date cannot be before the Stack Card opening date-time.");
          }
        }
        const negativeAt = negativeBalanceDate(transactions);
        if (negativeAt) throw new Error(negativeBalanceMessage(negativeAt));

        if (!auditEntries.length) throw new Error("No entry changes were provided.");
        if (Object.keys(cardPrevious).length) {
          stackCard.editedBy = editor;
          stackCard.editedAt = editedAt;
          stackCard.editHistory.push({ editedBy: editor, editedAt, previousValues: cardPrevious, newValues: cardNext });
          await stackCard.save({ session });
        }
        await TransactionAudit.create(auditEntries, { session });
        updated = transaction;
      });
    } finally { await session.endSession(); }
    return NextResponse.json({ item: updated });
  } catch (error) {
    if (isDuplicateKeyError(error)) return apiError(new Error(STACK_CARD_DUPLICATE_MESSAGE));
    return apiError(error);
  }
}

async function deleteHandler(request: Request, context: Context) {
  try {
    const user = await requireUser("inventory");
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Transaction not found.");
    await connectDB();
    const target = await Transaction.findById(context.params.id)
      .select("stackCardId plantCode binNo materialId category type createdBy.userId").lean();
    if (!target) throw new Error("Transaction not found.");
    allowedPlantFilter(user, target.plantCode);
    assertTransactionDeleteAccess(user.role, user.id, target);
    transactionDeleteConfirmationSchema.parse(await request.json());
    const lockCard = target.stackCardId
      ? await StackCard.findById(target.stackCardId).select("_id").lean()
      : await StackCard.findOne({
        plantCode: target.plantCode, binNo: target.binNo, materialId: target.materialId, category: target.category
      }).select("_id").lean();
    const lockKey = transactionLockKey({ ...target, stackCardId: target.stackCardId ?? lockCard?._id });
    await initializeStockLock(lockKey);
    const session = await mongoose.startSession();
    let relatedTransactionCount = 0;
    try {
      await session.withTransaction(async () => {
        await acquireStockLock(lockKey, session);
        const transaction = await Transaction.findById(context.params.id).session(session);
        if (!transaction) throw new Error("Transaction not found.");
        assertTransactionDeleteAccess(user.role, user.id, transaction);
        const identity = {
          plantCode: transaction.plantCode,
          binNo: transaction.binNo,
          materialId: transaction.materialId,
          category: transaction.category
        };
        const stackCard = transaction.stackCardId
          ? await StackCard.findById(transaction.stackCardId).session(session)
          : await StackCard.findOne(identity).session(session);
        const material = await Material.findById(transaction.materialId).session(session);
        const transactionFilter = associatedTransactionFilter(transaction, stackCard?._id);
        const associatedTransactions = await Transaction.find(transactionFilter).session(session);
        if (!associatedTransactions.some(row => row._id.equals(transaction._id))) {
          throw new Error("Transaction changed before deletion. Refresh and retry.");
        }
        const editor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        const occurredAt = new Date();
        const stackCardId = stackCard?._id ?? transaction.stackCardId;
        const materialSnapshot = material ? {
          materialCode: material.materialCode, materialName: material.materialName,
          qtyType: material.qtyType, packWeight: material.packWeight
        } : null;
        const stackCardSnapshot = stackCard ? {
          plantCode: stackCard.plantCode, binNo: stackCard.binNo, category: stackCard.category
        } : null;

        if (transaction.type === "OPENING") {
          relatedTransactionCount = countRelatedMovements(associatedTransactions, transaction._id);
          const audits = associatedTransactions.map(row => ({
            transactionId: row._id,
            ...(stackCardId ? { stackCardId } : {}),
            action: "DELETE" as const,
            actor: { userId: editor.id, fullName: editor.fullName },
            occurredAt,
            previousValues: {
              transaction: row.toObject(),
              material: materialSnapshot,
              stackCard: stackCardSnapshot
            },
            newValues: { deleted: true, permanent: true }
          }));
          await TransactionAudit.create(audits, { session, ordered: true });
          const deleted = await Transaction.deleteMany(transactionFilter).session(session);
          if (deleted.deletedCount !== associatedTransactions.length) {
            throw new Error("Transactions changed during deletion. Refresh and retry.");
          }
          if (stackCard) {
            const deletedCard = await StackCard.deleteOne({ _id: stackCard._id }).session(session);
            if (deletedCard.deletedCount !== 1) throw new Error("Stack Card changed during deletion. Refresh and retry.");
          }
          return;
        }

        const remaining = associatedTransactions.filter(row => !row._id.equals(transaction._id));
        if (transaction.isDeleted) throw new Error("This entry has already been deleted.");
        const negativeAt = negativeBalanceDate(remaining);
        if (negativeAt) throw new Error(negativeBalanceMessage(negativeAt));
        const previousTransaction = transaction.toObject();
        transaction.isDeleted = true;
        transaction.deletedBy = editor;
        transaction.deletedAt = occurredAt;
        await TransactionAudit.create([{
          transactionId: transaction._id,
          ...(stackCardId ? { stackCardId } : {}),
          action: "DELETE", actor: { userId: editor.id, fullName: editor.fullName }, occurredAt,
          previousValues: {
            transaction: previousTransaction,
            material: materialSnapshot,
            stackCard: stackCardSnapshot
          },
          newValues: {
            isDeleted: true, deletedBy: editor, deletedAt: occurredAt
          }
        }], { session });
        await transaction.save({ session });
      });
    } finally { await session.endSession(); }
    const permanent = target.type === "OPENING";
    return NextResponse.json({ deleted: true, permanent, relatedTransactionCount });
  } catch (error) { return apiError(error); }
}

export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(deleteHandler);
