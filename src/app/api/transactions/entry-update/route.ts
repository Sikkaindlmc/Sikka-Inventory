import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { parseBinCode } from "@/lib/binCode";
import { StackCard, Transaction } from "@/lib/models";
import { associatedTransactionFilter } from "@/lib/transactionDeletion";
import { withApiResponse } from "@/lib/apiResponse";
import { resolveUserFinancialYear } from "@/lib/financialYear";

const querySchema = z.object({
  financialYear: z.string().optional(),
  plantCode: z.string().trim().min(1),
  binNo: z.string().trim().min(1),
  stackCardId: z.string().regex(/^[a-fA-F0-9]{24}$/),
  inventoryType: z.enum(["INWARD", "OUTWARD"]),
  search: z.string().trim().max(120).default(""),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function getHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    const url = new URL(request.url);
    const input = querySchema.parse(Object.fromEntries(url.searchParams));
    const financialYear = resolveUserFinancialYear(user, input.financialYear);
    const plantCode = input.plantCode.toUpperCase();
    const bin = parseBinCode(input.binNo);
    await connectDB();

    const plantFilter = allowedPlantFilter(user, plantCode);
    const stackCard = await StackCard.findOne({
      ...plantFilter,
      _id: new mongoose.Types.ObjectId(input.stackCardId),
      plantCode,
      financialYear,
      binPrefix: bin.prefix,
      binSequence: bin.sequence
    }).select("_id plantCode binNo").lean();
    if (!stackCard) throw new Error("Stack Card not found for the selected plant and BIN.");

    const filter: Record<string, unknown> = {
      ...associatedTransactionFilter({
        stackCardId: stackCard._id,
        plantCode: stackCard.plantCode,
        binNo: stackCard.binNo,
        materialId: stackCard.materialId,
        category: stackCard.category
      }, stackCard._id),
      plantCode,
      binNo: stackCard.binNo,
      financialYear,
      type: input.inventoryType
    };
    if (user.role !== "admin") filter["createdBy.userId"] = new mongoose.Types.ObjectId(user.id);
    if (input.search) {
      const regex = new RegExp(escapeRegex(input.search), "i");
      const searchFilters: Record<string, unknown>[] = [
        { transitType: regex },
        { truckNo: regex },
        { documentNo: regex }
      ];
      const quantity = Number(input.search);
      if (Number.isFinite(quantity)) searchFilters.push({ qty: quantity });
      if (user.role === "admin") searchFilters.push({ "createdBy.fullName": regex });
      filter.$or = searchFilters;
    }

    const [items, total] = await Promise.all([
      Transaction.find(filter)
        .populate("materialId", "materialCode materialName qtyType packWeight loose")
        .populate("conversionMaterialId", "materialCode materialName qtyType packWeight loose")
        .sort({ dateTime: -1, _id: -1 })
        .skip((input.page - 1) * input.limit)
        .limit(input.limit)
        .lean(),
      Transaction.countDocuments(filter)
    ]);

    return NextResponse.json({
      items: user.role === "admin"
        ? items
        : items.map(({ createdBy: _createdBy, ...item }) => item),
      page: input.page,
      pages: Math.ceil(total / input.limit),
      total
    });
  } catch (error) {
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
