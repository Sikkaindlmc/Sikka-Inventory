import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { normalizeCategoryValue, normalizeQtyType } from "../src/lib/textNormalization";
import { normalizeTransitType } from "../src/lib/transitType";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const collectionFields: Record<string, Set<string>> = {
  plants: new Set(["plantCode", "companyName", "plantAddress", "careOf"]),
  materials: new Set(["plantCode", "plantCodes", "materialCode", "materialName", "qtyType", "category"]),
  binranges: new Set(["plantCode", "from", "to", "prefix"]),
  categories: new Set(["name"]),
  qtytypes: new Set(["name"]),
  plant_categories: new Set(["categoryName", "historicalNames"]),
  plant_category_audits: new Set(["plantCode", "categoryName"]),
  transit_types: new Set(["plantCode", "transitType", "normalizedTransitType"]),
  users: new Set(["accessPlants"]),
  stackcards: new Set(["plantCode", "binNo", "binPrefix", "category", "qtyType", "materialCode", "materialName", "companyName", "plantAddress", "careOf"]),
  transactions: new Set(["plantCode", "binNo", "binPrefix", "category", "transitType", "truckNo", "documentNo", "remarks", "deleteReason", "materialCode", "materialName", "qtyType", "companyName", "plantAddress", "careOf"]),
  transaction_audits: new Set(["plantCode", "binNo", "binPrefix", "category", "transitType", "truckNo", "documentNo", "remarks", "deleteReason", "materialCode", "materialName", "qtyType", "companyName", "plantAddress", "careOf"])
};

const uniqueKeys: Record<string, (record: Record<string, unknown>) => string | null> = {
  plants: record => makeUniqueKey(record.plantCode),
  materials: record => makeUniqueKey(record.plantCode, record.materialCode),
  categories: record => makeUniqueKey(record.name),
  qtytypes: record => makeUniqueKey(record.name),
  transit_types: record => makeUniqueKey(
    record.plantCode,
    String(record.materialId),
    record.inventoryType,
    normalizeTransitType(String(record.transitType || ""))
  ),
  stackcards: record => makeUniqueKey(record.plantCode, record.binNo, String(record.materialId), record.category)
};

function upper(value: unknown) {
  return typeof value === "string" ? value.toUpperCase() : "";
}

function normalizeTextField(collection: string, key: string, value: string) {
  if (key === "transitType") return normalizeTransitType(value);
  if (collection === "transit_types" && key === "normalizedTransitType") return normalizeTransitType(value);
  if (key === "qtyType" || (collection === "qtytypes" && key === "name")) return normalizeQtyType(value);
  if (collection === "categories" || (collection === "materials" && key === "category")) return normalizeCategoryValue(value);
  return value.toUpperCase();
}

function makeUniqueKey(...values: unknown[]) {
  if (values.some(value => value === undefined || value === null || value === "")) return null;
  return JSON.stringify(values.map(upper));
}

function collectUppercaseUpdates(
  value: Record<string, unknown>,
  fields: Set<string>,
  collection: string,
  parentPath = ""
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  for (const [key, current] of Object.entries(value)) {
    const fieldPath = parentPath ? `${parentPath}.${key}` : key;
    if (fields.has(key) && typeof current === "string") {
      const converted = normalizeTextField(collection, key, current);
      if (converted !== current) updates[fieldPath] = converted;
    } else if (fields.has(key) && Array.isArray(current)) {
      const converted = current.map(item => typeof item === "string" ? normalizeTextField(collection, key, item) : item);
      if (converted.some((item, index) => item !== current[index])) updates[fieldPath] = converted;
    } else if (current && typeof current === "object" && (Buffer.isBuffer(current) || "_bsontype" in current)) {
      continue;
    } else if (current && typeof current === "object" && !Array.isArray(current) && !(current instanceof Date)) {
      Object.assign(updates, collectUppercaseUpdates(current as Record<string, unknown>, fields, collection, fieldPath));
    } else if (Array.isArray(current)) {
      current.forEach((item, index) => {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          Object.assign(updates, collectUppercaseUpdates(item as Record<string, unknown>, fields, collection, `${fieldPath}.${index}`));
        }
      });
    }
  }
  return updates;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const unknownArguments = process.argv.slice(2).filter(argument => argument !== "--apply" && argument !== "--dry-run");
  if (unknownArguments.length) throw new Error(`Unknown option(s): ${unknownArguments.join(", ")}`);

  await connectDB();
  const database = mongoose.connection.db;
  if (!database) throw new Error("MongoDB database connection is unavailable.");

  const collisions: string[] = [];
  const transactionDuplicates = new Map<string, string[]>();
  const collectionNames = new Set((await database.listCollections({}, { nameOnly: true }).toArray()).map(item => item.name));
  const collections = Object.keys(collectionFields).filter(name => collectionNames.has(name));
  let totalToUpdate = 0;

  for (const name of collections) {
    const collection = database.collection(name);
    let collectionChanges = 0;
    const keys = new Map<string, string>();
    for await (const document of collection.find()) {
      const record = document as Record<string, unknown>;
      const updates = collectUppercaseUpdates(record, collectionFields[name], name);
      if (Object.keys(updates).length) collectionChanges++;

      const uniqueKey = uniqueKeys[name]?.(record);
      if (uniqueKey) {
        const previousId = keys.get(uniqueKey);
        if (previousId) collisions.push(`${name}: ${previousId} and ${String(record._id)} would share a unique key`);
        else keys.set(uniqueKey, String(record._id));
      }

      if (name === "transactions" && ["INWARD", "OUTWARD"].includes(String(record.type)) && record.isDeleted !== true) {
        const key = JSON.stringify([
          upper(record.plantCode), record.dateTime instanceof Date ? record.dateTime.toISOString() : record.dateTime,
          upper(record.binNo), String(record.materialId), upper(record.truckNo), upper(record.documentNo)
        ]);
        const ids = transactionDuplicates.get(key) || [];
        ids.push(String(record._id));
        transactionDuplicates.set(key, ids);
      }
    }
    totalToUpdate += collectionChanges;
    console.log(`${name}: ${collectionChanges} record(s) require uppercase conversion.`);
  }

  if (collisions.length) {
    console.error("Unique-index collisions must be resolved before migration:");
    collisions.forEach(collision => console.error(`- ${collision}`));
    throw new Error("Migration stopped without changing any records.");
  }

  const duplicateEntries = Array.from(transactionDuplicates.values()).filter(ids => ids.length > 1);
  if (duplicateEntries.length) {
    console.warn(`${duplicateEntries.length} existing transaction duplicate group(s) were found using the uppercase Plant/date/BIN/Material/Truck/Document rule.`);
  }
  console.log(`Total: ${totalToUpdate} record(s) require conversion.`);

  if (!apply) {
    console.log("Dry run only; no database records were changed. Use --apply to back up affected collections and apply the migration.");
    return;
  }

  const backupSuffix = new Date().toISOString().replace(/[-:.TZ]/g, "");
  const backupNames = collections.map(name => `${name}_uppercase_backup_${backupSuffix}`);
  const existingCollections = new Set((await database.listCollections({}, { nameOnly: true }).toArray()).map(item => item.name));
  const conflictingBackups = backupNames.filter(name => existingCollections.has(name));
  if (conflictingBackups.length) throw new Error(`Backup collection already exists: ${conflictingBackups.join(", ")}`);

  for (let index = 0; index < collections.length; index++) {
    const source = collections[index];
    await database.collection(source).aggregate([{ $match: {} }, { $out: backupNames[index] }]).toArray();
    console.log(`Backup created: ${backupNames[index]}`);
  }

  let updated = 0;
  for (const name of collections) {
    const collection = database.collection(name);
    for await (const document of collection.find()) {
      const updates = collectUppercaseUpdates(document as Record<string, unknown>, collectionFields[name], name);
      if (!Object.keys(updates).length) continue;
      const result = await collection.updateOne({ _id: document._id }, { $set: updates });
      updated += result.modifiedCount;
    }
  }
  console.log(`Uppercase migration complete: ${updated} record(s) updated. Backups are retained in the listed collections.`);
}

main()
  .catch(error => {
    const message = error instanceof Error && !/Mongo|Mongoose/i.test(error.name)
      ? error.message
      : safeDatabaseErrorMessage(error);
    console.error(`Uppercase text migration failed: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
