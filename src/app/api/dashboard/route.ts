import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { CategoryMaster, Material, Plant, StackCard, Transaction } from "@/lib/models";
import { endOfLocalDay } from "@/lib/date";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantCodes, materialPlantFilter, materialPlantsFilter } from "@/lib/materialPlants";
import { normalizeDuplicateValue } from "@/lib/duplicateValidation";
import { buildPlantCategoryBalances } from "@/lib/dashboardCategories";
import { buildStackCardLedgerBalances, standardCategoryBucket } from "@/lib/stackCardCategoryStock";
import { aggregateDashboardProductRows } from "@/lib/dashboardStockRows";
import { resolveUserFinancialYear, financialYearBounds } from "@/lib/financialYear";

async function getHandler(request: Request) {
  try {
    const user = await requireUser("dashboard");
    const url = new URL(request.url);
    const financialYear = resolveUserFinancialYear(user, url.searchParams.get("financialYear") || undefined);
    const bounds = financialYearBounds(financialYear);
    const parsedDate = z.coerce.date().parse(url.searchParams.get("date") || new Date());
    const date = parsedDate < bounds.start ? bounds.start : parsedDate >= bounds.end ? new Date(bounds.end.getTime() - 1) : parsedDate;
    const plantCode = (url.searchParams.get("plantCode") || "").trim().toUpperCase();
    const page = Math.max(1, z.coerce.number().int().parse(url.searchParams.get("page") || "1"));
    const limit = Math.min(100, Math.max(1, z.coerce.number().int().parse(url.searchParams.get("limit") || "30")));
    await connectDB();
    const plants = await Plant.find(user.role === "admin" ? { active: true } : { plantCode: { $in: user.accessPlants }, active: true })
      .sort({ plantCode: 1 }).lean();
    const plantFilter = allowedPlantFilter(user, plantCode || undefined);
    const selectedPlants = plants.filter(plant => !plantCode || plant.plantCode === plantCode);
    const targetPlantCodes = selectedPlants.map(plant => plant.plantCode);
    const materialFilter = plantCode
      ? materialPlantFilter(plantCode)
      : user.role === "admin" ? {} : materialPlantsFilter(user.accessPlants);
    const materials = await Material.find(materialFilter).sort({ plantCode: 1, materialCode: 1 }).lean();
    const assignedPlants = materials.flatMap(material =>
      materialPlantCodes(material)
        .filter(code => targetPlantCodes.includes(code))
        .map(code => ({ material, plantCode: code }))
    ).sort((left, right) => left.plantCode.localeCompare(right.plantCode) || left.material.materialName.localeCompare(right.material.materialName));
    const offset = z.coerce.number().int().min(-840).max(840).parse(url.searchParams.get("timezoneOffset") || "0");
    const end = endOfLocalDay(date, offset);
    const plantIds = selectedPlants.map(plant => plant._id);
    const [cards, transactions, categoryRecords] = targetPlantCodes.length ? await Promise.all([
      StackCard.find({ plantCode: { $in: targetPlantCodes }, financialYear }).lean(),
      Transaction.find({ ...plantFilter, financialYear, isDeleted: { $ne: true }, dateTime: { $lte: end } }).lean(),
      CategoryMaster.find({ plantId: { $in: plantIds } })
        .select("_id plantId categoryName historicalNames status")
        .lean()
    ]) : [[], [], []];
    const plantCodeById = new Map(selectedPlants.map(plant => [String(plant._id), plant.plantCode]));
    const categories = categoryRecords.map(category => ({
      ...category,
      plantCode: plantCodeById.get(String(category.plantId)) || ""
    }));
    const materialsById = new Map(materials.map(material => [String(material._id), material]));
    const cardBalances = buildStackCardLedgerBalances(cards, transactions, categories, materialsById, end);
    const assignedKeys = new Set(assignedPlants.map(({ material, plantCode: code }) => `${code}:${material._id}`));
    const rowBalances = new Map<string, { good: number; damage: number; weightMT: number }>();
    for (const stock of cardBalances) {
      const materialId = String(stock.card.materialId);
      const key = `${stock.card.plantCode}:${materialId}`;
      const material = materialsById.get(materialId);
      if (!material || !assignedKeys.has(key)) continue;
      const bucket = standardCategoryBucket(stock.categoryName);
      const current = rowBalances.get(key) || { good: 0, damage: 0, weightMT: 0 };
      if (bucket === "good" || bucket === "damage") current[bucket] += stock.balance;
      current.weightMT += stock.weightMT;
      rowBalances.set(key, current);
    }

    const allRows = assignedPlants.map(({ material, plantCode: materialPlantCode }) => {
      const stock = rowBalances.get(`${materialPlantCode}:${material._id}`) || { good: 0, damage: 0, weightMT: 0 };
      return {
        plantCode: materialPlantCode,
        materialId: String(material._id),
        materialIds: [String(material._id)],
        materialCode: material.materialCode,
        materialName: material.materialName,
        qtyType: material.qtyType,
        good: stock.good,
        damage: stock.damage,
        total: stock.good + stock.damage,
        weightMT: stock.weightMT
      };
    });
    const sodaAshLightRows = assignedPlants.filter(({ material }) =>
      material.materialName.toLocaleUpperCase("en-US").includes("SODA ASH LIGHT")
    );
    if (process.env.NODE_ENV !== "production" && sodaAshLightRows.length) {
      for (const { material, plantCode: materialPlantCode } of sodaAshLightRows) {
        const materialCards = cardBalances
          .filter(stock => stock.card.plantCode === materialPlantCode && String(stock.card.materialId) === String(material._id))
          .map(stock => ({
            stackCardId: String(stock.card._id),
            binNo: stock.card.binNo,
            category: stock.categoryName,
            balanceQty: stock.balance,
            weightMT: stock.weightMT.toFixed(3)
          }));
        console.info("[dashboard-stack-card-weights]", {
          plantCode: materialPlantCode,
          materialName: material.materialName,
          asOf: end.toISOString(),
          cards: materialCards,
          sumWeightMT: materialCards
            .reduce((sum, card) => sum + Number(card.weightMT), 0)
            .toFixed(3)
        });
      }
    }
    const rows = aggregateDashboardProductRows(allRows).filter(row => row.total > 0);
    const totals = rows.reduce((total, row) => ({
      good: total.good + row.good,
      damage: total.damage + row.damage,
      total: total.total + row.total,
      weightMT: total.weightMT + row.weightMT
    }), { good: 0, damage: 0, total: 0, weightMT: 0 });

    const categoriesByPlant = new Map<string, string[]>();
    for (const category of categories) {
      const key = normalizeDuplicateValue(category.plantCode);
      const names = categoriesByPlant.get(key) || [];
      names.push(category.categoryName);
      categoriesByPlant.set(key, names);
    }
    const categoryQuantitiesByPlant = new Map<string, Map<string, number>>();
    const categoryWeightsByPlant = new Map<string, Map<string, number>>();
    const categoryUnitsByPlant = new Map<string, Map<string, Set<string>>>();
    const plantUnits = new Map<string, Set<string>>();
    const plantBalance = new Map<string, number>();
    const plantWeight = new Map<string, number>();
    for (const stock of cardBalances) {
      const material = materialsById.get(String(stock.card.materialId));
      if (!material || !assignedKeys.has(`${stock.card.plantCode}:${material._id}`)) continue;
      const plantKey = normalizeDuplicateValue(stock.card.plantCode);
      plantBalance.set(plantKey, (plantBalance.get(plantKey) || 0) + stock.balance);
      plantWeight.set(plantKey, (plantWeight.get(plantKey) || 0) + stock.weightMT);
      const categoryName = stock.categoryName;
      const categoryKey = normalizeDuplicateValue(categoryName);
      const quantities = categoryQuantitiesByPlant.get(plantKey) || new Map<string, number>();
      quantities.set(categoryKey, (quantities.get(categoryKey) || 0) + stock.balance);
      categoryQuantitiesByPlant.set(plantKey, quantities);
      const weights = categoryWeightsByPlant.get(plantKey) || new Map<string, number>();
      weights.set(categoryKey, (weights.get(categoryKey) || 0) + stock.weightMT);
      categoryWeightsByPlant.set(plantKey, weights);
      const names = categoriesByPlant.get(plantKey) || [];
      if (!names.some(name => normalizeDuplicateValue(name) === categoryKey)) names.push(categoryName);
      categoriesByPlant.set(plantKey, names);
      if (stock.balance !== 0) {
        const units = categoryUnitsByPlant.get(plantKey) || new Map<string, Set<string>>();
        const unitsForCategory = units.get(categoryKey) || new Set<string>();
        unitsForCategory.add(material.qtyType);
        units.set(categoryKey, unitsForCategory);
        categoryUnitsByPlant.set(plantKey, units);
        const unitsForPlant = plantUnits.get(plantKey) || new Set<string>();
        unitsForPlant.add(material.qtyType);
        plantUnits.set(plantKey, unitsForPlant);
      }
    }

    const plantTotals = selectedPlants.map(plant => {
      const key = normalizeDuplicateValue(plant.plantCode);
      const units = plantUnits.get(key) || new Set<string>();
      const categoryUnits = categoryUnitsByPlant.get(key) || new Map<string, Set<string>>();
      return {
        plantCode: plant.plantCode,
        plantName: plant.companyName,
        balanceQty: plantBalance.get(key) || 0,
        weightMT: plantWeight.get(key) || 0,
        categoryCount: categoryRecords.filter(category => String(category.plantId) === String(plant._id)).length,
        categories: buildPlantCategoryBalances(
          categoriesByPlant.get(key) || [],
          categoryQuantitiesByPlant.get(key) || new Map<string, number>(),
          categoryUnits,
          units,
          categoryWeightsByPlant.get(key) || new Map<string, number>()
        )
      };
    });
    const totalRows = rows.length;
    const pageRows = rows.slice((page - 1) * limit, page * limit);
    return NextResponse.json({ rows: pageRows, plants, plantTotals, totals, page, pages: Math.max(1, Math.ceil(totalRows / limit)), totalRows, date: end.toISOString() });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
