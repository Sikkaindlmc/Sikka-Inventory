import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { CategoryMaster, CategoryMasterAudit, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { hasCategoryMasterPermission, hasPlantAccess } from "@/lib/permissions";
import { isDuplicateKeyError, normalizeDuplicateValue } from "@/lib/duplicateValidation";
import { materialPlantFilter } from "@/lib/materialPlants";
import { withApiResponse } from "@/lib/apiResponse";
import { categoryNameVariants } from "@/lib/stackCardCategoryStock";

type Context = { params: { id: string } };

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function patchHandler(request: Request, context: Context) {
  try {
    const user = await requireUser("masters");
    if (!hasCategoryMasterPermission(user, "edit")) throw new Error("FORBIDDEN");
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Category not found.");
    const input = z.object({ categoryName: z.string().trim().min(1).max(80).transform(value => value.toUpperCase()) }).strict().parse(await request.json());
    const categoryName = input.categoryName.normalize("NFKC").trim();
    const normalizedCategoryName = normalizeDuplicateValue(categoryName);

    await connectDB();
    await CategoryMaster.init();
    const record = await CategoryMaster.findById(context.params.id);
    if (!record) throw new Error("Category not found.");
    const plant = await Plant.findById(record.plantId).select("plantCode").lean();
    if (!plant || !hasPlantAccess(user, plant.plantCode)) throw new Error("FORBIDDEN");
    if (await CategoryMaster.exists({
      plantId: record.plantId,
      normalizedCategoryName,
      _id: { $ne: record._id }
    })) throw new Error(`Already exists: ${categoryName}`);

    if (record.normalizedCategoryName !== normalizedCategoryName) {
      const historicalNames = new Set(record.historicalNames || []);
      historicalNames.add(record.categoryName);
      record.historicalNames = Array.from(historicalNames);
    }
    record.categoryName = categoryName;
    record.normalizedCategoryName = normalizedCategoryName;
    record.updatedBy = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
    const item = await record.save();
    return NextResponse.json({ item });
  } catch (error) {
    if (isDuplicateKeyError(error)) return apiError(new Error("Already exists."));
    return apiError(error);
  }
}

async function deleteHandler(request: Request, context: Context) {
  try {
    const user = await requireUser("masters");
    if (!hasCategoryMasterPermission(user, "delete")) throw new Error("FORBIDDEN");
    if (!mongoose.Types.ObjectId.isValid(context.params.id)) throw new Error("Category not found.");
    z.object({ confirmation: z.literal("DELETE") }).strict().parse(await request.json());
    await connectDB();
    await CategoryMaster.init();
    await CategoryMasterAudit.init();

    const session = await mongoose.startSession();
    let result: { permanentlyDeleted: boolean; message: string } | undefined;
    try {
      await session.withTransaction(async () => {
        const record = await CategoryMaster.findById(context.params.id).session(session);
        if (!record) throw new Error("Category not found.");
        const plant = await Plant.findById(record.plantId).select("plantCode").session(session).lean();
        if (!plant || !hasPlantAccess(user, plant.plantCode)) throw new Error("FORBIDDEN");

        const actor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        const names = Array.from(new Set([record.categoryName, ...(record.historicalNames || [])]
          .flatMap(categoryNameVariants)));
        const namePatterns = names.map(name => new RegExp(`^${escapeRegex(name)}$`, "i"));
        const [materialUse, stackCardUse, transactionUse] = await Promise.all([
          Material.exists({ ...materialPlantFilter(plant.plantCode), category: { $in: namePatterns } }).session(session),
          StackCard.exists({
            plantCode: plant.plantCode,
            $or: [{ categoryId: record._id }, { category: { $in: namePatterns } }]
          }).session(session),
          Transaction.exists({ plantCode: plant.plantCode, category: { $in: namePatterns } }).session(session)
        ]);

        if (materialUse || stackCardUse || transactionUse) {
          record.status = "Inactive";
          record.deletedBy = actor;
          record.deletedAt = new Date();
          record.updatedBy = actor;
          await record.save({ session });
          result = {
            permanentlyDeleted: false,
            message: "This category is in use, so it was deactivated instead of permanently deleted."
          };
          return;
        }

        await CategoryMasterAudit.create([{
          categoryId: record._id,
          plantId: record.plantId,
          plantCode: plant.plantCode,
          categoryName: record.categoryName,
          deletedBy: actor,
          deletedAt: new Date()
        }], { session, ordered: true });
        await CategoryMaster.deleteOne({ _id: record._id }).session(session);
        result = { permanentlyDeleted: true, message: "Category permanently deleted." };
      });
    } finally {
      await session.endSession();
    }

    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}

export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(deleteHandler);
