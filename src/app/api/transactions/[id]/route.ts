import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { formatBinCode, parseBinCode } from "@/lib/binCode";
import { isDuplicateKeyError, STACK_CARD_DUPLICATE_MESSAGE, stackCardDuplicateFields } from "@/lib/duplicateValidation";
import { BinRange, Material, Plant, StackCard, Transaction, TransactionAudit } from "@/lib/models";
import { calculateRunningBalance, calculateRunningWeight, checkOutwardTimeline, negativeBalanceDate, negativeWeightDate } from "@/lib/stockCalc";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { INVALID_OUTWARD_QUANTITY, isBinToBinTransfer, isConversionTransitType, isInternalTransfer, normalizeTransitType } from "@/lib/transitType";
import { findConfiguredTransitType, transitTypeConfigurationError } from "@/lib/transitTypeConfiguration";
import { convertQuantity } from "@/lib/weightCalc";
import {
  allocateTransferWeight, adjustLastTransferAllocation, assertTransferWeightAvailable, calculateBinTransfer,
  transferDocumentLabel, validateBinTransferAllocations
} from "@/lib/binTransfer";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter } from "@/lib/materialPlants";
import {
  duplicateTransactionMessage, matchesDuplicateTransaction, shouldCheckTransactionDuplicate,
  transactionDuplicateLockKey, type DuplicateTransactionValues
} from "@/lib/transactionDuplicate";
import {
  associatedTransactionFilter, assertTransactionDeleteAdmin, assertTransactionEditAccess, countRelatedMovements,
  isBinTransferDestination, isConversionDestination, isConversionTransaction,
  transactionDeleteConfirmationSchema, transactionLockKey
} from "@/lib/transactionDeletion";

type Context = { params: { id: string } };
const editSchema = z.object({
  plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(),
  materialId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  stackCardId: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
  transferOutwardId: z.string().regex(/^[a-fA-F0-9]{24}$/).nullable().optional(),
  dateTime: z.coerce.date().optional(),
  qty: z.coerce.number().positive().optional(),
  shortageKg: z.coerce.number().finite().min(0).optional(),
  destinationAllocations: z.array(z.object({
    destinationStackCardId: z.string().regex(/^[a-fA-F0-9]{24}$/).transform(value => value.toLowerCase()),
    qty: z.coerce.number().finite().positive()
  }).strict()).max(100).optional(),
  transferVehicleNo: z.string().trim().max(80).transform(value => value.toUpperCase()).optional(),
  transferDocumentNo: z.string().trim().max(80).optional(),
  transitType: z.string().trim().min(1).max(100).transform(value => value.toUpperCase()).optional(),
  truckNo: z.string().trim().max(80).transform(value => value.toUpperCase()).optional(),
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
      .select("stackCardId type plantCode binNo materialId category createdBy.userId transferOutwardId transferDestinationStackCardId conversionOutwardId transitType").lean();
    if (!target) throw new Error("Transaction not found.");
    allowedPlantFilter(user, target.plantCode);
    assertTransactionEditAccess(user.role, user.id, target);
    if (isConversionTransaction(target)) {
      throw new Error("Conversion transactions cannot be edited. Delete the source Outward and record the conversion again.");
    }
    const input = editSchema.parse(await request.json());
    if (user.role !== "admin" && "plantCode" in input) {
      throw new Error("FORBIDDEN");
    }
    const lockCard = target.stackCardId
      ? await StackCard.findById(target.stackCardId).select("_id").lean()
      : await StackCard.findOne({
        plantCode: target.plantCode, binNo: target.binNo, materialId: target.materialId, category: target.category
      }).select("_id").lean();
    if (!lockCard) throw new Error("Stack Card not found.");
    const requestedEntryCardForLock = input.stackCardId
      ? await StackCard.findById(input.stackCardId).select("plantCode binNo").lean()
      : null;
    const duplicateLockKeys = target.type === "INWARD" || target.type === "OUTWARD"
      ? Array.from(new Set([
        transactionDuplicateLockKey(target.type, target.plantCode, target.binNo),
        transactionDuplicateLockKey(
          target.type,
          input.plantCode || requestedEntryCardForLock?.plantCode || target.plantCode,
          requestedEntryCardForLock?.binNo || target.binNo
        )
      ]))
      : [];
    const linkedOutward = target.transferOutwardId
      ? await Transaction.findById(target.transferOutwardId).select("stackCardId").lean()
      : null;
    const requestedTransferOutward = input.transferOutwardId
      ? await Transaction.findById(input.transferOutwardId).select("stackCardId").lean()
      : null;
    const isTargetTransferOutward = target.type === "OUTWARD" &&
      String(target.transferOutwardId || "") === context.params.id;
    const linkedInwardsForLocks = isTargetTransferOutward
      ? await Transaction.find({
        transferOutwardId: target._id, type: "INWARD", isDeleted: { $ne: true }
      }).select("stackCardId transferDestinationStackCardId").lean()
      : [];
    const lockKeys = Array.from(new Set([
      String(lockCard._id),
      ...(linkedOutward?.stackCardId ? [String(linkedOutward.stackCardId)] : []),
      ...(requestedTransferOutward?.stackCardId ? [String(requestedTransferOutward.stackCardId)] : []),
      ...(target.transferOutwardId ? [String(target.transferOutwardId)] : []),
      ...(input.transferOutwardId ? [input.transferOutwardId] : []),
      ...linkedInwardsForLocks.map(inward => String(inward.transferDestinationStackCardId || inward.stackCardId)),
      ...(input.stackCardId ? [input.stackCardId] : []),
      ...(input.destinationAllocations || []).map(allocation => allocation.destinationStackCardId),
      ...duplicateLockKeys
    ])).sort();
    await Promise.all(lockKeys.map(initializeStockLock));
    const session = await mongoose.startSession();
    let updated: unknown;
    try {
      await session.withTransaction(async () => {
        for (const lockKey of lockKeys) await acquireStockLock(lockKey, session);
        const stackCard = await StackCard.findById(lockCard._id).session(session);
        if (!stackCard) throw new Error("Stack Card not found.");
        const entryCard = input.stackCardId
          ? await StackCard.findById(input.stackCardId).session(session)
          : stackCard;
        if (!entryCard || entryCard.plantCode !== stackCard.plantCode) {
          throw new Error("Choose a Stack Card for the entry's Plant.");
        }
        const isEntryMove = !entryCard._id.equals(stackCard._id);
        const transactions = await Transaction.find(associatedTransactionFilter(target, stackCard._id)).session(session);
        const transaction = transactions.find(row => String(row._id) === context.params.id);
        if (!transaction) throw new Error("Transaction not found.");
        assertTransactionEditAccess(user.role, user.id, transaction);
        if (transaction.isDeleted) throw new Error("Deleted transactions cannot be edited.");
        const wasTransferOutward = transaction.type === "OUTWARD" &&
          String(transaction.transferOutwardId || "") === String(transaction._id);
        const previousTransferOutward = transaction.transferOutwardId
          ? await Transaction.findById(transaction.transferOutwardId).session(session)
          : null;
        const effectiveTransferOutwardId = input.transferOutwardId !== undefined
          ? input.transferOutwardId
          : transaction.transferOutwardId;
        const transferOutward = effectiveTransferOutwardId
          ? await Transaction.findById(effectiveTransferOutwardId).session(session)
          : null;
        const nextTransitType = input.transitType ?? transaction.transitType ?? "";
        const isTransferOutward = transaction.type === "OUTWARD" && isBinToBinTransfer(nextTransitType);
        const wasTransferInward = Boolean(previousTransferOutward && transaction.type === "INWARD" &&
          isBinToBinTransfer(transaction.transitType || ""));
        const isTransferInward = Boolean(transferOutward && transaction.type === "INWARD" &&
          isBinToBinTransfer(nextTransitType));
        if (input.transferOutwardId && (!isTransferInward || !transferOutward ||
            transferOutward.type !== "OUTWARD" || transferOutward.isDeleted ||
            !isBinToBinTransfer(transferOutward.transitType || ""))) {
          throw new Error("Choose an active BIN to BIN Outward transfer.");
        }
        if (isTransferInward && isEntryMove) {
          throw new Error("Move a BIN to BIN destination entry by editing its source Outward entry.");
        }
        if (!isTransferOutward && (
          input.destinationAllocations !== undefined ||
          input.transferVehicleNo !== undefined ||
          input.transferDocumentNo !== undefined
        )) {
          throw new Error("BIN transfer fields can only be edited on the source Outward entry.");
        }
        if (input.shortageKg !== undefined && !isTransferOutward) {
          throw new Error("Shortage KG can only be edited on a BIN to BIN Outward.");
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
        const materialId = isEntryMove ? String(entryCard.materialId) : input.materialId || String(stackCard.materialId);
        const material = await Material.findOne({ _id: materialId, ...materialPlantFilter(plantCode), active: true }).session(session);
        if (!material) throw new Error("Choose an active material for this plant.");
        if (input.transitType !== undefined &&
            normalizeTransitType(input.transitType) !== normalizeTransitType(transaction.transitType || "")) {
          const configured = await findConfiguredTransitType({
            plantCode, materialIds: [material._id], inventoryType: transaction.type, transitType: input.transitType, session
          });
          if (!configured) throw transitTypeConfigurationError(plantCode, material.materialCode, transaction.type, input.transitType);
        }
        const category = isEntryMove ? entryCard.category : stackCard.category;

        const range = await BinRange.findOne({
          plantCode, prefix: entryCard.binPrefix, active: true,
          fromSequence: { $lte: entryCard.binSequence }, toSequence: { $gte: entryCard.binSequence }
        }).session(session);
        if (!range) throw new Error("This BIN is not registered for the selected plant.");
        const binNo = formatBinCode(entryCard.binPrefix, entryCard.binSequence, parseBinCode(range.from).suffixWidth);
        const duplicateFields = stackCardDuplicateFields(binNo, material.materialCode, category);
        const duplicate = isEntryMove ? false : await StackCard.exists({ ...duplicateFields, _id: { $ne: stackCard._id } }).session(session);
        if (duplicate) throw new Error(STACK_CARD_DUPLICATE_MESSAGE);
        const nextQty = input.qty ?? transaction.qty;
        const nextShortageKg = input.shortageKg ?? transaction.shortageKg ?? 0;
        const nextTransferVehicleNo = input.transferVehicleNo ?? transaction.transferVehicleNo ?? "";
        const nextTransferDocumentNo = input.transferDocumentNo ?? transaction.transferDocumentNo ?? "";
        let transferAccounting = isTransferOutward
          ? calculateBinTransfer(nextQty, nextShortageKg, material.qtyType, material.packWeight)
          : null;
        const existingTransferInwards = wasTransferOutward || transferAccounting
          ? await Transaction.find({
            transferOutwardId: transaction._id, type: "INWARD", isDeleted: { $ne: true }
          }).session(session)
          : [];
        const existingAllocationTotals = new Map<string, number>();
        for (const inward of existingTransferInwards) {
          const destinationId = String(inward.transferDestinationStackCardId || inward.stackCardId);
          existingAllocationTotals.set(destinationId, (existingAllocationTotals.get(destinationId) || 0) + inward.qty);
        }
        const savedAllocations = existingAllocationTotals.size
          ? Array.from(existingAllocationTotals, ([destinationStackCardId, qty]) => ({ destinationStackCardId, qty }))
          : (transaction.transferInitialAllocations || []).map(allocation => ({
            destinationStackCardId: String(allocation.stackCardId), qty: allocation.qty
          }));
        const requestedAllocations = transferAccounting
          ? input.destinationAllocations ?? savedAllocations
          : [];
        const transferAllocations = transferAccounting
          ? adjustLastTransferAllocation(transferAccounting.moveQty, requestedAllocations)
          : [];
        if (transferAccounting) validateBinTransferAllocations(transferAccounting.moveQty, transferAllocations);
        const destinationIds = Array.from(new Set(transferAllocations.map(allocation => allocation.destinationStackCardId)));
        const destinationCards = destinationIds.length
          ? await StackCard.find({ _id: { $in: destinationIds } }).session(session)
          : [];
        if (destinationCards.length !== destinationIds.length) throw new Error("Choose active destination Stack Cards.");
        const previouslyLinkedCardIds = new Set(existingTransferInwards.map(inward =>
          String(inward.transferDestinationStackCardId || inward.stackCardId)
        ));
        const activeDestinationRanges = destinationIds.some(id => !previouslyLinkedCardIds.has(id))
          ? await BinRange.find({ plantCode, active: true })
            .select("plantCode prefix fromSequence toSequence").session(session).lean()
          : [];
        for (const destination of destinationCards) {
          if (destination._id.equals(entryCard._id) || destination.plantCode !== plantCode ||
              !destination.materialId.equals(material._id)) {
            throw new Error("Choose a destination Stack Card for the same plant and material.");
          }
          if (!previouslyLinkedCardIds.has(String(destination._id)) && !activeDestinationRanges.some(range =>
            range.plantCode === destination.plantCode && range.prefix === destination.binPrefix &&
            destination.binSequence >= range.fromSequence && destination.binSequence <= range.toSequence
          )) {
            throw new Error(`Destination BIN ${destination.binNo} is not active for this plant.`);
          }
        }
        if (transferAccounting) {
          const movementDate = input.dateTime ?? transaction.dateTime;
          const priorTransactions = isEntryMove
            ? await Transaction.find({ stackCardId: entryCard._id, dateTime: { $lt: movementDate } }).session(session)
            : transactions.filter(row => !row._id.equals(transaction._id) && row.dateTime < movementDate);
          const priorWeightKg = (calculateRunningWeight(priorTransactions, material.qtyType, material.packWeight)
            .at(-1)?.balanceWeight ?? 0) * 1000;
          assertTransferWeightAvailable(transferAccounting.grossWeightKg, priorWeightKg);
        }
        const allocatedWeights = transferAccounting
          ? allocateTransferWeight(transferAccounting.netWeightKg, transferAccounting.moveQty, transferAllocations)
          : [];
        const destinationById = new Map(destinationCards.map(card => [String(card._id), card]));
        const transferDestinationSummary = allocatedWeights.map(allocation => {
          const destination = destinationById.get(allocation.destinationStackCardId);
          if (!destination) throw new Error("Choose a valid destination Stack Card.");
          return { binNo: destination.binNo, qty: allocation.qty };
        });
        const nextTruckNo = (isTransferOutward
          ? nextShortageKg > 0 ? `LOSS - ${nextShortageKg} KG` : ""
          : isTransferInward
            ? ""
            : (nextTransitType && isInternalTransfer(nextTransitType))
          ? ""
          : input.truckNo ?? transaction.truckNo ?? "").toUpperCase();
        const nextDocumentNo = (isTransferOutward
          ? transferDocumentLabel(transferDestinationSummary, transferAllocations.length ? 0 : transferAccounting?.moveQty || nextQty)
          : isTransferInward
            ? `FROM BIN - ${transferOutward?.binNo || ""}`
          : nextTransitType && isInternalTransfer(nextTransitType)
            ? ""
          : input.documentNo ?? transaction.documentNo ?? "");
        if ((transaction.type === "INWARD" || transaction.type === "OUTWARD") &&
            shouldCheckTransactionDuplicate({
              type: transaction.type, transitType: nextTransitType,
              truckNo: nextTruckNo, documentNo: nextDocumentNo
            })) {
          const duplicateValues: DuplicateTransactionValues = {
            type: transaction.type,
            plantCode,
            binNo,
            truckNo: nextTruckNo,
            documentNo: nextDocumentNo,
            qty: nextQty
          };
          const candidates = await Transaction.find({
            _id: { $ne: transaction._id },
            type: transaction.type,
            isDeleted: { $ne: true },
            plantCode,
            binNo,
            qty: nextQty
          }).select("_id type plantCode binNo truckNo documentNo qty dateTime createdBy.fullName")
            .sort({ dateTime: 1, _id: 1 }).session(session).lean();
          const duplicate = candidates.find(candidate =>
            matchesDuplicateTransaction(candidate, duplicateValues)
          );
          if (duplicate) throw new Error(duplicateTransactionMessage(duplicate));
        }

        const editor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        const editedAt = new Date();
        const sourceDateChanged = isTransferOutward && input.dateTime !== undefined &&
          input.dateTime.getTime() !== transaction.dateTime.getTime();
        const sourceVehicleChanged = isTransferOutward && input.transferVehicleNo !== undefined &&
          input.transferVehicleNo !== (transaction.transferVehicleNo || "");
        const sourceDocumentChanged = isTransferOutward && input.transferDocumentNo !== undefined &&
          input.transferDocumentNo !== (transaction.transferDocumentNo || "");
        const materialChanged = String(material._id) !== String(oldMaterial._id);
        const cardPrevious: Record<string, unknown> = {};
        const cardNext: Record<string, unknown> = {};
        if (!isEntryMove) {
          setTracked(stackCard, "plantCode", plantCode, cardPrevious, cardNext);
          setTracked(stackCard, "binNo", binNo, cardPrevious, cardNext);
          setTracked(stackCard, "binNoNormalized", duplicateFields.binNoNormalized, cardPrevious, cardNext);
          setTracked(stackCard, "materialId", material._id, cardPrevious, cardNext);
          setTracked(stackCard, "materialCodeNormalized", duplicateFields.materialCodeNormalized, cardPrevious, cardNext);
          setTracked(stackCard, "qtyType", material.qtyType, cardPrevious, cardNext);
        }

        if (materialChanged && !isEntryMove) {
          const openingQty = convertQuantity(stackCard.openingQty, oldMaterial, material);
          setTracked(stackCard, "openingQty", openingQty, cardPrevious, cardNext);
        }

        const auditEntries: Array<Record<string, unknown>> = [];
        for (const row of transactions) {
          if (isEntryMove && !row._id.equals(transaction._id)) continue;
          const previousValues: Record<string, unknown> = {};
          const newValues: Record<string, unknown> = {};
          const rowCard = isEntryMove && row._id.equals(transaction._id) ? entryCard : stackCard;
          setTracked(row, "stackCardId", rowCard._id, previousValues, newValues);
          setTracked(row, "plantCode", plantCode, previousValues, newValues);
          setTracked(row, "binNo", binNo, previousValues, newValues);
          setTracked(row, "binPrefix", rowCard.binPrefix, previousValues, newValues);
          setTracked(row, "binSequence", rowCard.binSequence, previousValues, newValues);
          setTracked(row, "materialId", material._id, previousValues, newValues);
          setTracked(row, "category", category, previousValues, newValues);
          if (materialChanged && !isEntryMove) {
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
            if (input.qty !== undefined || isEntryMove) setTracked(row, "qty", nextQty, previousValues, newValues);
            if (transferAccounting) {
              setTracked(row, "balanceQtyDelta", transferAccounting.balanceQtyDelta, previousValues, newValues);
              setTracked(row, "weightKg", transferAccounting.netWeightKg, previousValues, newValues);
              setTracked(row, "shortageKg", nextShortageKg, previousValues, newValues);
              setTracked(row, "transferMoveQty", transferAccounting.moveQty, previousValues, newValues);
              setTracked(row, "transferOutwardId", row._id, previousValues, newValues);
              setTracked(row, "transferVehicleNo", nextTransferVehicleNo, previousValues, newValues);
              setTracked(row, "transferDocumentNo", nextTransferDocumentNo, previousValues, newValues);
              const nextAllocations = transferAllocations.map(allocation => ({
                stackCardId: new mongoose.Types.ObjectId(allocation.destinationStackCardId),
                qty: allocation.qty
              }));
              const existingAllocationValues = (row.transferInitialAllocations || []).map(allocation => [
                String(allocation.stackCardId), allocation.qty
              ]);
              const nextAllocationValues = nextAllocations.map(allocation => [
                String(allocation.stackCardId), allocation.qty
              ]);
              if (JSON.stringify(existingAllocationValues) !== JSON.stringify(nextAllocationValues)) {
                setTracked(row, "transferInitialAllocations", nextAllocations, previousValues, newValues);
              }
            } else if (wasTransferOutward) {
              setTracked(row, "balanceQtyDelta", undefined, previousValues, newValues);
              setTracked(row, "weightKg", undefined, previousValues, newValues);
              setTracked(row, "shortageKg", undefined, previousValues, newValues);
              setTracked(row, "transferMoveQty", undefined, previousValues, newValues);
              setTracked(row, "transferOutwardId", undefined, previousValues, newValues);
              setTracked(row, "transferInitialAllocations", undefined, previousValues, newValues);
              setTracked(row, "transferVehicleNo", "", previousValues, newValues);
              setTracked(row, "transferDocumentNo", "", previousValues, newValues);
            } else if (wasTransferInward && !isTransferInward) {
              setTracked(row, "balanceQtyDelta", undefined, previousValues, newValues);
              setTracked(row, "weightKg", undefined, previousValues, newValues);
              setTracked(row, "shortageKg", undefined, previousValues, newValues);
              setTracked(row, "transferOutwardId", undefined, previousValues, newValues);
              setTracked(row, "transferDestinationStackCardId", undefined, previousValues, newValues);
              setTracked(row, "transferVehicleNo", "", previousValues, newValues);
              setTracked(row, "transferDocumentNo", "", previousValues, newValues);
            } else if (isTransferInward && transferOutward) {
              const linkedInwards = await Transaction.find({
                transferOutwardId: transferOutward._id, type: "INWARD", isDeleted: { $ne: true }
              }).session(session);
              const otherInwards = linkedInwards.filter(inward => !inward._id.equals(row._id));
              const otherQty = otherInwards.reduce((total, inward) => total + inward.qty, 0);
              const transferMoveQty = transferOutward.transferMoveQty ?? transferOutward.qty;
              if (otherQty + nextQty - transferMoveQty > 1e-8) {
                throw new Error("The edited Inward quantity would exceed the pending Outward transfer quantity.");
              }
              const otherWeight = otherInwards.reduce((total, inward) => total + (inward.weightKg || 0), 0);
              const nextWeight = Math.abs(otherQty + nextQty - transferMoveQty) < 1e-8
                ? Math.max(0, (transferOutward.weightKg || 0) - otherWeight)
                : (transferOutward.weightKg || 0) * nextQty / transferMoveQty;
              setTracked(row, "balanceQtyDelta", nextQty, previousValues, newValues);
              setTracked(row, "weightKg", nextWeight, previousValues, newValues);
              setTracked(row, "transferOutwardId", transferOutward._id, previousValues, newValues);
              setTracked(row, "transferDestinationStackCardId", entryCard._id, previousValues, newValues);
              setTracked(row, "transferVehicleNo", nextTruckNo, previousValues, newValues);
              setTracked(row, "transferDocumentNo", input.documentNo ?? transaction.transferDocumentNo ?? "", previousValues, newValues);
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
              transactionId: row._id, stackCardId: rowCard._id, action: "EDIT", actor: { userId: editor.id, fullName: editor.fullName },
              occurredAt: editedAt, previousValues, newValues
            });
          }
        }

        if (isTransferOutward && transferAccounting) {
          const desiredByDestination = new Map(transferAllocations.map((allocation, index) => [
            allocation.destinationStackCardId,
            { ...allocation, weightKg: allocatedWeights[index]?.weightKg || 0 }
          ]));
          const destinationIds = Array.from(new Set([
            ...existingTransferInwards.map(inward => String(inward.transferDestinationStackCardId || inward.stackCardId)),
            ...transferAllocations.map(allocation => allocation.destinationStackCardId)
          ]));
          const destinationRows = destinationIds.length
            ? await Transaction.find({ stackCardId: { $in: destinationIds } }).session(session)
            : [];
          const destinationRowsByCard = new Map<string, typeof destinationRows>();
          for (const row of destinationRows) {
            const key = String(row.stackCardId);
            const rows = destinationRowsByCard.get(key) || [];
            rows.push(row);
            destinationRowsByCard.set(key, rows);
          }
          const destinationAuditEntries: Array<Record<string, unknown>> = [];
          const desiredIds = new Set(desiredByDestination.keys());
          for (const inward of existingTransferInwards) {
            const destinationId = String(inward.transferDestinationStackCardId || inward.stackCardId);
            if (desiredIds.has(destinationId)) continue;
            const previousValues = { transaction: inward.toObject() };
            inward.isDeleted = true;
            inward.deletedBy = editor;
            inward.deletedAt = editedAt;
            inward.editedBy = editor;
            inward.editedAt = editedAt;
            inward.editHistory.push({
              editedBy: editor, editedAt: editedAt, previousValues,
              newValues: { isDeleted: true, reason: "BIN transfer allocations updated" }
            });
            await inward.save({ session });
            destinationAuditEntries.push({
              transactionId: inward._id, stackCardId: inward.stackCardId, action: "DELETE",
              actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
              previousValues, newValues: { isDeleted: true, reason: "BIN transfer allocations updated" }
            });
          }

          for (const [destinationId, allocation] of Array.from(desiredByDestination.entries())) {
            const destination = destinationById.get(destinationId);
            if (!destination) throw new Error("Choose a valid destination Stack Card.");
            if (transaction.dateTime < destination.openingDateTime) {
              throw new Error("The transfer date cannot be before a destination Stack Card's opening date-time.");
            }
            const linkedRows = existingTransferInwards.filter(inward =>
              String(inward.transferDestinationStackCardId || inward.stackCardId) === destinationId
            );
            const [keeper, ...duplicates] = linkedRows;
            if (keeper) {
              const previousValues: Record<string, unknown> = {};
              const newValues: Record<string, unknown> = {};
              setTracked(keeper, "qty", allocation.qty, previousValues, newValues);
              setTracked(keeper, "balanceQtyDelta", allocation.qty, previousValues, newValues);
              setTracked(keeper, "weightKg", allocation.weightKg, previousValues, newValues);
              setTracked(keeper, "transferDestinationStackCardId", destination._id, previousValues, newValues);
              setTracked(keeper, "documentNo", `FROM BIN - ${entryCard.binNo}`, previousValues, newValues);
              if (sourceDateChanged) setTracked(keeper, "dateTime", transaction.dateTime, previousValues, newValues);
              if (sourceVehicleChanged) setTracked(keeper, "truckNo", nextTransferVehicleNo, previousValues, newValues);
              if (sourceVehicleChanged) setTracked(keeper, "transferVehicleNo", nextTransferVehicleNo, previousValues, newValues);
              if (sourceDocumentChanged) setTracked(keeper, "transferDocumentNo", nextTransferDocumentNo, previousValues, newValues);
              if (Object.keys(previousValues).length) {
                keeper.editedBy = editor;
                keeper.editedAt = editedAt;
                keeper.editHistory.push({ editedBy: editor, editedAt, previousValues, newValues });
                await keeper.save({ session });
                destinationAuditEntries.push({
                  transactionId: keeper._id, stackCardId: keeper.stackCardId, action: "EDIT",
                  actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
                  previousValues, newValues
                });
              }
            } else {
              const [inward] = await Transaction.create([{
                type: "INWARD",
                stackCardId: destination._id,
                plantCode: destination.plantCode,
                binNo: destination.binNo,
                binPrefix: destination.binPrefix,
                binSequence: destination.binSequence,
                materialId: material._id,
                category: destination.category,
                qty: allocation.qty,
                balanceQtyDelta: allocation.qty,
                weightKg: allocation.weightKg,
                transitType: transaction.transitType,
                truckNo: nextTransferVehicleNo,
                documentNo: `FROM BIN - ${entryCard.binNo}`,
                transferVehicleNo: nextTransferVehicleNo,
                transferDocumentNo: nextTransferDocumentNo,
                remarks: `Linked Outward ${transaction._id}`,
                dateTime: transaction.dateTime,
                transferOutwardId: transaction._id,
                transferDestinationStackCardId: destination._id,
                createdBy: { userId: editor.id, fullName: user.fullName }
              }], { session });
              const values = inward.toObject();
              destinationAuditEntries.push({
                transactionId: inward._id, stackCardId: inward.stackCardId, action: "EDIT",
                actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
                previousValues: {}, newValues: { transaction: values }
              });
              const rows = destinationRowsByCard.get(destinationId) || [];
              rows.push(inward);
              destinationRowsByCard.set(destinationId, rows);
            }
            for (const duplicate of duplicates) {
              const previousValues = { transaction: duplicate.toObject() };
              duplicate.isDeleted = true;
              duplicate.deletedBy = editor;
              duplicate.deletedAt = editedAt;
              duplicate.editedBy = editor;
              duplicate.editedAt = editedAt;
              duplicate.editHistory.push({
                editedBy: editor, editedAt, previousValues,
                newValues: { isDeleted: true, reason: "Duplicate linked destination row" }
              });
              await duplicate.save({ session });
              destinationAuditEntries.push({
                transactionId: duplicate._id, stackCardId: duplicate.stackCardId, action: "DELETE",
                actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
                previousValues, newValues: { isDeleted: true, reason: "Duplicate linked destination row" }
              });
            }
          }

          for (const destinationId of destinationIds) {
            const rows = destinationRowsByCard.get(destinationId) || [];
            const destination = destinationById.get(destinationId);
            if (!destination) throw new Error("A destination Stack Card is missing.");
            const destinationMaterial = await Material.findById(destination.materialId).session(session);
            if (!destinationMaterial) throw new Error("A destination material is missing.");
            const negativeAt = negativeBalanceDate(rows);
            if (negativeAt) {
              throw new Error(`This change would make destination BIN ${destination.binNo} negative on ${new Date(negativeAt).toLocaleDateString("en-GB")}.`);
            }
            const negativeWeightAt = negativeWeightDate(rows, destinationMaterial.qtyType, destinationMaterial.packWeight);
            if (negativeWeightAt) {
              throw new Error(`This change would make destination BIN ${destination.binNo} weight negative on ${new Date(negativeWeightAt).toLocaleDateString("en-GB")}.`);
            }
          }
          auditEntries.push(...destinationAuditEntries);
        } else if (wasTransferOutward && existingTransferInwards.length) {
          const destinationIds = Array.from(new Set(existingTransferInwards.map(inward =>
            String(inward.transferDestinationStackCardId || inward.stackCardId)
          )));
          const destinationRows = await Transaction.find({ stackCardId: { $in: destinationIds } }).session(session);
          const rowsByCard = new Map<string, typeof destinationRows>();
          for (const row of destinationRows) {
            const key = String(row.stackCardId);
            const rows = rowsByCard.get(key) || [];
            rows.push(row);
            rowsByCard.set(key, rows);
          }
          const childrenAudit: Array<Record<string, unknown>> = [];
          for (const inward of existingTransferInwards) {
            const previousValues = { transaction: inward.toObject() };
            inward.isDeleted = true;
            inward.deletedBy = editor;
            inward.deletedAt = editedAt;
            inward.editedBy = editor;
            inward.editedAt = editedAt;
            inward.editHistory.push({
              editedBy: editor, editedAt, previousValues,
              newValues: { isDeleted: true, reason: "Source Outward changed from BIN to BIN Move" }
            });
            await inward.save({ session });
            childrenAudit.push({
              transactionId: inward._id, stackCardId: inward.stackCardId, action: "DELETE",
              actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
              previousValues, newValues: { isDeleted: true, reason: "Source Outward changed from BIN to BIN Move" }
            });
          }
          for (const destinationId of destinationIds) {
            const destination = await StackCard.findById(destinationId).session(session);
            const destinationMaterial = destination
              ? await Material.findById(destination.materialId).session(session)
              : null;
            if (!destination || !destinationMaterial) throw new Error("A destination Stack Card or material is missing.");
            const remaining = (rowsByCard.get(destinationId) || []).filter(row => !row.isDeleted);
            const negativeAt = negativeBalanceDate(remaining);
            if (negativeAt) throw new Error(`Removing the linked transfer would make destination BIN ${destination.binNo} negative.`);
            const negativeWeightAt = negativeWeightDate(remaining, destinationMaterial.qtyType, destinationMaterial.packWeight);
            if (negativeWeightAt) throw new Error(`Removing the linked transfer would make destination BIN ${destination.binNo} weight negative.`);
          }
          auditEntries.push(...childrenAudit);
        }

        if (input.qty !== undefined && transaction.type === "OPENING") setTracked(stackCard, "openingQty", input.qty, cardPrevious, cardNext);
        if (input.dateTime && transaction.type === "OPENING") setTracked(stackCard, "openingDateTime", input.dateTime, cardPrevious, cardNext);
        const nextDateTime = input.dateTime ?? transaction.dateTime;
        if ((input.dateTime || isEntryMove) && transaction.type !== "OPENING" && nextDateTime < entryCard.openingDateTime) {
          throw new Error("Transaction date cannot be before the Stack Card opening date-time.");
        }
        for (const row of transactions) {
          if (!isEntryMove && row.type !== "OPENING" && row.dateTime < stackCard.openingDateTime) {
            throw new Error("Transaction date cannot be before the Stack Card opening date-time.");
          }
        }
        const transferParentForUpdate = transferOutward || previousTransferOutward;
        if ((isTransferInward || wasTransferInward) && transferParentForUpdate) {
          const linkedInwards = await Transaction.find({
            transferOutwardId: transferParentForUpdate._id, type: "INWARD", isDeleted: { $ne: true }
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
          const transferMoveQty = transferParentForUpdate.transferMoveQty ?? transferParentForUpdate.qty;
          const nextDocumentNo = transferDocumentLabel(Array.from(grouped.values()), Math.max(0, transferMoveQty - allocatedQty));
          if (nextDocumentNo !== transferParentForUpdate.documentNo) {
            const previousValues = { documentNo: transferParentForUpdate.documentNo };
            const newValues = { documentNo: nextDocumentNo, allocatedQty };
            transferParentForUpdate.documentNo = nextDocumentNo;
            transferParentForUpdate.editedBy = editor;
            transferParentForUpdate.editedAt = editedAt;
            transferParentForUpdate.editHistory.push({ editedBy: editor, editedAt, previousValues, newValues });
            await transferParentForUpdate.save({ session });
            auditEntries.push({
              transactionId: transferParentForUpdate._id, stackCardId: transferParentForUpdate.stackCardId, action: "TRANSFER",
              actor: { userId: editor.id, fullName: editor.fullName }, occurredAt: editedAt,
              previousValues, newValues
            });
          }
        }
        const sourceTimeline = isEntryMove
          ? transactions.filter(row => !row._id.equals(transaction._id))
          : transactions;
        const negativeAt = negativeBalanceDate(sourceTimeline);
        if (negativeAt) throw new Error(negativeBalanceMessage(negativeAt));
        const negativeWeightAt = negativeWeightDate(sourceTimeline, oldMaterial.qtyType, oldMaterial.packWeight);
        if (negativeWeightAt) throw new Error(`This change would make the running stock weight negative on ${new Date(negativeWeightAt).toLocaleDateString("en-GB")}.`);
        if (isEntryMove) {
          const targetTimeline = await Transaction.find({ stackCardId: entryCard._id }).session(session);
          if (transaction.type === "OUTWARD") {
            try {
              checkOutwardTimeline(0, targetTimeline.filter(row => !row.isDeleted), transaction._id);
            } catch (error) {
              if (error instanceof Error && error.message.startsWith("Outward quantity exceeds available stock")) {
                throw new Error(INVALID_OUTWARD_QUANTITY);
              }
              throw error;
            }
          }
          const targetNegativeAt = negativeBalanceDate(targetTimeline);
          if (targetNegativeAt) throw new Error(negativeBalanceMessage(targetNegativeAt));
          const targetNegativeWeightAt = negativeWeightDate(targetTimeline, material.qtyType, material.packWeight);
          if (targetNegativeWeightAt) throw new Error(`This change would make the running stock weight negative on ${new Date(targetNegativeWeightAt).toLocaleDateString("en-GB")}.`);
        }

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
    assertTransactionDeleteAdmin(user.role);
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Transaction not found.");
    await connectDB();
    const target = await Transaction.findById(context.params.id)
      .select("stackCardId plantCode binNo materialId category type transitType createdBy.userId transferOutwardId conversionOutwardId").lean();
    if (!target) throw new Error("Transaction not found.");
    allowedPlantFilter(user, target.plantCode);
    const transferParent = target.transferOutwardId
      ? await Transaction.findById(target.transferOutwardId).select("stackCardId type transitType").lean()
      : null;
    if (isBinTransferDestination(target) && transferParent?.type === "OUTWARD" &&
        isBinToBinTransfer(transferParent.transitType || "")) {
      throw new Error("This entry is linked to a BIN to BIN Move. Delete it from the source BIN entry.");
    }
    if (isConversionDestination(target)) {
      throw new Error("This entry is linked to a Conversion. Delete it from the source Outward entry.");
    }
    transactionDeleteConfirmationSchema.parse(await request.json());
    const lockCard = target.stackCardId
      ? await StackCard.findById(target.stackCardId).select("_id").lean()
      : await StackCard.findOne({
        plantCode: target.plantCode, binNo: target.binNo, materialId: target.materialId, category: target.category
      }).select("_id").lean();
    const lockKey = transactionLockKey({ ...target, stackCardId: target.stackCardId ?? lockCard?._id });
    const transferChildren = target.type === "OUTWARD" && String(target.transferOutwardId || "") === context.params.id
      ? await Transaction.find({ transferOutwardId: target.transferOutwardId, type: "INWARD", isDeleted: { $ne: true } })
        .select("stackCardId").lean()
      : [];
    const conversionChildren = target.type === "OUTWARD" && isConversionTransitType(target.transitType || "")
      ? await Transaction.find({ conversionOutwardId: target._id, type: "INWARD", isDeleted: { $ne: true } })
        .select("stackCardId").lean()
      : [];
    const lockKeys = Array.from(new Set([
      lockKey,
      ...(target.transferOutwardId ? [String(target.transferOutwardId)] : []),
      ...(transferParent?.stackCardId ? [String(transferParent.stackCardId)] : []),
      ...transferChildren.map(child => String(child.stackCardId)),
      ...conversionChildren.map(child => String(child.stackCardId))
    ])).sort();
    await Promise.all(lockKeys.map(initializeStockLock));
    const session = await mongoose.startSession();
    let relatedTransactionCount = 0;
    try {
      await session.withTransaction(async () => {
        for (const id of lockKeys) await acquireStockLock(id, session);
        const transaction = await Transaction.findById(context.params.id).session(session);
        if (!transaction) throw new Error("Transaction not found.");
        assertTransactionDeleteAdmin(user.role);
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
        if (transaction.type === "INWARD" && parentOutward?.type === "OUTWARD" &&
            isBinToBinTransfer(parentOutward.transitType || "")) {
          throw new Error("This entry is linked to a BIN to BIN Move. Delete it from the source BIN entry.");
        }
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
        const conversionInwards = transaction.type === "OUTWARD" && isConversionTransitType(transaction.transitType || "")
          ? await Transaction.find({
            conversionOutwardId: transaction._id, type: "INWARD", isDeleted: { $ne: true }
          }).session(session)
          : [];
        const lockedIds = new Set(lockKeys);
        if ([...transferInwards, ...conversionInwards].some(inward =>
          !lockedIds.has(String(inward.transferDestinationStackCardId || inward.stackCardId))
        )) {
          throw new Error("This linked stock movement changed while deleting. Refresh and retry.");
        }
        const linkedInwards = [...transferInwards, ...conversionInwards];
        const deletedIds = new Set([String(transaction._id), ...linkedInwards.map(row => String(row._id))]);
        const remaining = associatedTransactions.filter(row => !deletedIds.has(String(row._id)));
        const negativeAt = negativeBalanceDate(remaining);
        if (negativeAt) throw new Error(negativeBalanceMessage(negativeAt));
        const negativeWeightAt = material
          ? negativeWeightDate(remaining, material.qtyType, material.packWeight)
          : null;
        if (negativeWeightAt) throw new Error(`This deletion would make the running stock weight negative on ${new Date(negativeWeightAt).toLocaleDateString("en-GB")}.`);
        for (const inward of linkedInwards) {
          const destinationId = inward.transferDestinationStackCardId || inward.stackCardId;
          const destinationCard = await StackCard.findById(destinationId).session(session);
          const destinationMaterial = await Material.findById(inward.materialId).session(session);
          if (!destinationCard || !destinationMaterial) throw new Error("A linked destination Stack Card or material is missing.");
          const destinationRows = await Transaction.find({ stackCardId: destinationCard._id }).session(session);
          const destinationRemaining = destinationRows.filter(row => !deletedIds.has(String(row._id)));
          const destinationNegativeAt = negativeBalanceDate(destinationRemaining);
          if (destinationNegativeAt) throw new Error(`Reversing the transfer would make destination BIN ${destinationCard.binNo} negative on ${new Date(destinationNegativeAt).toLocaleDateString("en-GB")}.`);
          const destinationNegativeWeightAt = negativeWeightDate(
            destinationRemaining, destinationMaterial.qtyType, destinationMaterial.packWeight
          );
          if (destinationNegativeWeightAt) throw new Error(`Reversing the transfer would make destination BIN ${destinationCard.binNo} weight negative on ${new Date(destinationNegativeWeightAt).toLocaleDateString("en-GB")}.`);
        }

        const rowsToDelete = [transaction, ...linkedInwards];
        const audits = await Promise.all(rowsToDelete.map(async row => {
          const rowMaterial = row._id.equals(transaction._id)
            ? material
            : await Material.findById(row.materialId).session(session);
          const rowMaterialSnapshot = rowMaterial ? {
            materialCode: rowMaterial.materialCode, materialName: rowMaterial.materialName,
            qtyType: rowMaterial.qtyType, packWeight: rowMaterial.packWeight
          } : materialSnapshot;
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
        }));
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
          const pendingQty = Math.max(0, (
            typeof parentOutward.transferMoveQty === "number"
              ? parentOutward.transferMoveQty
              : parentOutward.qty
          ) - allocatedQty);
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
