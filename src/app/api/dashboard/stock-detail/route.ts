import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { endOfLocalDay } from "@/lib/date";
import { CategoryMaster, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { aggregateWeightMT, stockBalanceAccumulators } from "@/lib/stockAggregation";
import { buildStackCardCategoryBalances } from "@/lib/stackCardCategoryStock";
import { withApiResponse } from "@/lib/apiResponse";

async function getHandler(request: Request) {
  try {
    const user = await requireUser("dashboard");
    const url = new URL(request.url);
    const plantCode = url.searchParams.get("plantCode")?.trim().toUpperCase() || "";
    if (!plantCode) return NextResponse.json({ plant: null, rows: [], totals: { balanceQty: 0, weightMT: 0 } });
    const date = z.coerce.date().parse(url.searchParams.get("date") || new Date());
    const timezoneOffset = z.coerce.number().int().min(-840).max(840).parse(url.searchParams.get("timezoneOffset") || "0");
    const end = endOfLocalDay(date, timezoneOffset);
    await connectDB();
    const plantFilter = allowedPlantFilter(user, plantCode);
    const plant = await Plant.findOne({ ...plantFilter, plantCode, active: true }).select("plantCode companyName _id").lean();
    if (!plant) throw new Error("Choose an active plant you have access to.");
    const [cards, transactionGroups, categoryRecords] = await Promise.all([
      StackCard.find({ plantCode }).lean(),
      Transaction.aggregate([
        { $match: { plantCode, isDeleted: { $ne: true }, dateTime: { $lte: end } } },
        { $group: {
          _id: {
            stackCardId: { $ifNull: ["$stackCardId", null] },
            plantCode: "$plantCode", binNo: "$binNo", materialId: "$materialId", category: "$category"
          },
          ...stockBalanceAccumulators()
        } }
      ]),
      CategoryMaster.find({ plantId: plant._id }).select("_id plantId categoryName historicalNames status").lean()
    ]);
    const cardBalances = buildStackCardCategoryBalances(cards, transactionGroups, categoryRecords.map(category => ({
      ...category,
      plantCode
    })));
    const materialIds = Array.from(new Set(cardBalances.map(stock => String(stock.card.materialId))));
    const materials = materialIds.length
      ? await Material.find({ _id: { $in: materialIds } }).select("materialCode materialName qtyType packWeight").lean()
      : [];
    const materialsById = new Map(materials.map(material => [String(material._id), material]));
    const grouped = new Map<string, {
      plantCode: string;
      binNo: string;
      materialName: string;
      categoryId: string | null;
      category: string;
      balanceQty: number;
      qtyType: string;
      weightMT: number;
      sortPrefix: string;
      sortSequence: number;
    }>();
    for (const stock of cardBalances) {
      if (stock.balance <= 0) continue;
      const materialId = String(stock.card.materialId);
      const material = materialsById.get(materialId);
      if (!material) continue;
      const categoryKey = stock.categoryId || stock.categoryName.toLocaleLowerCase("en-US");
      const key = JSON.stringify([stock.card.binNo, materialId, categoryKey]);
      const current = grouped.get(key);
      if (current) {
        current.balanceQty += stock.balance;
        current.weightMT += aggregateWeightMT(stock.weightBalanceQty, stock.explicitWeightKg, material.qtyType, material.packWeight);
      } else {
        grouped.set(key, {
          plantCode,
          binNo: stock.card.binNo,
          materialName: material.materialName,
          categoryId: stock.categoryId,
          category: stock.categoryName,
          balanceQty: stock.balance,
          qtyType: material.qtyType,
          weightMT: aggregateWeightMT(stock.weightBalanceQty, stock.explicitWeightKg, material.qtyType, material.packWeight),
          sortPrefix: stock.card.binPrefix,
          sortSequence: stock.card.binSequence
        });
      }
    }
    const rows = Array.from(grouped.values())
      .sort((left, right) => left.sortPrefix.localeCompare(right.sortPrefix)
        || left.sortSequence - right.sortSequence
        || left.materialName.localeCompare(right.materialName)
        || left.category.localeCompare(right.category))
      .map(({ sortPrefix: _sortPrefix, sortSequence: _sortSequence, ...row }) => row);
    const totals = rows.reduce((result, row) => ({
      balanceQty: result.balanceQty + row.balanceQty,
      weightMT: result.weightMT + row.weightMT
    }), { balanceQty: 0, weightMT: 0 });
    return NextResponse.json({ plant, rows, totals });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
