import mongoose from "mongoose";
import { TransitTypeEntry } from "@/models/TransitType";
import { matchesTransitTypeConfiguration, normalizeTransitType } from "@/lib/transitType";

type FindConfiguredTransitTypeOptions = {
  plantCode: string;
  materialIds: Array<string | mongoose.Types.ObjectId>;
  inventoryType: string;
  transitType: string;
  session?: mongoose.ClientSession;
};

export async function findConfiguredTransitType({
  plantCode,
  materialIds,
  inventoryType,
  transitType,
  session
}: FindConfiguredTransitTypeOptions) {
  const criteria = {
    plantCode: normalizeTransitType(plantCode),
    materialIds: materialIds.map(String),
    inventoryType: normalizeTransitType(inventoryType),
    transitType: normalizeTransitType(transitType)
  };
  const matchingPlant = { $toUpper: { $trim: { input: { $ifNull: ["$plantCode", ""] } } } };
  const matchingType = { $toUpper: { $trim: { input: { $ifNull: ["$inventoryType", ""] } } } };
  const records = await TransitTypeEntry.find({
    materialId: { $in: materialIds },
    $expr: {
      $and: [
        { $eq: [matchingPlant, criteria.plantCode] },
        { $eq: [matchingType, criteria.inventoryType] }
      ]
    }
  }).select("_id plantCode materialId inventoryType transitType")
    .session(session || null)
    .lean();

  return records.find(record => matchesTransitTypeConfiguration(record, criteria)) || null;
}

export function transitTypeConfigurationError(
  plantCode: string,
  materialCode: string,
  inventoryType: string,
  transitType: string
) {
  return new Error(
    `Transit Type "${transitType.trim().toUpperCase()}" is not configured for Plant ${plantCode.trim().toUpperCase()}, ` +
    `Material ${materialCode.trim().toUpperCase()}, Inventory Type ${inventoryType.trim().toUpperCase()}.`
  );
}
