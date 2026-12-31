import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { formatBinCode, parseBinCode } from "@/lib/binCode";
import { isDuplicateKeyError, normalizePlantCode, stackCardDuplicateFields, STACK_CARD_DUPLICATE_MESSAGE } from "@/lib/duplicateValidation";
import { BinRange, CategoryMaster, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter } from "@/lib/materialPlants";
import { stockBalanceAccumulators } from "@/lib/stockAggregation";
import { openingQuantitySchema } from "@/lib/openingQuantity";
import { categoryNameVariants } from "@/lib/stackCardCategoryStock";
import { resolveUserFinancialYear, financialYearBounds } from "@/lib/financialYear";

const createSchema = z.object({
  financialYear: z.string().optional(),
  plantCode: z.string().trim().min(1),
  binNo: z.string().trim().regex(/^[A-Za-z]*[0-9]+$/),
  materialId: z.string().min(1),
  categoryId: z.string().min(1),
  openingQty: openingQuantitySchema,
  openingDateTime: z.coerce.date()
});

function cardIdentityKey(record: { plantCode: string; binNo: string; materialId: unknown; category: string }) {
  return JSON.stringify([record.plantCode, record.binNo, String(record.materialId), record.category]);
}

async function getHandler(request: Request) {
  try {
    const url = new URL(request.url);
    const purpose = url.searchParams.get("purpose");
    const user = await requireUser(purpose === "reports" ? "reports" : "inventory");
    await connectDB();
    const financialYear = resolveUserFinancialYear(user, url.searchParams.get("financialYear") || undefined);
    const view = url.searchParams.get("view") || "";
    const check = url.searchParams.get("checkDuplicate");
    const plantCode = normalizePlantCode(url.searchParams.get("plantCode") || "");
    const binNo = url.searchParams.get("binNo") || "";
    const materialId = url.searchParams.get("materialId") || "";
    if (check === "true") {
      if (!plantCode || !binNo || !materialId || !url.searchParams.get("category")) throw new Error("Choose a plant, BIN, material, and category.");
      allowedPlantFilter(user, plantCode);
      if (!mongoose.Types.ObjectId.isValid(materialId)) throw new Error("Choose a valid material.");
      const material = await Material.findOne({ _id: materialId, ...materialPlantFilter(plantCode), active: true }).select("materialCode").lean();
      if (!material) throw new Error("Choose a valid material for this plant.");
      const parsedBin = parseBinCode(binNo);
      const range = await BinRange.findOne({
        plantCode, prefix: parsedBin.prefix, active: true,
        fromSequence: { $lte: parsedBin.sequence }, toSequence: { $gte: parsedBin.sequence }
      }).select("from").lean();
      if (!range) throw new Error("BIN number is not registered for this plant.");
      const canonicalBin = formatBinCode(parsedBin.prefix, parsedBin.sequence, parseBinCode(range.from).suffixWidth);
      const excludeId = url.searchParams.get("excludeId");
      const duplicate = await StackCard.exists({
        ...stackCardDuplicateFields(canonicalBin, material.materialCode, url.searchParams.get("category") || ""),
        financialYear,
        ...(excludeId ? { _id: { $ne: excludeId } } : {})
      });
      return NextResponse.json({ exists: Boolean(duplicate) });
    }

    const filter: Record<string, unknown> = {
      ...allowedPlantFilter(user, plantCode || undefined),
      financialYear
    };
    if (materialId) {
      if (!mongoose.Types.ObjectId.isValid(materialId)) throw new Error("Choose a valid material.");
      filter.materialId = new mongoose.Types.ObjectId(materialId);
    }
    if (view === "bins") {
      if (!plantCode) throw new Error("Choose a plant.");
      const category = url.searchParams.get("category") || "";
      if (category.trim()) {
        filter.category = {
          $in: categoryNameVariants(category).map(variant => variant.toUpperCase())
        };
      }
      const bins = await StackCard.distinct("binNo", filter);
      bins.sort((left, right) => {
        const leftBin = parseBinCode(left);
        const rightBin = parseBinCode(right);
        return leftBin.prefix.localeCompare(rightBin.prefix) || leftBin.sequence - rightBin.sequence;
      });
      return NextResponse.json({ bins });
    }
    if (binNo) {
      const parsedBin = parseBinCode(binNo);
      filter.binPrefix = parsedBin.prefix;
      filter.binSequence = parsedBin.sequence;
    }
    const paginationRequested = url.searchParams.has("page") || url.searchParams.has("limit");
    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "20");
    const cardsQuery = StackCard.find(filter)
      .populate("materialId", "materialCode materialName qtyType packWeight loose")
      .sort({ plantCode: 1, binPrefix: 1, binSequence: 1, category: 1 });
    if (paginationRequested) cardsQuery.skip((page - 1) * limit).limit(limit);
    const [cards, total] = await Promise.all([
      cardsQuery.lean(),
      paginationRequested ? StackCard.countDocuments(filter) : Promise.resolve(0)
    ]);
    const [balances, legacyBalances] = cards.length ? await Promise.all([
      Transaction.aggregate([
        { $match: { stackCardId: { $in: cards.map(card => card._id) }, isDeleted: { $ne: true } } },
        { $group: { _id: "$stackCardId", ...stockBalanceAccumulators() } }
      ]),
      Transaction.aggregate([
        { $match: {
          isDeleted: { $ne: true },
          $or: cards.map(card => ({
            financialYear: card.financialYear,
            plantCode: card.plantCode,
            binNo: card.binNo,
            materialId: card.materialId,
            category: card.category,
            stackCardId: { $in: [null] }
          }))
        } },
        { $group: {
          _id: { plantCode: "$plantCode", binNo: "$binNo", materialId: "$materialId", category: "$category" },
          ...stockBalanceAccumulators()
        } }
      ])
    ]) : [[], []];
    const balanceByCard = new Map(balances.map(row => [String(row._id), row.balance]));
    const legacyCardsByIdentity = new Map(cards.map(card => [cardIdentityKey(card), String(card._id)]));
    for (const row of legacyBalances) {
      const cardId = legacyCardsByIdentity.get(cardIdentityKey(row._id));
      if (cardId) balanceByCard.set(cardId, (balanceByCard.get(cardId) || 0) + row.balance);
    }
    const items = cards.map(card => ({ ...card, balance: balanceByCard.get(String(card._id)) || 0 }));
    return NextResponse.json(paginationRequested
      ? { items, page, pages: Math.ceil(total / limit), total }
      : { items });
  } catch (error) { return apiError(error); }
}

async function postHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    const input = createSchema.parse(await request.json());
    const plantCode = normalizePlantCode(input.plantCode);
    const financialYear = resolveUserFinancialYear(user, input.financialYear);
    const fyBounds = financialYearBounds(financialYear);
    if (input.openingDateTime < fyBounds.start || input.openingDateTime >= fyBounds.end) {
      throw new Error("Opening date must be within the selected Financial Year.");
    }
    if (user.role !== "admin" && !user.accessPlants.includes(plantCode)) throw new Error("FORBIDDEN");
    if (!mongoose.Types.ObjectId.isValid(input.materialId)) throw new Error("Choose a valid material.");
    if (!mongoose.Types.ObjectId.isValid(input.categoryId)) throw new Error("Choose a valid Category Master category.");
    await connectDB();
    await StackCard.init();
    const session = await mongoose.startSession();
    let response: { item: unknown } | undefined;
    try {
      await session.withTransaction(async () => {
        const material = await Material.findOne({ _id: input.materialId, ...materialPlantFilter(plantCode), active: true }).session(session);
        if (!material) throw new Error("Choose a valid material for this plant.");
        const plant = await Plant.findOne({ plantCode, active: true }).select("_id").session(session).lean();
        if (!plant) throw new Error("Choose an active plant.");
        const category = await CategoryMaster.findOne({
          _id: input.categoryId, plantId: plant._id, status: "Active"
        }).select("_id categoryName").session(session).lean();
        if (!category) throw new Error("Choose an active Category Master category for this plant.");
        const parsedBin = parseBinCode(input.binNo);
        const range = await BinRange.findOne({
          plantCode, prefix: parsedBin.prefix, active: true,
          fromSequence: { $lte: parsedBin.sequence }, toSequence: { $gte: parsedBin.sequence }
        }).session(session);
        if (!range) throw new Error("BIN number is not registered for this plant.");
        const binNo = formatBinCode(parsedBin.prefix, parsedBin.sequence, parseBinCode(range.from).suffixWidth);
        const duplicateFields = stackCardDuplicateFields(binNo, material.materialCode, category.categoryName);
        if (await StackCard.exists({ ...duplicateFields, financialYear }).session(session)) throw new Error(STACK_CARD_DUPLICATE_MESSAGE);
        const cardId = new mongoose.Types.ObjectId();
        const [card] = await StackCard.create([{
          _id: cardId, plantCode, binNo, binPrefix: parsedBin.prefix, binSequence: parsedBin.sequence,
          financialYear,
          materialId: material._id, categoryId: category._id, category: category.categoryName, qtyType: material.qtyType,
          openingQty: input.openingQty, closingQty: input.openingQty, openingDateTime: input.openingDateTime,
          ...duplicateFields,
          createdBy: { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName }
        }], { session });
        await Transaction.create([{
          type: "OPENING", stackCardId: card._id, plantCode, binNo,
          financialYear,
          binPrefix: parsedBin.prefix, binSequence: parsedBin.sequence,
          materialId: material._id, category: category.categoryName, qty: input.openingQty,
          truckNo: "", documentNo: "", dateTime: input.openingDateTime,
          createdBy: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName },
          supervisorName: user.fullName
        }], { session });
        response = { item: card };
      });
    } finally { await session.endSession(); }
    return NextResponse.json(response, { status: 201 });
  } catch (error) {
    if (isDuplicateKeyError(error)) return apiError(new Error(STACK_CARD_DUPLICATE_MESSAGE));
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
