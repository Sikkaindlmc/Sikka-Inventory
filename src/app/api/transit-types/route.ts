import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { Material, Plant, TransitTypeEntry } from "@/lib/models";
import { materialPlantFilter } from "@/lib/materialPlants";
import { normalizeTransitType, validateTransitTypeInventory } from "@/lib/transitType";
import { partitionTransitTypeBatch } from "@/lib/transitTypeBatch";
import { groupTransitTypeRecords, transitTypeGroupMatchesSearch } from "@/lib/transitTypeGroups";
import { withApiResponse } from "@/lib/apiResponse";

const inventoryTypes = ["INWARD", "OUTWARD"] as const;
const recordSchema = z.object({
  plantCode: z.string().trim().min(1),
  materialId: z.string().regex(/^[a-fA-F0-9]{24}$/),
  inventoryType: z.enum(inventoryTypes),
  transitType: z.string().trim().min(1).max(100)
}).strict();
const sharedFieldsSchema = recordSchema.omit({ transitType: true });
const createBatchSchema = sharedFieldsSchema.extend({
  transitTypes: z.array(z.string().max(100)).max(100)
});
const multiCreateBatchSchema = z.object({
  plantCode: z.string().trim().min(1),
  materialIds: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).min(1).max(500),
  inventoryType: z.enum(inventoryTypes),
  transitTypes: z.array(z.string().max(100)).max(100)
}).strict().superRefine((input, context) => {
  if (new Set(input.materialIds).size !== input.materialIds.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Choose each material only once." });
  }
});
const editBatchSchema = z.object({
  id: z.string().regex(/^[a-fA-F0-9]{24}$/),
  data: recordSchema,
  additionalTransitTypes: z.array(z.string().max(100)).max(100).default([])
}).strict();
const groupEditSchema = z.object({
  ids: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).min(1).max(500),
  data: sharedFieldsSchema,
  additionalMaterialIds: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).max(500).default([]),
  transitTypes: z.array(z.object({
    id: z.string().regex(/^[a-fA-F0-9]{24}$/).optional(),
    transitType: z.string().max(100)
  }).strict()).max(500)
}).strict().superRefine((input, context) => {
  if (new Set(input.additionalMaterialIds).size !== input.additionalMaterialIds.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Choose each material only once." });
  }
});
const groupDeleteSchema = z.object({
  ids: z.array(z.string().regex(/^[a-fA-F0-9]{24}$/)).min(1).max(500),
  confirmation: z.literal("Delete")
}).strict();

function masterRecord(record: { _id: unknown; plantCode: string; materialId: unknown; inventoryType: string; transitType: string }) {
  const material = record.materialId;
  const populated = typeof material === "object" && material !== null && "materialCode" in material && "_id" in material;
  return {
    ...record,
    _id: String(record._id),
    transitType: record.transitType.trim().toUpperCase(),
    materialId: populated
      ? { ...material, _id: String(material._id) }
      : String(material)
  };
}

async function getHandler(request: Request) {
  try {
    const url = new URL(request.url);
    const forInventory = url.searchParams.get("for") === "inventory";
    const user = await requireUser(forInventory ? "inventory" : "masters");
    await connectDB();
    const plantCode = url.searchParams.get("plantCode")?.trim().toUpperCase() || "";
    const materialId = url.searchParams.get("materialId") || "";
    const inventoryType = url.searchParams.get("inventoryType") || "";

    if (user.role !== "admin" && plantCode && !user.accessPlants.includes(plantCode)) {
      throw new Error("FORBIDDEN");
    }

    const filter: Record<string, unknown> = {};
    if (plantCode) filter.plantCode = plantCode;
    else if (user.role !== "admin") filter.plantCode = { $in: user.accessPlants };
    if (materialId) {
      if (!mongoose.Types.ObjectId.isValid(materialId)) throw new Error("Choose a valid material.");
      filter.materialId = new mongoose.Types.ObjectId(materialId);
    }
    if (inventoryType) filter.inventoryType = z.enum(inventoryTypes).parse(inventoryType);

    if (forInventory) {
      if (!plantCode || !materialId || !inventoryType) return NextResponse.json({ items: [] });
      const material = await Material.findOne({
        _id: materialId, ...materialPlantFilter(plantCode), active: true
      }).select("_id").lean();
      if (!material || !(await Plant.exists({ plantCode, active: true }))) {
        return NextResponse.json({ items: [] });
      }
      const records = await TransitTypeEntry.find({
        materialId: material._id,
        $expr: {
          $and: [
            { $eq: [{ $toUpper: { $trim: { input: { $ifNull: ["$plantCode", ""] } } } }, plantCode] },
            { $eq: [{ $toUpper: { $trim: { input: { $ifNull: ["$inventoryType", ""] } } } }, inventoryType] }
          ]
        }
      }).sort({ transitType: 1 }).lean();
      return NextResponse.json({ items: records.map(record => masterRecord(record)) });
    } else {
      const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
      const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "50");
      const search = url.searchParams.get("search")?.trim() || "";
      const records = await TransitTypeEntry.find(filter).populate("materialId", "materialCode materialName")
        .sort({ plantCode: 1, materialId: 1, inventoryType: 1, createdAt: 1, _id: 1 }).lean();
      const matchingGroups = groupTransitTypeRecords(records)
        .filter(group => transitTypeGroupMatchesSearch(group.records, search));
      const groups = matchingGroups.map(group => ({
        key: group.key,
        records: group.records.map(record => masterRecord(record))
      }));
      const total = groups.length;
      return NextResponse.json({
        items: groups.slice((page - 1) * limit, page * limit),
        page, pages: Math.ceil(total / limit), total
      });
    }

  } catch (error) { return apiError(error); }
}

function prepareRecords(fields: z.infer<typeof sharedFieldsSchema>, names: string[]) {
  validateTransitTypeInventory(fields.inventoryType, names);
  const transitTypes = names.map(name => name.trim().toUpperCase()).filter(Boolean);
  if (!transitTypes.length) throw new Error("Enter at least one Transit Type.");
  const normalizedNames = transitTypes.map(normalizeTransitType);
  if (new Set(normalizedNames).size !== normalizedNames.length) {
    throw new Error("Duplicate Transit Types in this list.");
  }
  const plantCode = fields.plantCode.toUpperCase();
  return transitTypes.map((transitType, index) => ({
    plantCode,
    materialId: fields.materialId,
    inventoryType: fields.inventoryType,
    transitType,
    normalizedTransitType: normalizedNames[index]
  }));
}

async function validateConfiguration(
  plantCode: string,
  materialId: string,
  session: mongoose.ClientSession
) {
  const plant = await Plant.findOne({ plantCode, active: true }).select("_id").session(session).lean();
  if (!plant) throw new Error("Choose an active plant.");
  const material = await Material.findOne({
    _id: materialId, ...materialPlantFilter(plantCode), active: true
  }).select("_id").session(session).lean();
  if (!material) throw new Error("Choose an active material assigned to this plant.");
}

async function materialsForPlant(
  plantCode: string,
  materialIds: string[],
  session: mongoose.ClientSession
) {
  const materials = await Material.find({
    _id: { $in: materialIds },
    ...materialPlantFilter(plantCode),
    active: true
  }).select("_id materialCode materialName").session(session).lean();
  if (materials.length !== materialIds.length) {
    throw new Error("Choose active materials assigned to this plant.");
  }
  const materialMap = new Map(materials.map(material => [String(material._id), material]));
  return materialIds.map(id => {
    const material = materialMap.get(id);
    if (!material) throw new Error("Choose active materials assigned to this plant.");
    return {
      id,
      materialCode: material.materialCode,
      materialName: material.materialName
    };
  });
}

async function ensureNoSavedDuplicates(
  records: ReturnType<typeof prepareRecords>,
  session: mongoose.ClientSession,
  excludeIds: string[] = []
) {
  for (const record of records) {
    const savedRecords = await TransitTypeEntry.find({
      materialId: record.materialId,
      inventoryType: record.inventoryType,
      $expr: {
        $eq: [
          { $toUpper: { $trim: { input: { $ifNull: ["$plantCode", ""] } } } },
          record.plantCode
        ]
      },
      ...(excludeIds.length ? { _id: { $nin: excludeIds } } : {})
    }).select("transitType").session(session).lean();
    if (savedRecords.some(saved => normalizeTransitType(saved.transitType) === record.normalizedTransitType)) {
      throw new Error("Already exists");
    }
  }
}

function isDuplicateKeyError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

async function createRecords(fields: z.infer<typeof sharedFieldsSchema>, names: string[]) {
  const records = prepareRecords(fields, names);
  const session = await mongoose.startSession();
  let created: unknown[] = [];
  try {
    await session.withTransaction(async () => {
      await validateConfiguration(records[0].plantCode, fields.materialId, session);
      await ensureNoSavedDuplicates(records, session);
      created = await TransitTypeEntry.insertMany(records, { session, ordered: true });
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new Error("Already exists");
    throw error;
  } finally { await session.endSession(); }
  return created;
}

async function createRecordsForMaterials(input: z.infer<typeof multiCreateBatchSchema>) {
  validateTransitTypeInventory(input.inventoryType, input.transitTypes);
  const names = input.transitTypes.map(name => name.trim().toUpperCase()).filter(Boolean);
  if (!names.length) throw new Error("Enter at least one Transit Type.");
  const normalizedNames = names.map(normalizeTransitType);
  if (new Set(normalizedNames).size !== normalizedNames.length) {
    throw new Error("Duplicate Transit Types in this list.");
  }

  const plantCode = input.plantCode.toUpperCase();
  const session = await mongoose.startSession();
  let addedCount = 0;
  let skipped: ReturnType<typeof partitionTransitTypeBatch>["skipped"] = [];
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await session.withTransaction(async () => {
          const plant = await Plant.findOne({ plantCode, active: true }).select("_id").session(session).lean();
          if (!plant) throw new Error("Choose an active plant.");
          const materials = await materialsForPlant(plantCode, input.materialIds, session);
          const existingRecords = await TransitTypeEntry.find({
            plantCode,
            materialId: { $in: input.materialIds },
            inventoryType: input.inventoryType
          }).select("materialId transitType").session(session).lean();
          const { added, skipped: skippedCombinations } = partitionTransitTypeBatch(
            materials,
            names.map((transitType, index) => ({
              transitType,
              normalizedTransitType: normalizedNames[index]
            })),
            existingRecords.map(record => ({
              materialId: String(record.materialId),
              transitType: record.transitType
            }))
          );
          if (added.length) {
            await TransitTypeEntry.insertMany(added.map(combination => ({
              plantCode,
              materialId: combination.materialId,
              inventoryType: input.inventoryType,
              transitType: combination.transitType,
              normalizedTransitType: combination.normalizedTransitType
            })), { session, ordered: true });
          }
          addedCount = added.length;
          skipped = skippedCombinations;
        });
        break;
      } catch (error) {
        if (!isDuplicateKeyError(error) || attempt > 0) throw error;
      }
    }
  } finally { await session.endSession(); }
  return { addedCount, skipped };
}

async function updateRecord(
  id: string,
  data: z.infer<typeof recordSchema>,
  additionalTransitTypes: string[]
) {
  if (!data.transitType.trim()) throw new Error("Transit Type for the existing record is required.");
  const records = prepareRecords(data, [data.transitType, ...additionalTransitTypes]);
  const session = await mongoose.startSession();
  let updated: unknown;
  let added: unknown[] = [];
  try {
    await session.withTransaction(async () => {
      const current = await TransitTypeEntry.findById(id).session(session);
      if (!current) throw new Error("Transit Type record not found.");
      await validateConfiguration(records[0].plantCode, data.materialId, session);
      await ensureNoSavedDuplicates(records, session, [id]);
      current.set(records[0]);
      updated = await current.save({ session });
      if (records.length > 1) {
        added = await TransitTypeEntry.insertMany(records.slice(1), { session, ordered: true });
      }
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new Error("Already exists");
    throw error;
  } finally { await session.endSession(); }
  return { item: updated, addedItems: added };
}

async function updateGroup(input: z.infer<typeof groupEditSchema>) {
  const ids = Array.from(new Set(input.ids));
  if (ids.length !== input.ids.length) throw new Error("Transit Type group contains duplicate records.");
  if (input.additionalMaterialIds.some(id => id.toLowerCase() === input.data.materialId.toLowerCase())) {
    throw new Error("The original material cannot be added twice.");
  }
  const entries = input.transitTypes.map(entry => ({ ...entry, transitType: entry.transitType.trim().toUpperCase() }));
  const finalEntries = entries.filter(entry => entry.transitType);
  if (!finalEntries.length) throw new Error("Keep at least one Transit Type. Use Delete to remove the entire group.");
  if (finalEntries.some(entry => entry.id && !ids.includes(entry.id))) {
    throw new Error("Transit Type record is not part of this group.");
  }
  const entryIds = finalEntries.flatMap(entry => entry.id ? [entry.id] : []);
  if (new Set(entryIds).size !== entryIds.length) throw new Error("Transit Type group contains duplicate records.");
  const prepared = prepareRecords(input.data, finalEntries.map(entry => entry.transitType));
  const additionalMaterialIds = input.additionalMaterialIds;
  const session = await mongoose.startSession();
  let updatedCount = 0;
  let addedCount = 0;
  let deletedCount = 0;
  let skipped: ReturnType<typeof partitionTransitTypeBatch>["skipped"] = [];
  try {
    await session.withTransaction(async () => {
      const currentRecords = await TransitTypeEntry.find({ _id: { $in: ids } }).session(session);
      if (currentRecords.length !== ids.length) throw new Error("Transit Type group changed. Refresh the list and try again.");
      const first = currentRecords[0];
      const sameGroup = currentRecords.every(record =>
        record.plantCode === first.plantCode &&
        String(record.materialId) === String(first.materialId) &&
        record.inventoryType === first.inventoryType
      );
      if (!sameGroup) throw new Error("Select records from one Transit Type group.");
      const groupFilter = {
        plantCode: first.plantCode,
        materialId: first.materialId,
        inventoryType: first.inventoryType
      };
      const groupSize = await TransitTypeEntry.countDocuments(groupFilter).session(session);
      if (groupSize !== ids.length) throw new Error("Transit Type group changed. Refresh the list and try again.");
      if (String(first.materialId).toLowerCase() !== input.data.materialId.toLowerCase()) {
        throw new Error("The original material cannot be removed from this edit.");
      }
      await validateConfiguration(input.data.plantCode.toUpperCase(), input.data.materialId, session);
      await ensureNoSavedDuplicates(prepared, session, ids);
      const targetPlantCode = input.data.plantCode.toUpperCase();
      const extraMaterials = additionalMaterialIds.length
        ? await materialsForPlant(targetPlantCode, additionalMaterialIds, session)
        : [];

      const retainedIds = new Set(entryIds);
      const removedIds = ids.filter(id => !retainedIds.has(id));
      if (removedIds.length) {
        const result = await TransitTypeEntry.deleteMany({ _id: { $in: removedIds } }).session(session);
        deletedCount = result.deletedCount || 0;
      }

      const retained = finalEntries.filter(entry => entry.id);
      if (retained.length) {
        await TransitTypeEntry.bulkWrite(retained.map(entry => ({
          updateOne: {
            filter: { _id: entry.id },
            update: { $set: { normalizedTransitType: `__transit_type_edit__${entry.id}` } }
          }
        })), { session });
        const recordsById = new Map(
          (await TransitTypeEntry.find({ _id: { $in: retained.map(entry => entry.id) } }).session(session))
            .map(record => [String(record._id), record])
        );
        for (let index = 0; index < finalEntries.length; index += 1) {
          const entry = finalEntries[index];
          if (!entry.id) continue;
          const record = recordsById.get(entry.id);
          if (!record) throw new Error("Transit Type group changed. Refresh the list and try again.");
          record.set(prepared[index]);
          await record.save({ session });
          updatedCount += 1;
        }
      }

      const newRecords = finalEntries.flatMap((entry, index) => entry.id ? [] : [prepared[index]]);
      if (newRecords.length) {
        await TransitTypeEntry.insertMany(newRecords, { session, ordered: true });
        addedCount = newRecords.length;
      }

      if (extraMaterials.length) {
        const existingExtraRecords = await TransitTypeEntry.find({
          plantCode: targetPlantCode,
          materialId: { $in: additionalMaterialIds },
          inventoryType: input.data.inventoryType
        }).select("materialId transitType").session(session).lean();
        const partition = partitionTransitTypeBatch(
          extraMaterials,
          prepared.map(record => ({
            transitType: record.transitType,
            normalizedTransitType: record.normalizedTransitType
          })),
          existingExtraRecords.map(record => ({
            materialId: String(record.materialId),
            transitType: record.transitType
          }))
        );
        if (partition.added.length) {
          await TransitTypeEntry.insertMany(partition.added.map(combination => ({
            plantCode: targetPlantCode,
            materialId: combination.materialId,
            inventoryType: input.data.inventoryType,
            transitType: combination.transitType,
            normalizedTransitType: combination.normalizedTransitType
          })), { session, ordered: true });
        }
        addedCount += partition.added.length;
        skipped = partition.skipped;
      }
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new Error("Already exists");
    throw error;
  } finally { await session.endSession(); }
  return { updatedCount, addedCount, deletedCount, skipped };
}

async function deleteGroup(ids: string[]) {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length !== ids.length) throw new Error("Transit Type group contains duplicate records.");
  const session = await mongoose.startSession();
  let deletedCount = 0;
  try {
    await session.withTransaction(async () => {
      const records = await TransitTypeEntry.find({ _id: { $in: uniqueIds } }).session(session);
      if (records.length !== uniqueIds.length) throw new Error("Transit Type group changed. Refresh the list and try again.");
      const first = records[0];
      const sameGroup = records.every(record =>
        record.plantCode === first.plantCode &&
        String(record.materialId) === String(first.materialId) &&
        record.inventoryType === first.inventoryType
      );
      if (!sameGroup) throw new Error("Select records from one Transit Type group.");
      const groupFilter = {
        plantCode: first.plantCode,
        materialId: first.materialId,
        inventoryType: first.inventoryType
      };
      const groupSize = await TransitTypeEntry.countDocuments(groupFilter).session(session);
      if (groupSize !== uniqueIds.length) throw new Error("Transit Type group changed. Refresh the list and try again.");
      const result = await TransitTypeEntry.deleteMany(groupFilter).session(session);
      deletedCount = result.deletedCount || 0;
    });
  } finally { await session.endSession(); }
  return deletedCount;
}

async function postHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    const body = await request.json();
    await connectDB();
    if (body && typeof body === "object" && "transitTypes" in body) {
      if ("materialIds" in body) {
        const input = multiCreateBatchSchema.parse(body);
        const result = await createRecordsForMaterials(input);
        return NextResponse.json(result, { status: 201 });
      }
      const input = createBatchSchema.parse(body);
      const items = await createRecords(input, input.transitTypes);
      return NextResponse.json({ items }, { status: 201 });
    }
    const { data } = z.object({ data: recordSchema }).strict().parse(body);
    const items = await createRecords(data, [data.transitType]);
    return NextResponse.json({ item: items[0] }, { status: 201 });
  } catch (error) { return apiError(error); }
}

async function patchHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    const body = await request.json();
    await connectDB();
    if (body && typeof body === "object" && "ids" in body) {
      const groupInput = groupEditSchema.parse(body);
      const result = await updateGroup(groupInput);
      return NextResponse.json(result);
    }
    const input = editBatchSchema.parse(body);
    const result = await updateRecord(input.id, input.data, input.additionalTransitTypes);
    return NextResponse.json(result);
  } catch (error) { return apiError(error); }
}

async function deleteHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    const body = await request.json();
    await connectDB();
    if (body && typeof body === "object" && "ids" in body) {
      const input = groupDeleteSchema.parse(body);
      const deletedCount = await deleteGroup(input.ids);
      return NextResponse.json({ deleted: true, deletedCount });
    }
    const { id, confirmation } = z.object({
      id: z.string().regex(/^[a-fA-F0-9]{24}$/),
      confirmation: z.literal("Delete")
    }).strict().parse(body);
    const result = await TransitTypeEntry.deleteOne({ _id: id });
    if (!result.deletedCount) throw new Error("Transit Type record not found.");
    return NextResponse.json({ deleted: true });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(deleteHandler);
