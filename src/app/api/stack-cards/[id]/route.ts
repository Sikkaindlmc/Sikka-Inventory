import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { formatBinCode, parseBinCode } from "@/lib/binCode";
import { isDuplicateKeyError, normalizePlantCode, stackCardDuplicateFields, STACK_CARD_DUPLICATE_MESSAGE } from "@/lib/duplicateValidation";
import { BinRange, CategoryMaster, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { getLatestCardBalance, negativeBalanceDate, negativeWeightDate } from "@/lib/stockCalc";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter } from "@/lib/materialPlants";
import { associatedTransactionFilter } from "@/lib/transactionDeletion";
import { hasPlantAccess } from "@/lib/permissions";
import { openingQuantitySchema } from "@/lib/openingQuantity";
import { resolveUserFinancialYear } from "@/lib/financialYear";
import { recalculateFinancialYearCascade } from "@/lib/financialYearCascade";
import { setLatestNonAdminEditor } from "@/lib/transactionActor";

type Context = { params: { id: string } };
const editSchema = z.object({
  plantCode: z.string().trim().min(1),
  binNo: z.string().trim().regex(/^[A-Za-z]*[0-9]+$/).optional(),
  categoryId: z.string().regex(/^[a-f\d]{24}$/i),
  openingQty: openingQuantitySchema.optional(),
  openingDateTime: z.coerce.date().optional()
}).refine(value => Object.keys(value).length > 0, "Provide at least one stack card change.");

function historyValuesEqual(field: string, previous: unknown, next: unknown) {
  if (field === "openingDateTime") {
    return new Date(previous as Date).getTime() === new Date(next as Date).getTime();
  }
  return String(previous ?? "") === String(next ?? "");
}

async function getHandler(request: Request, context: Context) {
  try {
    const url = new URL(request.url);
    const user = await requireUser(url.searchParams.get("purpose") === "reports" ? "reports" : "inventory");
    await connectDB();
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Stack card not found.");
    const stackCard = await StackCard.findById(context.params.id).lean();
    if (!stackCard) throw new Error("Stack card not found.");
    resolveUserFinancialYear(user, stackCard.financialYear);
    const plantFilter = allowedPlantFilter(user, stackCard.plantCode);
    const [plant, material, transactions] = await Promise.all([
      Plant.findOne({ ...plantFilter, plantCode: stackCard.plantCode }).lean(),
      Material.findOne({ _id: stackCard.materialId, ...materialPlantFilter(stackCard.plantCode) }).lean(),
      Transaction.find(associatedTransactionFilter(stackCard, stackCard._id)).sort({ dateTime: 1, _id: 1 }).lean()
    ]);
    if (!plant || !material) throw new Error("Plant or material not found.");
    const calculated = getLatestCardBalance(transactions, material.qtyType, material.packWeight);
    const paginationRequested = url.searchParams.has("page") || url.searchParams.has("limit");
    if (!paginationRequested) {
      return NextResponse.json({ stackCard, plant, material, rows: calculated.rows, balance: calculated.balance });
    }

    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "20");
    const start = (page - 1) * limit;
    return NextResponse.json({
      stackCard,
      plant,
      material,
      rows: calculated.rows.slice(start, page * limit),
      balance: calculated.balance,
      rowCount: calculated.rows.length,
      openingBalanceBeforePage: start > 0 ? calculated.rows[start - 1]?.balance || 0 : 0,
      page,
      pages: Math.ceil(calculated.rows.length / limit)
    });
  } catch (error) { return apiError(error); }
}

async function patchHandler(request: Request, context: Context) {
  try {
    const user = await requireUser("inventory");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Stack card not found.");
    const input = editSchema.parse(await request.json());
    await connectDB();
    await StackCard.init();
    await initializeStockLock(context.params.id);
    const session = await mongoose.startSession();
    let updated: unknown;
    try {
      await session.withTransaction(async () => {
        await acquireStockLock(context.params.id, session);
        const card = await StackCard.findById(context.params.id).session(session);
        if (!card) throw new Error("Stack card not found.");
        resolveUserFinancialYear(user, card.financialYear);
        resolveUserFinancialYear(user, card.financialYear);
        const nextPlantCode = normalizePlantCode(input.plantCode);
        if (!hasPlantAccess(user, nextPlantCode)) throw new Error("FORBIDDEN");
        const plant = await Plant.findOne({ plantCode: nextPlantCode, active: true }).select("_id").session(session).lean();
        if (!plant) throw new Error("Choose an active plant.");
        const material = await Material.findOne({
          _id: card.materialId, ...materialPlantFilter(nextPlantCode), active: true
        }).session(session);
        if (!material) throw new Error("This material is not assigned to the selected plant.");
        const categoryMaster = await CategoryMaster.findOne({
          _id: input.categoryId, plantId: plant._id, status: "Active"
        }).select("_id categoryName").session(session).lean();
        if (!categoryMaster) throw new Error("Choose an active Category Master category for this plant.");
        const nextCategoryId = categoryMaster._id;
        const nextCategory = categoryMaster.categoryName;
        const plantChanged = nextPlantCode !== card.plantCode;
        const categoryChanged = nextCategory !== card.category || String(nextCategoryId) !== String(card.categoryId || "");
        let nextBinNo = card.binNo;
        let nextPrefix = card.binPrefix;
        let nextSequence = card.binSequence;
        if (input.binNo || plantChanged) {
          const parsed = parseBinCode(input.binNo || card.binNo);
          const range = await BinRange.findOne({
            plantCode: nextPlantCode, prefix: parsed.prefix, active: true,
            fromSequence: { $lte: parsed.sequence }, toSequence: { $gte: parsed.sequence }
          }).session(session);
          if (!range) throw new Error("BIN number is not registered for this plant.");
          nextBinNo = formatBinCode(parsed.prefix, parsed.sequence, parseBinCode(range.from).suffixWidth);
          nextPrefix = parsed.prefix;
          nextSequence = parsed.sequence;
        }
        const duplicate = await StackCard.exists({
          ...stackCardDuplicateFields(nextBinNo, material.materialCode, nextCategory),
          financialYear: card.financialYear,
          _id: { $ne: card._id }
        }).session(session);
        if (duplicate) throw new Error(STACK_CARD_DUPLICATE_MESSAGE);

        const editedAt = new Date();
        const editor = {
          userId: user.id,
          name: user.fullName,
          username: user.username,
          role: user.role
        };
        const previousCardValues: Record<string, unknown> = {
          plantCode: card.plantCode,
          binNo: card.binNo,
          category: card.category,
          categoryId: card.categoryId ? String(card.categoryId) : null,
          openingQty: card.openingQty,
          openingDateTime: card.openingDateTime
        };
        const newCardValues: Record<string, unknown> = {
          plantCode: nextPlantCode,
          binNo: nextBinNo,
          category: nextCategory,
          categoryId: nextCategoryId ? String(nextCategoryId) : null,
          openingQty: input.openingQty ?? card.openingQty,
          openingDateTime: input.openingDateTime ?? card.openingDateTime
        };
        const changedFields = Object.keys(previousCardValues).filter(field =>
          !historyValuesEqual(field, previousCardValues[field], newCardValues[field])
        );
        if (!changedFields.length) {
          updated = card.toObject();
          return;
        }
        const legacyEditor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        const transactions = await Transaction.find(associatedTransactionFilter(card, card._id)).session(session);
        for (const transaction of transactions) {
          const previousValues: Record<string, unknown> = {};
          const newValues: Record<string, unknown> = {};
          if (transaction.plantCode !== nextPlantCode) {
            previousValues.plantCode = transaction.plantCode;
            newValues.plantCode = nextPlantCode;
            transaction.plantCode = nextPlantCode;
          }
          if (nextBinNo !== transaction.binNo) {
            previousValues.binNo = transaction.binNo;
            newValues.binNo = nextBinNo;
            transaction.binNo = nextBinNo;
            transaction.binPrefix = nextPrefix;
            transaction.binSequence = nextSequence;
          }
          if (nextCategory !== transaction.category) {
            previousValues.category = transaction.category;
            newValues.category = nextCategory;
            transaction.category = nextCategory;
          }
          if (transaction.type === "OPENING") {
            if (input.openingQty !== undefined && input.openingQty !== transaction.qty) {
              previousValues.qty = transaction.qty;
              newValues.qty = input.openingQty;
              transaction.qty = input.openingQty;
            }
            if (input.openingDateTime && input.openingDateTime.getTime() !== transaction.dateTime.getTime()) {
              previousValues.dateTime = transaction.dateTime;
              newValues.dateTime = input.openingDateTime;
              transaction.dateTime = input.openingDateTime;
            }
          }
          if (Object.keys(previousValues).length) {
            setLatestNonAdminEditor(transaction, user, editedAt);
            transaction.editHistory.push({ editedBy: editor, editedAt, previousValues, newValues });
            await transaction.save({ session });
          }
        }

        const duplicateFields = stackCardDuplicateFields(nextBinNo, material.materialCode, nextCategory);
        const negativeAt = negativeBalanceDate(transactions);
        if (negativeAt) throw new Error(`This edit would make the running balance negative on ${new Date(negativeAt).toLocaleString("en-IN")}.`);
        const negativeWeightAt = negativeWeightDate(transactions, material.qtyType, material.packWeight);
        if (negativeWeightAt) throw new Error(`This edit would make the running weight negative on ${new Date(negativeWeightAt).toLocaleString("en-IN")}.`);
        const cardEditorUpdate = user.role === "admin" ? {} : { editedBy: legacyEditor, editedAt };
        const result = await StackCard.updateOne(
          { _id: card._id },
          {
            $set: {
              plantCode: nextPlantCode,
              binNo: nextBinNo,
              binNoNormalized: duplicateFields.binNoNormalized,
              binPrefix: nextPrefix,
              binSequence: nextSequence,
              materialCodeNormalized: duplicateFields.materialCodeNormalized,
              category: nextCategory,
              categoryId: nextCategoryId,
              categoryNormalized: duplicateFields.categoryNormalized,
              openingQty: newCardValues.openingQty,
              openingDateTime: newCardValues.openingDateTime,
              ...cardEditorUpdate
            },
            $push: {
              editHistory: {
                editedBy: editor,
                editedAt,
                previousValues: previousCardValues,
                newValues: newCardValues,
                changedFields,
                detailsAvailable: true
              }
            }
          },
          { session, runValidators: true }
        );
        if (result.matchedCount !== 1) throw new Error("Stack card not found.");
        await recalculateFinancialYearCascade(card._id, session);
        updated = await StackCard.findById(card._id).session(session).lean();
      });
    } finally { await session.endSession(); }
    return NextResponse.json({ item: updated });
  } catch (error) {
    if (isDuplicateKeyError(error)) return apiError(new Error(STACK_CARD_DUPLICATE_MESSAGE));
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(async (request: Request, context: Context) => {
  try {
    const user = await requireUser("inventory");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Stack card not found.");
    await connectDB();
    await initializeStockLock(context.params.id);
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await acquireStockLock(context.params.id, session);
        const card = await StackCard.findById(context.params.id).session(session);
        if (!card) throw new Error("Stack card not found.");
        const hasTransactions = await Transaction.exists({ stackCardId: card._id }).session(session);
        if (hasTransactions) throw new Error("This Stack Card has transaction history and cannot be deleted.");
        await StackCard.deleteOne({ _id: card._id }).session(session);
      });
    } finally { await session.endSession(); }
    return NextResponse.json({ ok: true, message: "Stack Card deleted." });
  } catch (error) { return apiError(error); }
});
