import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { CategoryMaster, Plant, StackCard } from "../src/lib/models";
import { findCategoryMasterMatch } from "../src/lib/stackCardCategoryStock";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

async function migrateStackCardCategoryIds() {
  await connectDB();
  const cards = await StackCard.find({
    $or: [{ categoryId: { $exists: false } }, { categoryId: null }]
  }).select("_id plantCode binNo materialId category").lean();
  const plantCodes = Array.from(new Set(cards.map(card => card.plantCode)));
  const plants = plantCodes.length
    ? await Plant.find({ plantCode: { $in: plantCodes } }).select("_id plantCode").lean()
    : [];
  const plantIdByCode = new Map(plants.map(plant => [plant.plantCode, String(plant._id)]));
  const plantIds = plants.map(plant => plant._id);
  const categoryRecords = plantIds.length
    ? await CategoryMaster.find({ plantId: { $in: plantIds } })
      .select("_id plantId categoryName historicalNames")
      .lean()
    : [];
  const plantCodeById = new Map(plants.map(plant => [String(plant._id), plant.plantCode]));
  const categoriesByPlant = new Map<string, typeof categoryRecords>();
  for (const category of categoryRecords) {
    const plantCode = plantCodeById.get(String(category.plantId));
    if (!plantCode) continue;
    const current = categoriesByPlant.get(plantCode) || [];
    current.push(category);
    categoriesByPlant.set(plantCode, current);
  }

  let migrated = 0;
  const unresolved: string[] = [];
  const uncategorised: string[] = [];
  for (const card of cards) {
    const categoryName = card.category?.trim() || "";
    if (!categoryName) {
      uncategorised.push(`${card.plantCode}/${card.binNo} (${card.materialId})`);
      continue;
    }
    const plantCode = card.plantCode;
    if (!plantIdByCode.has(plantCode)) {
      unresolved.push(`${plantCode}/${card.binNo}: plant not found`);
      continue;
    }
    const match = findCategoryMasterMatch(categoryName, categoriesByPlant.get(plantCode) || []);
    if (!match.category) {
      unresolved.push(`${plantCode}/${card.binNo}: ${categoryName}${match.ambiguous ? " (ambiguous category match)" : ""}`);
      continue;
    }
    const result = await StackCard.updateOne(
      { _id: card._id, $or: [{ categoryId: { $exists: false } }, { categoryId: null }] },
      { $set: { categoryId: match.category._id } }
    );
    migrated += result.modifiedCount;
  }

  console.log(`Linked ${migrated} Stack Card(s) to Category Master.`);
  console.log(`Uncategorised cards left unlinked: ${uncategorised.length}.`);
  if (unresolved.length) {
    console.warn(`Category Master matches need review for ${unresolved.length} Stack Card(s):`);
    unresolved.forEach(card => console.warn(`- ${card}`));
  } else {
    console.log("No unmatched categorized Stack Cards.");
  }
}

migrateStackCardCategoryIds()
  .catch(error => {
    console.error(`Stack Card category migration failed: ${safeDatabaseErrorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
