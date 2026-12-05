import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { parsePackWeightKg } from "../src/lib/packWeight";
import { Material } from "../src/models/Material";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

async function migrateMaterialPackWeights() {
  await connectDB();
  const materials = await Material.find({
    $or: [{ packWeight: { $exists: false } }, { packWeight: null }, { packWeight: { $lte: 0 } }]
  }).select("_id materialCode materialName").lean();
  let migrated = 0;
  const unresolved: string[] = [];

  for (const material of materials) {
    const packWeight = parsePackWeightKg(material.materialName);
    if (packWeight === null) {
      unresolved.push(`${material.materialCode} (${material.materialName})`);
      continue;
    }
    const result = await Material.updateOne(
      { _id: material._id, $or: [{ packWeight: { $exists: false } }, { packWeight: null }, { packWeight: { $lte: 0 } }] },
      { $set: { packWeight } }
    );
    migrated += result.modifiedCount;
  }

  console.log(`Updated Pack Weight for ${migrated} material(s).`);
  if (unresolved.length) {
    console.warn(`Pack Weight needs manual update for ${unresolved.length} material(s):`);
    unresolved.forEach(material => console.warn(`- ${material}`));
  } else {
    console.log("No materials require manual Pack Weight updates.");
  }
}

migrateMaterialPackWeights()
  .catch(error => {
    console.error(`Material Pack Weight migration failed: ${safeDatabaseErrorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
