import { NextResponse } from "next/server";
import { apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Material } from "@/lib/models";
import { materialPlantFilter, materialPlantsFilter } from "@/lib/materialPlants";
import { withApiResponse } from "@/lib/apiResponse";

async function getHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    await connectDB();
    const plantCode = new URL(request.url).searchParams.get("plantCode")?.trim().toUpperCase() || "";
    if (user.role !== "admin" && plantCode && !user.accessPlants.includes(plantCode)) throw new Error("FORBIDDEN");
    const filter = {
      active: true,
      ...(plantCode ? materialPlantFilter(plantCode) : user.role === "admin" ? {} : materialPlantsFilter(user.accessPlants))
    };
    const items = await Material.find(filter).sort({ materialCode: 1 }).lean();
    return NextResponse.json({ items });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
