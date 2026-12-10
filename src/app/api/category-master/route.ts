import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { CategoryMaster, Plant } from "@/lib/models";
import { hasAnyCategoryMasterPermission, hasCategoryMasterPermission, hasPlantAccess } from "@/lib/permissions";
import { normalizeDuplicateValue, normalizePlantCode, isDuplicateKeyError } from "@/lib/duplicateValidation";
import { withApiResponse } from "@/lib/apiResponse";
import { uniquePlantCategoryOptions } from "@/lib/plantCategoryOptions";

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function getHandler(request: Request) {
  try {
    const url = new URL(request.url);
    const plantFilterValue = url.searchParams.get("plant");
    if (plantFilterValue !== null) {
      const user = await requireUser("inventory");
      if (plantFilterValue.length < 1) throw new Error("Choose a plant.");
      await connectDB();
      const plantFilter = mongoose.Types.ObjectId.isValid(plantFilterValue)
        ? { _id: plantFilterValue, active: true }
        : { plantCode: normalizePlantCode(plantFilterValue), active: true };
      const selectedPlant = await Plant.findOne(plantFilter).select("_id plantCode").lean();
      if (!selectedPlant) throw new Error("Plant not found or inactive.");
      if (!hasPlantAccess(user, selectedPlant.plantCode)) throw new Error("FORBIDDEN");
      const records = await CategoryMaster.find({ plantId: selectedPlant._id, status: "Active" })
        .select("_id categoryName normalizedCategoryName status")
        .sort({ categoryName: 1, _id: 1 })
        .lean();
      const items = uniquePlantCategoryOptions(records).map(category => ({
        _id: category._id,
        name: category.categoryName
      }));
      return NextResponse.json(items, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    const user = await requireUser("masters");
    if (!hasAnyCategoryMasterPermission(user)) throw new Error("FORBIDDEN");
    await connectDB();

    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "50");
    const plantCode = url.searchParams.get("plantCode")?.trim().toUpperCase() || "";
    const categorySearch = url.searchParams.get("category")?.trim() || "";
    const plantFilter: Record<string, unknown> = { active: true };
    if (user.role !== "admin") plantFilter.plantCode = { $in: user.accessPlants };
    const plants = await Plant.find(plantFilter).select("_id plantCode companyName").sort({ plantCode: 1 }).lean();
    const canView = hasCategoryMasterPermission(user, "view");

    if (!canView) return NextResponse.json({ items: [], plants, page, pages: 0, total: 0, canView });

    let selectedPlant;
    if (plantCode) {
      if (!hasPlantAccess(user, plantCode)) throw new Error("FORBIDDEN");
      selectedPlant = plants.find(plant => plant.plantCode === plantCode);
      if (!selectedPlant) throw new Error("Plant not found or inactive.");
    }

    const filter: Record<string, unknown> = { plantId: { $in: plants.map(plant => plant._id) } };
    if (selectedPlant) filter.plantId = selectedPlant._id;
    if (categorySearch) filter.categoryName = { $regex: escapeRegex(categorySearch), $options: "i" };
    const [items, total] = await Promise.all([
      CategoryMaster.find(filter).populate("plantId", "plantCode companyName")
        .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      CategoryMaster.countDocuments(filter)
    ]);

    return NextResponse.json({ items, plants, page, pages: Math.ceil(total / limit), total, canView });
  } catch (error) {
    return apiError(error);
  }
}

async function postHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (!hasCategoryMasterPermission(user, "add")) throw new Error("FORBIDDEN");
    const input = z.object({
      plantId: z.string().min(1),
      categoryNames: z.array(z.string().trim().min(1, "Enter every category name.").max(80).transform(value => value.toUpperCase())).min(1).max(40)
    }).parse(await request.json());
    if (!mongoose.Types.ObjectId.isValid(input.plantId)) throw new Error("Select a valid plant.");
    const names = input.categoryNames.map(name => name.normalize("NFKC").trim());
    const normalizedNames = names.map(normalizeDuplicateValue);
    const duplicateInSubmission = normalizedNames.find((name, index) => normalizedNames.indexOf(name) !== index);
    if (duplicateInSubmission) {
      const duplicateName = names[normalizedNames.indexOf(duplicateInSubmission)];
      throw new Error(`Duplicate category in this submission: ${duplicateName}`);
    }

    await connectDB();
    await CategoryMaster.init();
    const plant = await Plant.findOne({ _id: input.plantId, active: true }).select("_id plantCode").lean();
    if (!plant) throw new Error("Choose an active plant.");
    if (!hasPlantAccess(user, plant.plantCode)) throw new Error("FORBIDDEN");

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const existing = await CategoryMaster.findOne({
          plantId: plant._id, normalizedCategoryName: { $in: normalizedNames }
        }).select("categoryName").session(session).lean();
        if (existing) throw new Error(`Already exists: ${existing.categoryName}`);
        const actor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        await CategoryMaster.insertMany(names.map((categoryName, index) => ({
          plantId: plant._id,
          categoryName,
          normalizedCategoryName: normalizedNames[index],
          createdBy: actor
        })), { session, ordered: true });
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw new Error("Already exists.");
      throw error;
    } finally {
      await session.endSession();
    }

    return NextResponse.json({ created: names.length, message: `${names.length} categories created.` }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
