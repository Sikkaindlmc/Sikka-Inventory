import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { BinRange, CategoryMaster, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { endOfLocalDay } from "@/lib/date";
import { calculateRunningBalance, calculateRunningWeight } from "@/lib/stockCalc";
import { aggregateWeightMT, stockBalanceAccumulators } from "@/lib/stockAggregation";
import { quantityKg } from "@/lib/weightCalc";
import { parseBinCode } from "@/lib/binCode";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantFilter, materialPlantsFilter } from "@/lib/materialPlants";
import { buildStackCardCategoryBalances, categoryNamesMatch } from "@/lib/stackCardCategoryStock";
import { uniquePlantCategoryOptions } from "@/lib/plantCategoryOptions";

async function getHandler(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const view = z.enum(["options", "available", "stack-card", "report", "detail"]).parse(url.searchParams.get("view") || "options");
    const plantCode = url.searchParams.get("plantCode") || "";
    if (view === "options" || view === "available") {
      await requireUser(view === "options" && url.searchParams.get("purpose") === "reports" ? "reports" : "inventory");
      await connectDB();
      const filter = allowedPlantFilter(user, plantCode || undefined);
      if (view === "available") {
        const stackCardId = url.searchParams.get("stackCardId");
        if (!stackCardId || !mongoose.Types.ObjectId.isValid(stackCardId)) return NextResponse.json({ available: 0 });
        const stackCard = await StackCard.findById(stackCardId).lean();
        if (!stackCard) throw new Error("Stack Card not found.");
        const asOf = url.searchParams.get("dateTime");
        const match: Record<string, unknown> = {
          ...allowedPlantFilter(user, stackCard.plantCode),
          stackCardId: stackCard._id, isDeleted: { $ne: true }
        };
        if (asOf) match.dateTime = { $lte: z.coerce.date().parse(asOf) };
        const [result] = await Transaction.aggregate([
          { $match: match },
          { $group: { _id: null, ...stockBalanceAccumulators() } }
        ]);
        const material = await Material.findById(stackCard.materialId).select("qtyType packWeight").lean();
        if (!material) throw new Error("Stack Card material not found.");
        const availableWeightKg = result
          ? quantityKg(result.weightBalanceQty || 0, material.qtyType, material.packWeight) + (result.explicitWeightKg || 0)
          : 0;
        return NextResponse.json({
          available: result?.balance || 0,
          availableWeightKg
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
      const date = z.coerce.date().parse(url.searchParams.get("date") || new Date());
      const offset = z.coerce.number().int().min(-840).max(840).parse(url.searchParams.get("timezoneOffset") || "0");
      const end = endOfLocalDay(date, offset);
      const category = url.searchParams.get("category") || "";
      const materialIds = (url.searchParams.get("materialIds") || materialId || "")
        .split(",").map(value => value.trim()).filter(Boolean);
      if (!materialIds.length || !category) throw new Error("Select a material and category.");
      if (materialIds.some(id => !mongoose.Types.ObjectId.isValid(id))) throw new Error("Choose a valid material.");
      const objectIds = materialIds.map(id => new mongoose.Types.ObjectId(id));
      const categoryCardFilter = { ...plantFilter, plantCode, materialId: { $in: objectIds } };
      const [cards, transactionGroups, plant] = await Promise.all([
        StackCard.find(categoryCardFilter).lean(),
        Transaction.aggregate([
          { $match: { ...plantFilter, plantCode, materialId: { $in: objectIds }, isDeleted: { $ne: true }, dateTime: { $lte: end } } },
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
      const quantityRows = calculateRunningBalance(transactions);
      const weightRows = calculateRunningWeight(transactions, material.qtyType, material.packWeight);
      const rows = quantityRows.map((tx, index) => ({ ...tx, balanceWeight: weightRows[index].balanceWeight }));
      const balance = rows.at(-1)?.balance || 0;
      return NextResponse.json({ stackCard, plant, material, rows, balance });
    }

    const date = z.coerce.date().parse(url.searchParams.get("date") || new Date());
    const offset = z.coerce.number().int().min(-840).max(840).parse(url.searchParams.get("timezoneOffset") || "0");
    const end = endOfLocalDay(date, offset);
    const match: Record<string, unknown> = { ...plantFilter, isDeleted: { $ne: true }, dateTime: { $lte: end } };
    const cardFilter: Record<string, unknown> = { ...plantFilter, plantCode };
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
    const [cards, transactionGroups, plant] = await Promise.all([
      StackCard.find(cardFilter).lean(),
      Transaction.aggregate([
        { $match: match },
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
      cards.length ? Material.find({ _id: { $in: cards.map(card => card.materialId) } })
        .select("materialCode materialName qtyType packWeight").lean() : []
    ]);
    const balances = buildStackCardCategoryBalances(
      cards,
      transactionGroups,
      categoryRecords.map(record => ({ ...record, plantCode }))
    ).filter(stock => stock.hasTransactions);
    const materialsById = new Map(materials.map(material => [String(material._id), material]));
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
        current.weightMT += aggregateWeightMT(stock.weightBalanceQty, stock.explicitWeightKg, material.qtyType, material.packWeight);
      } else {
        grouped.set(key, {
          plantCode: stock.card.plantCode,
          binNo: stock.card.binNo,
          materialCode: material.materialCode,
          materialName: material.materialName,
          qtyType: material.qtyType,
          category: stock.categoryName,
          quantity: stock.balance,
          weightMT: aggregateWeightMT(stock.weightBalanceQty, stock.explicitWeightKg, material.qtyType, material.packWeight),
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
