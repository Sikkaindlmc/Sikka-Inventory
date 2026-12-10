import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { BinRange, Category, Material, Plant, QtyType, StackCard, Transaction, User } from "@/lib/models";
import { parseBinRange } from "@/lib/binCode";
import { validateLogo } from "@/lib/validation";
import { withApiResponse } from "@/lib/apiResponse";
import { materialPlantCodes, materialPlantsFilter } from "@/lib/materialPlants";
import { isDuplicateKeyError, normalizeDuplicateValue, normalizePlantCode, PLANT_CODE_DUPLICATE_MESSAGE, plantCodeMatchPattern, stackCardDuplicateFields, STACK_CARD_DUPLICATE_MESSAGE } from "@/lib/duplicateValidation";
import { normalizeCategoryValue, normalizeQtyType } from "@/lib/textNormalization";

const requestSchema = z.object({
  kind: z.enum(["plants", "materials", "bin-ranges", "qty-types", "categories"]),
  data: z.record(z.unknown()),
  id: z.string().optional()
});
const deleteSchema = z.object({
  kind: z.enum(["plants", "materials", "bin-ranges", "qty-types", "categories"]),
  id: z.string().min(1)
});

async function getHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    await connectDB();
    const url = new URL(request.url);
    const kind = z.enum(["plants", "materials", "bin-ranges", "qty-types", "categories"]).parse(url.searchParams.get("kind") || "plants");
    const checkPlantCode = url.searchParams.get("checkPlantCode");
    if (kind === "plants" && checkPlantCode) {
      const excludeId = url.searchParams.get("excludeId");
      const exists = await Plant.exists({
        plantCode: plantCodeMatchPattern(checkPlantCode),
        ...(excludeId ? { _id: { $ne: excludeId } } : {})
      });
      return NextResponse.json({ exists: Boolean(exists) });
    }
    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "100");
    const filter: Record<string, unknown> = {};
    if (kind === "plants" && user.role !== "admin") filter.plantCode = { $in: user.accessPlants };
    if (kind === "materials" && user.role !== "admin") Object.assign(filter, materialPlantsFilter(user.accessPlants));
    if (kind === "bin-ranges" && user.role !== "admin") filter.plantCode = { $in: user.accessPlants };
    const sort: Record<string, 1 | -1> = kind === "bin-ranges" ? { prefix: 1, fromSequence: 1 } : { createdAt: -1 };
    const [items, total] = kind === "plants" ? await Promise.all([
      Plant.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), Plant.countDocuments(filter)
    ]) : kind === "materials" ? await Promise.all([
      Material.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), Material.countDocuments(filter)
    ]) : kind === "bin-ranges" ? await Promise.all([
      BinRange.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), BinRange.countDocuments(filter)
    ]) : kind === "qty-types" ? await Promise.all([
      QtyType.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), QtyType.countDocuments(filter)
    ]) : await Promise.all([
      Category.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), Category.countDocuments(filter)
    ]);
    return NextResponse.json({ items, page, pages: Math.ceil(total / limit), total });
  } catch (error) { return apiError(error); }
}

async function postHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    const { kind, data } = requestSchema.parse(await request.json());
    await connectDB();
    if (kind === "plants") {
      await Plant.init();
      validateLogo(data.companyLogo ?? "");
      const parsed = z.object({
        plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()), companyName: z.string().trim().min(1).transform(value => value.toUpperCase()),
        companyLogo: z.string().optional().default(""), plantAddress: z.string().trim().min(1).transform(value => value.toUpperCase()),
        careOf: z.string().trim().min(1).transform(value => value.toUpperCase()).default("Sikka Industries & Logistics")
      }).parse(data);
      parsed.plantCode = normalizePlantCode(parsed.plantCode);
      if (await Plant.exists({ plantCode: plantCodeMatchPattern(parsed.plantCode) })) throw new Error(PLANT_CODE_DUPLICATE_MESSAGE);
      try { return NextResponse.json({ item: await Plant.create(parsed) }, { status: 201 }); }
      catch (error) { if (isDuplicateKeyError(error)) throw new Error(PLANT_CODE_DUPLICATE_MESSAGE); throw error; }
    }
    if (kind === "materials") {
      const parsed = z.object({
        plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(), plantCodes: z.array(z.string().trim().min(1).transform(value => value.toUpperCase())).min(1).optional(),
        materialCode: z.string().trim().min(1).transform(value => value.toUpperCase()), materialName: z.string().trim().min(1).transform(value => value.toUpperCase()),
        qtyType: z.string().min(1).transform(normalizeQtyType), packWeight: z.coerce.number().positive("Pack Weight (KG) must be greater than zero."), loose: z.boolean().default(false),
        category: z.array(z.string().min(1).transform(normalizeCategoryValue)).min(1)
      }).refine(value => value.plantCodes?.length || value.plantCode, "Select at least one plant.").parse(data);
      const plantCodes = Array.from(new Set((parsed.plantCodes || [parsed.plantCode!]).map(normalizePlantCode)));
      if (await Plant.countDocuments({ plantCode: { $in: plantCodes } }) !== plantCodes.length) throw new Error("Choose valid plants.");
      if (await Material.exists({
        ...materialPlantsFilter(plantCodes),
        $expr: { $eq: [{ $toUpper: { $ifNull: ["$materialCode", ""] } }, parsed.materialCode] }
      })) {
        throw new Error("This material code already exists for one or more selected plants.");
      }
      if (parsed.loose) parsed.qtyType = "MT";
      return NextResponse.json({ item: await Material.create({ ...parsed, plantCode: plantCodes[0], plantCodes }) }, { status: 201 });
    }
    if (kind === "bin-ranges") {
      const parsed = z.object({
        plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()),
        from: z.string().trim().min(1).transform(value => value.toUpperCase()),
        to: z.string().trim().min(1).transform(value => value.toUpperCase())
      }).parse(data);
      const range = parseBinRange(parsed.from, parsed.to);
      const binRange = {
        from: range.from, to: range.to, prefix: range.prefix,
        fromSequence: range.fromSequence, toSequence: range.toSequence
      };
      const overlap = await BinRange.findOne({
        plantCode: parsed.plantCode, prefix: range.prefix, active: true,
        fromSequence: { $lte: range.toSequence }, toSequence: { $gte: range.fromSequence }
      });
      if (overlap) throw new Error("This BIN range overlaps an existing range.");
      return NextResponse.json({ item: await BinRange.create({ ...parsed, ...binRange }) }, { status: 201 });
    }
    const normalizeName = kind === "qty-types" ? normalizeQtyType : normalizeCategoryValue;
    const parsed = z.object({ name: z.string().trim().min(1).max(40).transform(normalizeName) }).parse(data);
    const item = kind === "qty-types" ? await QtyType.create(parsed) : await Category.create(parsed);
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) { return apiError(error); }
}

async function patchHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    const { kind, id, data } = requestSchema.extend({ id: z.string().min(1) }).parse(await request.json());
    await connectDB();
    if (kind === "plants") {
      await Plant.init();
      const parsed = z.object({
        plantCode: z.string().trim().min(1).optional(),
        companyName: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(),
        companyLogo: z.string().optional(),
        plantAddress: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(),
        careOf: z.string().trim().min(1).transform(value => value.toUpperCase()).optional()
      }).parse(data);
      if (parsed.companyLogo !== undefined) validateLogo(parsed.companyLogo);
      if (parsed.plantCode !== undefined) {
        parsed.plantCode = normalizePlantCode(parsed.plantCode);
        if (await Plant.exists({ plantCode: plantCodeMatchPattern(parsed.plantCode), _id: { $ne: id } })) throw new Error(PLANT_CODE_DUPLICATE_MESSAGE);
      }
      Object.keys(data).forEach(key => delete data[key]);
      Object.assign(data, parsed);
    }
    if (kind === "materials") {
      const parsed = z.object({
        plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(), plantCodes: z.array(z.string().trim().min(1).transform(value => value.toUpperCase())).min(1).optional(),
        materialCode: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(),
        materialName: z.string().trim().min(1).transform(value => value.toUpperCase()).optional(), qtyType: z.string().min(1).transform(normalizeQtyType).optional(),
        packWeight: z.coerce.number().positive("Pack Weight (KG) must be greater than zero.").optional(),
        loose: z.boolean().optional(), category: z.array(z.string().min(1).transform(normalizeCategoryValue)).min(1).optional(),
        active: z.boolean().optional()
      }).strict().parse(data);
      Object.keys(data).forEach(key => delete data[key]);
      Object.assign(data, parsed);
      if (data.loose === true) data.qtyType = "MT";
      const hasPlantSelection = parsed.plantCodes !== undefined || parsed.plantCode !== undefined;
      const selectedPlantCodes = hasPlantSelection
        ? Array.from(new Set((parsed.plantCodes || [parsed.plantCode!]).map(normalizePlantCode)))
        : undefined;
      if (selectedPlantCodes) {
        data.plantCode = selectedPlantCodes[0];
        data.plantCodes = selectedPlantCodes;
      }
      await StackCard.init();
      if (data.materialCode !== undefined && (typeof data.materialCode !== "string" || !data.materialCode.trim())) throw new Error("Enter a valid Material Code.");
      const session = await mongoose.startSession();
      let updatedMaterial: unknown;
      try {
        await session.withTransaction(async () => {
          const current = await Material.findById(id).session(session);
          if (!current) throw new Error("Record not found.");
          const currentPlantCodes = materialPlantCodes(current);
          const nextPlantCodes = selectedPlantCodes || currentPlantCodes;
          if (selectedPlantCodes) {
            const validPlantCount = await Plant.countDocuments({ plantCode: { $in: nextPlantCodes } }).session(session);
            if (!nextPlantCodes.length || validPlantCount !== nextPlantCodes.length) throw new Error("Choose valid plants.");
            const retainedCards = await StackCard.exists({
              materialId: current._id, plantCode: { $nin: nextPlantCodes }
            }).session(session);
            const retainedTransactions = await Transaction.exists({
              materialId: current._id, plantCode: { $nin: nextPlantCodes }
            }).session(session);
            if (retainedCards || retainedTransactions) {
              throw new Error("A plant cannot be removed while this material has Stack Card or transaction history there.");
            }
          }
          const nextMaterialCode = typeof data.materialCode === "string" ? data.materialCode.trim() : current.materialCode;
          const normalizedMaterialCode = normalizeDuplicateValue(nextMaterialCode);
          if (await Material.exists({
            _id: { $ne: current._id },
            ...materialPlantsFilter(nextPlantCodes),
            $expr: { $eq: [{ $toUpper: { $ifNull: ["$materialCode", ""] } }, nextMaterialCode] }
          }).session(session)) {
            throw new Error("This material code already exists for one or more selected plants.");
          }
          if (normalizedMaterialCode !== normalizeDuplicateValue(current.materialCode)) {
            const cards = await StackCard.find({ materialId: current._id }).session(session);
            for (const card of cards) {
              const collision = await StackCard.exists({
                ...stackCardDuplicateFields(card.binNo, nextMaterialCode, card.category),
                _id: { $ne: card._id }
              }).session(session);
              if (collision) throw new Error(STACK_CARD_DUPLICATE_MESSAGE);
            }
          }
          updatedMaterial = await Material.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true, session });
          if (normalizedMaterialCode !== normalizeDuplicateValue(current.materialCode)) {
            await StackCard.updateMany(
              { materialId: current._id },
              { $set: { materialCodeNormalized: normalizedMaterialCode } },
              { session }
            );
          }
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) throw new Error(STACK_CARD_DUPLICATE_MESSAGE);
        throw error;
      } finally { await session.endSession(); }
      return NextResponse.json({ item: updatedMaterial });
    }
    if (kind === "bin-ranges") {
      const current = await BinRange.findById(id);
      if (!current) throw new Error("Record not found.");
      const parsed = z.object({
        plantCode: z.string().trim().min(1).optional(),
        from: z.string().trim().min(1).transform(value => value.toUpperCase()),
        to: z.string().trim().min(1).transform(value => value.toUpperCase())
      }).parse(data);
      const range = parseBinRange(parsed.from, parsed.to);
      const plantCode = parsed.plantCode || current.plantCode;
      if (await BinRange.exists({
        _id: { $ne: id }, plantCode, prefix: range.prefix, active: true,
        fromSequence: { $lte: range.toSequence }, toSequence: { $gte: range.fromSequence }
      })) throw new Error("This BIN range overlaps an existing range.");
      Object.assign(data, {
        plantCode, from: range.from, to: range.to, prefix: range.prefix,
        fromSequence: range.fromSequence, toSequence: range.toSequence
      });
    }
    let item;
    try { item = kind === "plants" ? await Plant.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true })
      : kind === "bin-ranges" ? await BinRange.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true })
      : kind === "qty-types" ? await QtyType.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true })
      : await Category.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true }); }
    catch (error) {
      if (kind === "plants" && isDuplicateKeyError(error)) throw new Error(PLANT_CODE_DUPLICATE_MESSAGE);
      throw error;
    }
    if (!item) throw new Error("Record not found.");
    return NextResponse.json({ item });
  } catch (error) { return apiError(error); }
}

async function deleteHandler(request: Request) {
  try {
    const user = await requireUser("masters");
    if (user.role !== "admin") throw new Error("FORBIDDEN");
    const { kind, id } = deleteSchema.parse(await request.json());
    await connectDB();
    if (kind === "plants") {
      const record = await Plant.findById(id);
      if (!record) throw new Error("Record not found.");
      const plantCode = record.plantCode;
      const used = (await Promise.all([
        Transaction.exists({ plantCode }), Material.exists({ $or: [{ plantCode }, { plantCodes: plantCode }] }),
        BinRange.exists({ plantCode }), User.exists({ accessPlants: plantCode })
      ])).some(Boolean);
      if (used) { await Plant.updateOne({ _id: id }, { $set: { active: false } }); return NextResponse.json({ message: "This record is in use, so it was archived instead of permanently deleted." }); }
      await record.deleteOne();
    } else if (kind === "materials") {
      const record = await Material.findById(id);
      if (!record) throw new Error("Record not found.");
      if (await Transaction.exists({ materialId: record._id })) { await Material.updateOne({ _id: id }, { $set: { active: false } }); return NextResponse.json({ message: "This record is in use, so it was archived instead of permanently deleted." }); }
      await record.deleteOne();
    } else if (kind === "bin-ranges") {
      const record = await BinRange.findById(id);
      if (!record) throw new Error("Record not found.");
      if (await Transaction.exists({
        plantCode: record.plantCode, binPrefix: record.prefix,
        binSequence: { $gte: record.fromSequence, $lte: record.toSequence }
      })) { await BinRange.updateOne({ _id: id }, { $set: { active: false } }); return NextResponse.json({ message: "This record is in use, so it was archived instead of permanently deleted." }); }
      await record.deleteOne();
    } else if (kind === "qty-types") {
      const record = await QtyType.findById(id);
      if (!record) throw new Error("Record not found.");
      await record.deleteOne();
    } else {
      const record = await Category.findById(id);
      if (!record) throw new Error("Record not found.");
      await record.deleteOne();
    }

    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(deleteHandler);
