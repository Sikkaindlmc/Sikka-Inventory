import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { formatBinCode, parseBinCode } from "@/lib/binCode";
import { isDuplicateKeyError, STACK_CARD_DUPLICATE_MESSAGE, stackCardDuplicateFields } from "@/lib/duplicateValidation";
import { BinRange, Material, Plant, StackCard, Transaction, TransactionAudit } from "@/lib/models";
import { negativeBalanceDate, negativeWeightDate } from "@/lib/stockCalc";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { isBinToBinTransfer, isInternalTransfer, normalizeTransitType } from "@/lib/transitType";
import { findConfiguredTransitType, transitTypeConfigurationError } from "@/lib/transitTypeConfiguration";
import { convertQuantity } from "@/lib/weightCalc";
import { calculateBinTransfer, transferDocumentLabel } from "@/lib/binTransfer";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter } from "@/lib/materialPlants";
import {
  associatedTransactionFilter, assertTransactionDeleteAccess, assertTransactionEditAccess, countRelatedMovements,
  transactionDeleteConfirmationSchema, transactionLockKey
} from "@/lib/transactionDeletion";

type Context = { params: { id: string } };
const editSchema = z.object({
  plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(),
  materialId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  dateTime: z.coerce.date().optional(),
  qty: z.coerce.number().positive().optional(),
  shortageKg: z.coerce.number().finite().min(0).optional(),
  transitType: z.string().trim().min(1).max(100).transform(value => value.toUpperCase()).optional(),
  truckNo: z.string().trim().max(80).transform(value => value.toUpperCase()).optional(),
  documentNo: z.string().trim().max(80).transform(value => value.toUpperCase()).optional(),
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
      .select("stackCardId type plantCode binNo materialId category createdBy.userId transferOutwardId transferDestinationStackCardId").lean();
    if (!target) throw new Error("Transaction not found.");
    allowedPlantFilter(user, target.plantCode);
    assertTransactionEditAccess(user.role, user.id, target);
    const input = editSchema.parse(await request.json());
    if (user.role !== "admin" && ["plantCode", "materialId"].some(key => key in input)) {
      throw new Error("FORBIDDEN");
    }
    const lockCard = target.stackCardId
      ? await StackCard.findById(target.stackCardId).select("_id").lean()
      : await StackCard.findOne({
        plantCode: target.plantCode, binNo: target.binNo, materialId: target.materialId, category: target.category
      }).select("_id").lean();
    if (!lockCard) throw new Error("Stack Card not found.");
    const linkedOutward = target.transferOutwardId
      ? await Transaction.findById(target.transferOutwardId).select("stackCardId").lean()
      : null;
    const lockKeys = Array.from(new Set([
      String(lockCard._id),
      ...(linkedOutward?.stackCardId ? [String(linkedOutward.stackCardId)] : []),
      ...(target.transferOutwardId ? [String(target.transferOutwardId)] : [])
    ])).sort();
    await Promise.all(lockKeys.map(initializeStockLock));
    const session = await mongoose.startSession();
    let updated: unknown;
    try {
      await session.withTransaction(async () => {
        for (const lockKey of lockKeys) await acquireStockLock(lockKey, session);
        const stackCard = await StackCard.findById(lockCard._id).session(session);
        if (!stackCard) throw new Error("Stack Card not found.");
        const transactions = await Transaction.find(associatedTransactionFilter(target, stackCard._id)).session(session);
        const transaction = transactions.find(row => String(row._id) === context.params.id);
        if (!transaction) throw new Error("Transaction not found.");
        assertTransactionEditAccess(user.role, user.id, transaction);
        if (transaction.isDeleted) throw new Error("Deleted transactions cannot be edited.");
        const isTransferOutward = transaction.type === "OUTWARD" &&
          String(transaction.transferOutwardId || "") === String(transaction._id);
        const transferOutward = transaction.transferOutwardId
          ? await Transaction.findById(transaction.transferOutwardId).session(session)
          : null;
        const isTransferInward = Boolean(transferOutward && !isTransferOutward && transaction.type === "INWARD");
        if (isTransferOutward && !isBinToBinTransfer(transaction.transitType || "")) {
          throw new Error("The linked Outward is not a BIN to BIN transfer.");
        }
        if (transferOutward && ["plantCode", "materialId"].some(key => key in input)) {
          throw new Error("Plant and material cannot be changed on a linked BIN transfer.");
        }
        if (transferOutward && input.transitType !== undefined &&
            normalizeTransitType(input.transitType) !== normalizeTransitType(transaction.transitType || "")) {
          throw new Error("The Transit Type cannot be changed on a linked BIN transfer.");
        }
        if (input.shortageKg !== undefined && !isTransferOutward) {
          throw new Error("Shortage KG can only be edited on an unassigned BIN to BIN Outward.");
        }
        if (isTransferOutward) {
          const assignedInwards = await Transaction.countDocuments({
            transferOutwardId: transaction._id, type: "INWARD", isDeleted: { $ne: true }
          }).session(session);
          if (assignedInwards) {
            throw new Error("This Outward already has destination Inward entries. Reverse the transfer before editing it.");
          }
        }
        if (isTransferInward && transferOutward && input.dateTime && input.dateTime < transferOutward.dateTime) {
          throw new Error("The Inward date cannot be before its Outward transfer.");
        }
        if (input.transitType !== undefined && transaction.type === "OPENING") throw new Error("Opening stock cannot have a Transit Type.");

        const oldMaterial = await Material.findById(stackCard.materialId).session(session);
        if (!oldMaterial) throw new Error("Current Stack Card material not found.");
        const plantCode = (input.plantCode || stackCard.plantCode).toUpperCase();
        const plant = await Plant.findOne({ plantCode, active: true }).session(session);
        if (!plant) throw new Error("Choose an active plant.");
        const materialId = input.materialId || String(stackCard.materialId);
        const material = await Material.findOne({ _id: materialId, ...materialPlantFilter(plantCode), active: true }).session(session);
        if (!material) throw new Error("Choose an active material for this plant.");
        if (input.transitType !== undefined &&
            normalizeTransitType(input.transitType) !== normalizeTransitType(transaction.transitType || "")) {
          const configured = await findConfiguredTransitType({
            plantCode, materialIds: [material._id], inventoryType: transaction.type, transitType: input.transitType, session
          });
          if (!configured) throw transitTypeConfigurationError(plantCode, material.materialCode, transaction.type, input.transitType);
        }
        const category = stackCard.category;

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
        const nextQty = input.qty ?? transaction.qty;
        const nextShortageKg = input.shortageKg ?? transaction.shortageKg ?? 0;
        const transferAccounting = isTransferOutward
          ? calculateBinTransfer(nextQty, nextShortageKg, material.qtyType, material.packWeight)
          : null;
        const nextTruckNo = (isTransferOutward
          ? nextShortageKg > 0 ? `LOSS - ${nextShortageKg} KG` : ""
          : isTransferInward || (nextTransitType && isInternalTransfer(nextTransitType))
          ? ""
          : input.truckNo ?? transaction.truckNo ?? "").toUpperCase();
        const nextDocumentNo = (isTransferOutward
          ? transferDocumentLabel([], nextQty)
          : isTransferInward
            ? `FROM BIN - ${transferOutward?.binNo || ""}`
          : nextTransitType && isInternalTransfer(nextTransitType)
            ? ""
          : input.documentNo ?? transaction.documentNo ?? "").toUpperCase();
        if (transaction.type !== "OPENING" && !transferOutward) {
          const duplicateEntry = await Transaction.exists({
            _id: { $ne: transaction._id },
            type: { $in: ["INWARD", "OUTWARD"] },
            isDeleted: { $ne: true },
            dateTime: input.dateTime ?? transaction.dateTime,
            materialId: material._id,
            $expr: {
              $and: [
                { $eq: [{ $toUpper: { $ifNull: ["$plantCode", ""] } }, plantCode] },
                { $eq: [{ $toUpper: { $ifNull: ["$binNo", ""] } }, binNo] },
                { $eq: [{ $toUpper: { $ifNull: ["$truckNo", ""] } }, nextTruckNo] },
                { $eq: [{ $toUpper: { $ifNull: ["$documentNo", ""] } }, nextDocumentNo] }
              ]
            }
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
            if (transferAccounting) {
              setTracked(row, "balanceQtyDelta", transferAccounting.balanceQtyDelta, previousValues, newValues);
              setTracked(row, "weightKg", transferAccounting.netWeightKg, previousValues, newValues);
              setTracked(row, "shortageKg", nextShortageKg, previousValues, newValues);
            } else if (isTransferInward && transferOutward) {
              const linkedInwards = await Transaction.find({
                transferOutwardId: transferOutward._id, type: "INWARD", isDeleted: { $ne: true }
              }).session(session);
              const otherInwards = linkedInwards.filter(inward => !inward._id.equals(row._id));
              const otherQty = otherInwards.reduce((total, inward) => total + inward.qty, 0);
              if (otherQty + nextQty - transferOutward.qty > 1e-8) {
                throw new Error("The edited Inward quantity would exceed the original Outward transfer quantity.");
              }
              const otherWeight = otherInwards.reduce((total, inward) => total + (inward.weightKg || 0), 0);
              const nextWeight = Math.abs(otherQty + nextQty - transferOutward.qty) < 1e-8
                ? Math.max(0, (transferOutward.weightKg || 0) - otherWeight)
                : (transferOutward.weightKg || 0) * nextQty / transferOutward.qty;
              setTracked(row, "balanceQtyDelta", nextQty, previousValues, newValues);
              setTracked(row, "weightKg", nextWeight, previousValues, newValues);
            }
            if (input.transitType !== undefined) setTracked(row, "transitType", input.transitType, previousValues, newValues);
            if (isTransferOutward || isTransferInward) {
              setTracked(row, "truckNo", nextTruckNo, previousValues, newValues);
              setTracked(row, "documentNo", nextDocumentNo, previousValues, newValues);
            } else if (row.transitType && isInternalTransfer(row.transitType)) {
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
        if (isTransferInward && transferOutward) {
          const linkedInwards = await Transaction.find({
            transferOutwardId: transferOutward._id, type: "INWARD", isDeleted: { $ne: true }
          }).session(session);
          const destinationIds = Array.from(new Set(linkedInwards.map(inward =>
            String(inward.transferDestinationStackCardId || inward.stackCardId)
          )));
          const destinationCards = await StackCard.find({ _id: { $in: destinationIds } }).session(session).lean();
          const destinationById = new Map(destinationCards.map(card => [String(card._id), card]));
          const grouped = new Map<string, { binNo: string; qty: number }>();
          for (const inward of linkedInwards) {
            const destinationId = String(inward.transferDestinationStackCardId || inward.stackCardId);
            const destination = destinationById.get(destinationId);
            if (!destination) continue;
            const current = grouped.get(destinationId) || { binNo: destination.binNo, qty: 0 };
            current.qty += inward.qty;
            grouped.set(destinationId, current);
          }
          const allocatedQty = linkedInwards.reduce((total, inward) => total + inward.qty, 0);
          const nextDocumentNo = transferDocumentLabel(Array.from(grouped.values()), Math.max(0, transferOutward.qty - allocatedQty));
          if (nextDocumentNo !== transferOutward.documentNo) {
            const previousValues = { documentNo: transferOutward.documentNo };
            const newValues = { documentNo: nextDocumentNo, allocatedQty };
            transferOutward.documentNo = nextDocumentNo;
            transferOutward.editedBy = editor;
            transferOutward.editedAt = editedAt;
            transferOutward.editHistory.push({ editedBy: editor, editedAt, previousValues, newValues });
            await transferOutward.save({ session });
            auditEntries.push({
              transactionId: transferOutward._id, stackCardId: transferOutward.stackCardId, action: "TRANSFER",
              actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
              previousValues, newValues
            });
          }
        }
        const negativeAt = negativeBalanceDate(transactions);
        if (negativeAt) throw new Error(negativeBalanceMessage(negativeAt));
        const negativeWeightAt = negativeWeightDate(transactions, material.qtyType, material.packWeight);
        if (negativeWeightAt) throw new Error(`This change would make the running stock weight negative on ${new Date(negativeWeightAt).toLocaleDateString("en-GB")}.`);

        if (!auditEntries.length) throw new Error("No entry changes were provided.");
        if (Object.keys(cardPrevious).length) {
          stackCard.editedBy = editor;
          stackCard.editedAt = editedAt;
          stackCard.editHistory.push({ editedBy: editor, editedAt, previousValues: cardPrevious, newValues: cardNext });
          await stackCard.save({ session });
        }
        await TransactionAudit.create(auditEntries, { session, ordered: true });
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
      .select("stackCardId plantCode binNo materialId category type createdBy.userId transferOutwardId").lean();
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
    const transferParent = target.transferOutwardId
      ? await Transaction.findById(target.transferOutwardId).select("stackCardId type").lean()
      : null;
    const transferChildren = target.type === "OUTWARD" && String(target.transferOutwardId || "") === context.params.id
      ? await Transaction.find({ transferOutwardId: target.transferOutwardId, type: "INWARD", isDeleted: { $ne: true } })
        .select("stackCardId").lean()
      : [];
    const lockKeys = Array.from(new Set([
      lockKey,
      ...(target.transferOutwardId ? [String(target.transferOutwardId)] : []),
      ...(transferParent?.stackCardId ? [String(transferParent.stackCardId)] : []),
      ...transferChildren.map(child => String(child.stackCardId))
    ])).sort();
    await Promise.all(lockKeys.map(initializeStockLock));
    const session = await mongoose.startSession();
    let relatedTransactionCount = 0;
    try {
      await session.withTransaction(async () => {
        for (const id of lockKeys) await acquireStockLock(id, session);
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
        const isTransferOutward = transaction.type === "OUTWARD" &&
          String(transaction.transferOutwardId || "") === String(transaction._id);
        const parentOutward = !isTransferOutward && transaction.transferOutwardId
          ? await Transaction.findById(transaction.transferOutwardId).session(session)
          : null;
        if (parentOutward && (parentOutward.type !== "OUTWARD" || parentOutward.isDeleted)) {
          throw new Error("The linked Outward transfer is no longer active.");
        }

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

        if (transaction.isDeleted) throw new Error("This entry has already been deleted.");
        const transferInwards = isTransferOutward
          ? await Transaction.find({
            transferOutwardId: transaction._id, type: "INWARD", isDeleted: { $ne: true }
          }).session(session)
          : [];
        const lockedIds = new Set(lockKeys);
        if (transferInwards.some(inward =>
          !lockedIds.has(String(inward.transferDestinationStackCardId || inward.stackCardId))
        )) {
          throw new Error("This transfer changed while deleting. Refresh and retry.");
        }
        const deletedIds = new Set([String(transaction._id), ...transferInwards.map(row => String(row._id))]);
        const remaining = associatedTransactions.filter(row => !deletedIds.has(String(row._id)));
        const negativeAt = negativeBalanceDate(remaining);
        if (negativeAt) throw new Error(negativeBalanceMessage(negativeAt));
        const negativeWeightAt = material
          ? negativeWeightDate(remaining, material.qtyType, material.packWeight)
          : null;
        if (negativeWeightAt) throw new Error(`This deletion would make the running stock weight negative on ${new Date(negativeWeightAt).toLocaleDateString("en-GB")}.`);
        for (const inward of transferInwards) {
          const destinationId = inward.transferDestinationStackCardId || inward.stackCardId;
          const destinationCard = await StackCard.findById(destinationId).session(session);
          const destinationMaterial = await Material.findById(inward.materialId).session(session);
          if (!destinationCard || !destinationMaterial) throw new Error("A destination Stack Card or material is missing.");
          const destinationRows = await Transaction.find({ stackCardId: destinationCard._id }).session(session);
          const destinationRemaining = destinationRows.filter(row => !deletedIds.has(String(row._id)));
          const destinationNegativeAt = negativeBalanceDate(destinationRemaining);
          if (destinationNegativeAt) throw new Error(`Reversing the transfer would make destination BIN ${destinationCard.binNo} negative on ${new Date(destinationNegativeAt).toLocaleDateString("en-GB")}.`);
          const destinationNegativeWeightAt = negativeWeightDate(
            destinationRemaining, destinationMaterial.qtyType, destinationMaterial.packWeight
          );
          if (destinationNegativeWeightAt) throw new Error(`Reversing the transfer would make destination BIN ${destinationCard.binNo} weight negative on ${new Date(destinationNegativeWeightAt).toLocaleDateString("en-GB")}.`);
        }

        const rowsToDelete = [transaction, ...transferInwards];
        const audits = rowsToDelete.map(row => {
          const rowMaterialSnapshot = row._id.equals(transaction._id) ? materialSnapshot : material
            ? {
              materialCode: material.materialCode, materialName: material.materialName,
              qtyType: material.qtyType, packWeight: material.packWeight
            }
            : null;
          const rowCardId = row.stackCardId;
          return {
            transactionId: row._id,
            ...(rowCardId ? { stackCardId: rowCardId } : {}),
            action: "DELETE" as const,
            actor: { userId: editor.id, fullName: editor.fullName },
            occurredAt,
            previousValues: {
              transaction: row.toObject(),
              material: rowMaterialSnapshot
            },
            newValues: { isDeleted: true, deletedBy: editor, deletedAt: occurredAt, cascaded: !row._id.equals(transaction._id) }
          };
        });
        for (const row of rowsToDelete) {
          row.isDeleted = true;
          row.deletedBy = editor;
          row.deletedAt = occurredAt;
          await row.save({ session });
        }
        await TransactionAudit.create(audits, { session, ordered: true });

        if (parentOutward) {
          const linkedInwards = await Transaction.find({
            transferOutwardId: parentOutward._id, type: "INWARD", isDeleted: { $ne: true }
          }).session(session);
          const destinationIds = Array.from(new Set(linkedInwards.map(row =>
            String(row.transferDestinationStackCardId || row.stackCardId)
          )));
          const destinationCards = await StackCard.find({ _id: { $in: destinationIds } }).session(session).lean();
          const destinationById = new Map(destinationCards.map(card => [String(card._id), card]));
          const grouped = new Map<string, { binNo: string; qty: number }>();
          for (const row of linkedInwards) {
            const destinationId = String(row.transferDestinationStackCardId || row.stackCardId);
            const destination = destinationById.get(destinationId);
            if (!destination) continue;
            const current = grouped.get(destinationId) || { binNo: destination.binNo, qty: 0 };
            current.qty += row.qty;
            grouped.set(destinationId, current);
          }
          const allocatedQty = linkedInwards.reduce((total, row) => total + row.qty, 0);
          const pendingQty = Math.max(0, parentOutward.qty - allocatedQty);
          const previousValues = { documentNo: parentOutward.documentNo };
          const nextDocumentNo = transferDocumentLabel(Array.from(grouped.values()), pendingQty);
          if (previousValues.documentNo !== nextDocumentNo) {
            parentOutward.documentNo = nextDocumentNo;
            parentOutward.editedBy = editor;
            parentOutward.editedAt = occurredAt;
            parentOutward.editHistory.push({
              editedBy: editor, editedAt: occurredAt, previousValues,
              newValues: { documentNo: nextDocumentNo, allocatedQty, pendingQty }
            });
            await parentOutward.save({ session });
            await TransactionAudit.create([{
              transactionId: parentOutward._id, stackCardId: parentOutward.stackCardId,
              action: "TRANSFER", actor: { userId: editor.id, fullName: editor.fullName }, occurredAt,
              previousValues, newValues: { documentNo: nextDocumentNo, allocatedQty, pendingQty }
            }], { session });
          }
        }
      });
    } finally { await session.endSession(); }
    const permanent = target.type === "OPENING";
    return NextResponse.json({ deleted: true, permanent, relatedTransactionCount });
  } catch (error) { return apiError(error); }
}

export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(deleteHandler);
