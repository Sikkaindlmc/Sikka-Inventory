import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Material, StackCard, Transaction, TransitTypeEntry } from "@/lib/models";
import { movementSchema, stackCardMatchesMovementSelection } from "@/lib/validation";
import { checkOutwardTimeline } from "@/lib/stockCalc";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { INVALID_OUTWARD_QUANTITY } from "@/lib/transitType";
import { materialPlantFilter } from "@/lib/materialPlants";
import { withApiResponse } from "@/lib/apiResponse";
import { associatedTransactionFilter } from "@/lib/transactionDeletion";

async function currentBalance(filter: Record<string, unknown>, session?: mongoose.ClientSession) {
  const [result] = await Transaction.aggregate([
    { $match: { ...filter, isDeleted: { $ne: true } } },
    { $group: { _id: null, balance: { $sum: { $cond: [{ $in: ["$type", ["OPENING", "INWARD"]] }, "$qty", { $multiply: ["$qty", -1] }] } } } }
  ]).session(session || null);
  return result?.balance || 0;
}

async function getHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    await connectDB();
    const url = new URL(request.url);
    const plantCode = url.searchParams.get("plantCode") || "";
    const materialId = url.searchParams.get("materialId");
    const category = url.searchParams.get("category") || "";
    const sort = z.enum(["latest", "oldest"]).parse(url.searchParams.get("sort") || "latest");
    const filter: Record<string, unknown> = {
      ...allowedPlantFilter(user, plantCode || undefined)
    };
    if (materialId) filter.materialId = new mongoose.Types.ObjectId(materialId);
    if (category) filter.category = category;
    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "50");
    const sortOrder = sort === "oldest" ? 1 : -1;
    const [items, total] = await Promise.all([
      Transaction.find(filter).populate("materialId", "materialCode materialName qtyType packWeight loose").sort({ dateTime: sortOrder, _id: sortOrder }).skip((page - 1) * limit).limit(limit).lean(),
      Transaction.countDocuments(filter)
    ]);
    const itemsWithDeleteCounts = await Promise.all(items.map(async item => {
      if (item.type !== "OPENING") return item;
      const materialId = item.materialId && typeof item.materialId === "object" && "_id" in item.materialId
        ? item.materialId._id
        : item.materialId;
      let stackCardId: typeof item.stackCardId | undefined = item.stackCardId;
      if (!stackCardId) {
        const card = await StackCard.findOne({
          plantCode: item.plantCode, binNo: item.binNo, materialId, category: item.category
        }).select("_id").lean();
        stackCardId = card?._id;
      }
      const relatedTransactionCount = await Transaction.countDocuments({
        $and: [
          associatedTransactionFilter({ ...item, materialId }, stackCardId),
          { _id: { $ne: item._id }, type: { $in: ["INWARD", "OUTWARD"] } }
        ]
      });
      return { ...item, relatedTransactionCount };
    }));
    return NextResponse.json({ items: itemsWithDeleteCounts, page, pages: Math.ceil(total / limit), total });
  } catch (error) { return apiError(error); }
}

async function postHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    const raw: unknown = await request.json();
    if (raw && typeof raw === "object" && !Array.isArray(raw) && "category" in raw) {
      throw new Error("Category is assigned by the selected Stack Card and must not be sent.");
    }
    const input = movementSchema.parse(raw);
    const plantCode = input.plantCode.toUpperCase();
    if (!mongoose.Types.ObjectId.isValid(input.stackCardId)) throw new Error("Select a valid Stack Card.");
    if (user.role !== "admin" && !user.accessPlants.includes(plantCode)) throw new Error("FORBIDDEN");
    await connectDB();
    await initializeStockLock(input.stackCardId);
    const session = await mongoose.startSession();
    const newTransactionId = new mongoose.Types.ObjectId(input.requestId);
    let created: unknown;
    try {
      await session.withTransaction(async () => {
        await acquireStockLock(input.stackCardId, session);
        const stackCard = await StackCard.findById(input.stackCardId).session(session);
        if (!stackCard || !stackCardMatchesMovementSelection(stackCard, {
          plantCode, binNo: input.binNo, materialId: input.materialId
        })) {
          throw new Error("Select a Stack Card matching the selected plant, BIN and material.");
        }
        const existing = await Transaction.findById(newTransactionId).session(session).lean();
        if (existing) {
          const sameRequest = String(existing.stackCardId) === String(stackCard._id) &&
            existing.type === input.type && existing.plantCode === plantCode &&
            String(existing.createdBy?.userId || "") === user.id &&
            existing.qty === input.qty && existing.transitType === input.transitType &&
            existing.dateTime.getTime() === input.dateTime.getTime() &&
            existing.truckNo === input.truckNo && existing.documentNo === input.documentNo;
          if (!sameRequest) throw new Error("This transaction submission ID has already been used.");
          created = existing;
          return;
        }
        if (input.dateTime < stackCard.openingDateTime) throw new Error("Transaction date cannot be before the Stack Card opening date-time.");
        const material = await Material.findOne({ _id: stackCard.materialId, ...materialPlantFilter(plantCode), active: true }).session(session);
        if (!material) throw new Error("The Stack Card material is not active for this plant.");
        const transitType = await TransitTypeEntry.exists({
          plantCode, materialId: material._id, inventoryType: input.type, transitType: input.transitType
        }).session(session);
        if (!transitType) throw new Error("Choose a Transit Type configured for this plant, material and inventory type.");
        const base = {
          stackCardId: stackCard._id, plantCode, binPrefix: stackCard.binPrefix,
          binSequence: stackCard.binSequence, materialId: material._id, category: stackCard.category
        };
        if (input.type === "OUTWARD") {
          const balance = await currentBalance({ ...base, dateTime: { $lt: input.dateTime } }, session);
          if (balance < 0) throw new Error("This stock balance is negative; review back-dated transactions first.");
          const laterTransactions = await Transaction.find({ ...base, dateTime: { $gte: input.dateTime }, isDeleted: { $ne: true } }).sort({ dateTime: 1, _id: 1 }).session(session).lean();
          const timeline = [...laterTransactions, {
            _id: newTransactionId, type: input.type, dateTime: input.dateTime, qty: input.qty
          }].sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id)));
          try { checkOutwardTimeline(balance, timeline, newTransactionId); }
          catch { throw new Error(INVALID_OUTWARD_QUANTITY); }
        }
        const [transaction] = await Transaction.create([{
          ...input, plantCode, stackCardId: stackCard._id, binNo: stackCard.binNo,
          binPrefix: stackCard.binPrefix, binSequence: stackCard.binSequence,
          _id: newTransactionId, materialId: material._id, category: stackCard.category,
          createdBy: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName }
        }], { session });
        created = transaction;
      });
      return NextResponse.json({ item: created }, { status: 201 });
    } finally { await session.endSession(); }
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
