import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { CategoryMaster, Plant, StackCard, Transaction } from "../src/lib/models";
import { normalizeDuplicateValue, normalizePlantCode, stackCardDuplicateFields } from "../src/lib/duplicateValidation";
import { findCategoryMasterMatch } from "../src/lib/stackCardCategoryStock";
import { acquireStockLock, initializeStockLock } from "../src/lib/stockLock";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

type MigrationPlan = {
  card: {
    _id: mongoose.Types.ObjectId;
    plantCode: string;
    binNo: string;
    materialId: mongoose.Types.ObjectId;
    materialCodeNormalized: string;
    category: string;
    categoryId?: mongoose.Types.ObjectId;
    categoryNormalized?: string;
    binNoNormalized?: string;
  };
  category: { _id: mongoose.Types.ObjectId; categoryName: string };
};

function getArgument(name: string) {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

function insideRepository(filePath: string) {
  const relative = path.relative(process.cwd(), filePath);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function categoryKey(card: MigrationPlan["card"], categoryName: string) {
  return JSON.stringify([
    normalizeDuplicateValue(card.binNo),
    normalizeDuplicateValue(card.materialCodeNormalized),
    normalizeDuplicateValue(categoryName)
  ]);
}

async function migrateStackCardCategoryIds() {
  const writeMode = process.argv.includes("--write");
  const dryRun = process.argv.includes("--dry-run") || !writeMode;
  if (writeMode && process.argv.includes("--dry-run")) {
    throw new Error("Choose either --dry-run or --write, not both.");
  }
  const requestedBackupPath = getArgument("--backup-file");
  const backupPath = path.resolve(requestedBackupPath || path.resolve(
    process.cwd(),
    "..",
    `stack-card-category-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
  ));
  if (insideRepository(backupPath)) {
    throw new Error("Keep the migration backup outside the repository.");
  }

  await connectDB();
  const cards = await StackCard.find({})
    .select("_id plantCode binNo binNoNormalized materialId materialCodeNormalized category categoryId categoryNormalized")
    .lean();
  const plantCodes = Array.from(new Set(cards.map(card => normalizePlantCode(card.plantCode))));
  const plants = plantCodes.length
    ? await Plant.find({ plantCode: { $in: plantCodes } }).select("_id plantCode").lean()
    : [];
  const plantByCode = new Map(plants.map(plant => [normalizePlantCode(plant.plantCode), plant]));
  const plantIds = plants.map(plant => plant._id);
  const categoryRecords = plantIds.length
    ? await CategoryMaster.find({ plantId: { $in: plantIds }, status: "Active" })
      .select("_id plantId categoryName historicalNames status")
      .sort({ categoryName: 1, _id: 1 })
      .lean()
    : [];
  const plantCodeById = new Map(plants.map(plant => [String(plant._id), normalizePlantCode(plant.plantCode)]));
  const categoriesByPlant = new Map<string, typeof categoryRecords>();
  for (const category of categoryRecords) {
    const plantCode = plantCodeById.get(String(category.plantId));
    if (!plantCode) continue;
    const current = categoriesByPlant.get(plantCode) || [];
    current.push(category);
    categoriesByPlant.set(plantCode, current);
  }

  const plans: MigrationPlan[] = [];
  const unresolved: string[] = [];
  let resolvedCount = 0;
  const categoryById = new Map(categoryRecords.map(category => [String(category._id), category]));
  for (const card of cards) {
    const plantCode = normalizePlantCode(card.plantCode);
    const plant = plantByCode.get(plantCode);
    const cardLabel = `${plantCode}/${card.binNo} (${card._id})`;
    if (!plant) {
      unresolved.push(`${cardLabel}: plant not found.`);
      continue;
    }

    const currentCategory = card.categoryId ? categoryById.get(String(card.categoryId)) : undefined;
    const categoryForPlant = (categoriesByPlant.get(plantCode) || []).find(category =>
      String(category.plantId) === String(plant._id) && String(category._id) === String(currentCategory?._id)
    );
    const match = categoryForPlant
      ? { category: categoryForPlant, ambiguous: false }
      : findCategoryMasterMatch(card.category?.trim() || "", categoriesByPlant.get(plantCode) || []);
    if (!match.category) {
      const oldName = card.category?.trim() || "(empty category)";
      unresolved.push(`${cardLabel}: ${oldName}${match.ambiguous ? " (ambiguous Category Master match)" : " (no active Category Master match)"}.`);
      continue;
    }
    resolvedCount += 1;

    const nextName = match.category.categoryName.trim();
    const needsUpdate = String(card.categoryId || "") !== String(match.category._id) ||
      card.category !== nextName ||
      card.categoryNormalized !== normalizeDuplicateValue(nextName);
    if (needsUpdate) {
      plans.push({
        card: {
          ...card,
          plantCode,
          category: card.category || "",
          materialCodeNormalized: card.materialCodeNormalized || ""
        },
        category: { _id: match.category._id, categoryName: nextName }
      });
    }
  }

  const planByCardId = new Map(plans.map(plan => [String(plan.card._id), plan]));
  const finalIdentityCards = new Map<string, string[]>();
  for (const card of cards) {
    const plan = planByCardId.get(String(card._id));
    const finalCategory = plan?.category.categoryName || card.category || "";
    const key = categoryKey({
      ...card,
      plantCode: normalizePlantCode(card.plantCode),
      materialCodeNormalized: card.materialCodeNormalized || ""
    }, finalCategory);
    const owners = finalIdentityCards.get(key) || [];
    owners.push(String(card._id));
    finalIdentityCards.set(key, owners);
  }
  const conflictingIds = new Set(
    Array.from(finalIdentityCards.values()).filter(owners => owners.length > 1).flat()
  );
  const applicablePlans = plans.filter(plan => !conflictingIds.has(String(plan.card._id)));
  for (const plan of plans) {
    if (conflictingIds.has(String(plan.card._id))) {
      unresolved.push(`${plan.card.plantCode}/${plan.card.binNo} (${plan.card._id}): mapping would create a duplicate Stack Card.`);
    }
  }

  const applicableIds = applicablePlans.map(plan => plan.card._id);
  const affectedTransactions = applicableIds.length
    ? await Transaction.find({ stackCardId: { $in: applicableIds } })
      .select("_id stackCardId category")
      .lean()
    : [];
  const backup = {
    createdAt: new Date().toISOString(),
    mode: dryRun ? "dry-run" : "write",
    stackCards: applicablePlans.map(({ card }) => ({
      _id: card._id,
      plantCode: card.plantCode,
      binNo: card.binNo,
      categoryId: card.categoryId || null,
      category: card.category,
      categoryNormalized: card.categoryNormalized || null
    })),
    transactions: affectedTransactions.map(transaction => ({
      _id: transaction._id,
      stackCardId: transaction.stackCardId,
      category: transaction.category
    }))
  };
  await mkdir(path.dirname(backupPath), { recursive: true });
  await writeFile(backupPath, JSON.stringify(backup, null, 2), { flag: "wx" });
  console.log(`Pre-migration category export: ${backupPath}`);
  console.log(`Mode: ${dryRun ? "DRY RUN (no database writes)" : "WRITE"}`);
  console.log(`Stack Cards scanned: ${cards.length}; with active Category Master match: ${resolvedCount}; to update: ${applicablePlans.length}; related transactions exported: ${affectedTransactions.length}.`);
  for (const plan of applicablePlans) {
    console.log(`- ${plan.card.plantCode}/${plan.card.binNo}: "${plan.card.category}" -> "${plan.category.categoryName}" [${plan.category._id}]`);
  }
  if (unresolved.length) {
    console.warn(`Unmapped or conflicting Stack Cards: ${unresolved.length}`);
    unresolved.forEach(card => console.warn(`- ${card}`));
  } else if (cards.length) {
    console.log("Every Stack Card has an unambiguous active Category Master match.");
  } else {
    console.log("No Stack Cards were found; no migration is needed.");
  }

  if (dryRun) return;

  for (const plan of applicablePlans) {
    await initializeStockLock(String(plan.card._id));
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await acquireStockLock(String(plan.card._id), session);
        const category = await CategoryMaster.findOne({
          _id: plan.category._id,
          plantId: plantByCode.get(plan.card.plantCode)?._id,
          status: "Active"
        }).session(session);
        if (!category) throw new Error(`Category ${plan.category._id} is no longer active for ${plan.card.plantCode}.`);
        const card = await StackCard.findById(plan.card._id).session(session);
        if (!card) throw new Error(`Stack Card ${plan.card._id} no longer exists.`);
        const duplicateFields = stackCardDuplicateFields(card.binNo, card.materialCodeNormalized, category.categoryName);
        const duplicate = await StackCard.exists({
          ...duplicateFields,
          _id: { $ne: card._id }
        }).session(session);
        if (duplicate) throw new Error(`Category mapping would duplicate Stack Card ${card.plantCode}/${card.binNo}.`);

        card.categoryId = category._id;
        card.category = category.categoryName;
        card.categoryNormalized = normalizeDuplicateValue(category.categoryName);
        await card.save({ session });
        await Transaction.updateMany(
          { stackCardId: card._id },
          { $set: { category: category.categoryName } },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }
  }
  console.log(`Updated ${applicablePlans.length} Stack Card(s) and their linked transaction category names.`);
}

migrateStackCardCategoryIds()
  .catch(error => {
    console.error(`Stack Card category migration failed: ${safeDatabaseErrorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
