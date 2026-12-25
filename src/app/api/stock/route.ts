import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { BinRange, CategoryMaster, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { endOfLocalDay } from "@/lib/date";
import { getLatestCardBalance } from "@/lib/stockCalc";
import { stockBalanceAccumulators } from "@/lib/stockAggregation";
import { getStackCardAvailability } from "@/lib/stackCardAvailability";
import { parseBinCode } from "@/lib/binCode";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter, materialPlantsFilter } from "@/lib/materialPlants";
import { buildStackCardCategoryBalances, buildStackCardLedgerBalances, categoryNamesMatch } from "@/lib/stackCardCategoryStock";
import { uniquePlantCategoryOptions } from "@/lib/plantCategoryOptions";
import { resolveUserFinancialYear, financialYearBounds } from "@/lib/financialYear";

async function getHandler(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const view = z.enum(["options", "available", "stack-card", "report", "detail"]).parse(url.searchParams.get("view") || "options");
    const plantCode = url.searchParams.get("plantCode") || "";
    const financialYear = resolveUserFinancialYear(user, url.searchParams.get("financialYear") || undefined);
    const bounds = financialYearBounds(financialYear);
    if (view === "options" || view === "available") {
      await requireUser(view === "options" && url.searchParams.get("purpose") === "reports" ? "reports" : "inventory");
      await connectDB();
      const filter = allowedPlantFilter(user, plantCode || undefined);
      if (view === "available") {
        const stackCardId = url.searchParams.get("stackCardId");
        if (!stackCardId || !mongoose.Types.ObjectId.isValid(stackCardId)) return NextResponse.json({ available: 0 });
        const stackCard = await StackCard.findById(stackCardId).lean();
        if (!stackCard) throw new Error("Stack Card not found.");
        if (stackCard.financialYear !== financialYear) throw new Error("Stack Card is outside the selected Financial Year.");
        if (stackCard.financialYear !== financialYear) throw new Error("Stack Card is outside the selected Financial Year.");
        const asOf = url.searchParams.get("dateTime");
        const material = await Material.findById(stackCard.materialId).select("qtyType packWeight").lean();
        if (!material) throw new Error("Stack Card material not found.");
        const availability = await getStackCardAvailability(
          stackCard._id,
          allowedPlantFilter(user, stackCard.plantCode),
          material.qtyType,
          material.packWeight,
          asOf ? z.coerce.date().parse(asOf) : undefined
        );
        return NextResponse.json({
          available: availability.available,
          availableWeightKg: availability.availableWeightKg
        });
      }

      const materialCodes = plantCode ? [plantCode] : user.role === "admin" ? [] : user.accessPlants;
      const materialFilter: Record<string, unknown> = {
        active: true,
        ...(materialCodes.length ? materialPlantsFilter(materialCodes) : {})
      };
      const [plants, bins, materials] = await Promise.all([
        Plant.find(user.role === "admin" ? { active: true } : { plantCode: { $in: user.accessPlants }, active: true }).sort({ plantCode: 1 }).lean(),
        BinRange.find({ ...filter, active: true }).sort({ prefix: 1, fromSequence: 1 }).lean(),
        Material.find(materialFilter).sort({ materialName: 1 }).lean()
      ]);
      const categoryRecords = plants.length
        ? await CategoryMaster.find({ plantId: { $in: plants.map(plant => plant._id) }, status: "Active" })
          .select("_id plantId categoryName normalizedCategoryName status")
          .sort({ categoryName: 1, _id: 1 })
          .lean()
        : [];
      const categories = plants.flatMap(plant =>
        uniquePlantCategoryOptions(categoryRecords.filter(category => String(category.plantId) === String(plant._id)))
          .map(category => ({ ...category, plantId: String(plant._id), plantCode: plant.plantCode }))
      );
      return NextResponse.json({ plants, bins, materials, categories }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    await requireUser(view === "detail" ? "dashboard" : "reports");
    await connectDB();
    if (!plantCode) throw new Error("Choose a plant.");
    const plantFilter = allowedPlantFilter(user, plantCode);
    const binNo = url.searchParams.get("binNo");
    const materialId = url.searchParams.get("materialId");
    if (view === "detail") {
      const parsedDate = z.coerce.date().parse(url.searchParams.get("date") || new Date());
      const date = parsedDate < bounds.start ? bounds.start : parsedDate >= bounds.end ? new Date(bounds.end.getTime() - 1) : parsedDate;
      const offset = z.coerce.number().int().min(-840).max(840).parse(url.searchParams.get("timezoneOffset") || "0");
      const end = endOfLocalDay(date, offset);
      const category = url.searchParams.get("category") || "";
      const materialIds = (url.searchParams.get("materialIds") || materialId || "")
        .split(",").map(value => value.trim()).filter(Boolean);
      if (!materialIds.length || !category) throw new Error("Select a material and category.");
      if (materialIds.some(id => !mongoose.Types.ObjectId.isValid(id))) throw new Error("Choose a valid material.");
      const objectIds = materialIds.map(id => new mongoose.Types.ObjectId(id));
      const categoryCardFilter = { ...plantFilter, plantCode, financialYear, materialId: { $in: objectIds } };
      const [cards, transactionGroups, plant] = await Promise.all([
        StackCard.find(categoryCardFilter).lean(),
        Transaction.aggregate([
          { $match: { ...plantFilter, plantCode, financialYear, materialId: { $in: objectIds }, isDeleted: { $ne: true }, dateTime: { $lte: end } } },
          { $group: {
            _id: {
              stackCardId: { $ifNull: ["$stackCardId", null] },
              plantCode: "$plantCode", binNo: "$binNo", materialId: "$materialId", category: "$category"
            },
            ...stockBalanceAccumulators()
          } }
        ]),
        Plant.findOne({ ...plantFilter, plantCode }).select("_id").lean()
      ]);
      if (!plant) throw new Error("Plant not found.");
      const [categoryRecords, materials] = await Promise.all([
        CategoryMaster.find({ plantId: plant._id }).select("_id plantId categoryName historicalNames status").lean(),
        Material.find({ _id: { $in: objectIds } }).select("qtyType packWeight").lean()
      ]);
      if (!materials.length) throw new Error("Material not found.");
      const balances = buildStackCardCategoryBalances(
        cards,
        transactionGroups,
        categoryRecords.map(record => ({ ...record, plantCode }))
      ).filter(stock =>
        categoryNamesMatch(stock.card.category || "", category)
        || categoryNamesMatch(stock.categoryName, category)
      );
      const grouped = new Map<string, { binNo: string; balance: number }>();
      for (const stock of balances) {
        const key = `${stock.card.binPrefix}:${stock.card.binSequence}`;
        const current = grouped.get(key) || { binNo: stock.card.binNo, balance: 0 };
        current.balance += stock.balance;
        grouped.set(key, current);
      }
      const rows = Array.from(grouped.values())
        .sort((left, right) => left.binNo.localeCompare(right.binNo))
        .map(row => ({ ...row, date: end.toISOString() }));
      return NextResponse.json({ rows, total: rows.reduce((sum, row) => sum + row.balance, 0) });
    }
    if (view === "stack-card") {
      const stackCardId = url.searchParams.get("stackCardId");
      if (!stackCardId || !mongoose.Types.ObjectId.isValid(stackCardId)) throw new Error("Select a Stack Card.");
      const stackCard = await StackCard.findById(stackCardId).lean();
      if (!stackCard) throw new Error("Stack Card not found.");
      const cardPlantFilter = allowedPlantFilter(user, stackCard.plantCode);
      const [plant, material, transactions] = await Promise.all([
        Plant.findOne({ ...cardPlantFilter, plantCode: stackCard.plantCode }).lean(),
        Material.findOne({ ...cardPlantFilter, _id: stackCard.materialId, ...materialPlantFilter(stackCard.plantCode) }).lean(),
        Transaction.find({ stackCardId: stackCard._id }).sort({ dateTime: 1, _id: 1 }).lean()
      ]);
      if (!plant || !material) throw new Error("Plant or material not found.");
      const calculated = getLatestCardBalance(transactions, material.qtyType, material.packWeight);
      return NextResponse.json({ stackCard, plant, material, rows: calculated.rows, balance: calculated.balance });
    }

    const parsedDate = z.coerce.date().parse(url.searchParams.get("date") || new Date());
    const date = parsedDate < bounds.start ? bounds.start : parsedDate >= bounds.end ? new Date(bounds.end.getTime() - 1) : parsedDate;
    const offset = z.coerce.number().int().min(-840).max(840).parse(url.searchParams.get("timezoneOffset") || "0");
    const end = endOfLocalDay(date, offset);
    const match: Record<string, unknown> = { ...plantFilter, financialYear, isDeleted: { $ne: true }, dateTime: { $lte: end } };
    const cardFilter: Record<string, unknown> = { ...plantFilter, plantCode, financialYear };
    if (binNo) {
      const parsedBin = parseBinCode(binNo);
      match.binPrefix = parsedBin.prefix;
      match.binSequence = parsedBin.sequence;
      cardFilter.binPrefix = parsedBin.prefix;
      cardFilter.binSequence = parsedBin.sequence;
    }
    if (materialId) {
      if (!mongoose.Types.ObjectId.isValid(materialId)) throw new Error("Choose a valid material.");
      const objectId = new mongoose.Types.ObjectId(materialId);
      match.materialId = objectId;
      cardFilter.materialId = objectId;
    }
    const [cards, transactions, plant] = await Promise.all([
      StackCard.find(cardFilter).lean(),
      Transaction.find(match).sort({ dateTime: 1, _id: 1 }).lean(),
      Plant.findOne({ ...plantFilter, plantCode }).select("_id").lean()
    ]);
    if (!plant) throw new Error("Plant not found.");
    const [categoryRecords, materials] = await Promise.all([
      CategoryMaster.find({ plantId: plant._id }).select("_id plantId categoryName historicalNames status").lean(),
      cards.length ? Material.find({ _id: { $in: cards.map(card => card.materialId) } })
        .select("materialCode materialName qtyType packWeight").lean() : []
    ]);
    const materialsById = new Map(materials.map(material => [String(material._id), material]));
    const balances = buildStackCardLedgerBalances(
      cards, transactions, categoryRecords.map(record => ({ ...record, plantCode })), materialsById, end
    ).filter(stock => stock.hasTransactions);
    const grouped = new Map<string, {
      plantCode: string;
      binNo: string;
      materialCode: string;
      materialName: string;
      qtyType: string;
      category: string;
      quantity: number;
      weightMT: number;
      binPrefix: string;
      binSequence: number;
    }>();
    for (const stock of balances) {
      const material = materialsById.get(String(stock.card.materialId));
      if (!material) continue;
      const categoryKey = stock.categoryId || stock.categoryName.toLocaleLowerCase("en-US");
      const key = JSON.stringify([stock.card.binPrefix, stock.card.binSequence, stock.card.materialId, categoryKey]);
      const current = grouped.get(key);
      if (current) {
        current.quantity += stock.balance;
        current.weightMT += stock.weightMT;
      } else {
        grouped.set(key, {
          plantCode: stock.card.plantCode,
          binNo: stock.card.binNo,
          materialCode: material.materialCode,
          materialName: material.materialName,
          qtyType: material.qtyType,
          category: stock.categoryName,
          quantity: stock.balance,
          weightMT: stock.weightMT,
          binPrefix: stock.card.binPrefix || "",
          binSequence: stock.card.binSequence || 0
        });
      }
    }
    const rows = Array.from(grouped.values())
      .sort((left, right) => left.plantCode.localeCompare(right.plantCode)
        || left.binPrefix.localeCompare(right.binPrefix)
        || left.binSequence - right.binSequence
        || left.materialCode.localeCompare(right.materialCode)
        || left.category.localeCompare(right.category))
      .map(({ binPrefix: _binPrefix, binSequence: _binSequence, ...row }) => row);
    return NextResponse.json({
      rows,
      totalQty: rows.reduce((sum, row) => sum + row.quantity, 0),
      totalWeightMT: rows.reduce((sum, row) => sum + row.weightMT, 0)
    });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
