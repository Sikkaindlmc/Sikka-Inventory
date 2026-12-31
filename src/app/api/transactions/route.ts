import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { BinRange, Material, StackCard, Transaction, TransactionAudit } from "@/lib/models";
import { movementSchema, stackCardMatchesMovementSelection } from "@/lib/validation";
import { checkOutwardTimeline, checkOutwardWeightTimeline } from "@/lib/stockCalc";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { INVALID_OUTWARD_QUANTITY, isBinToBinTransfer, isConversionMaterialAllowed, isConversionTransitType, normalizeTransitType } from "@/lib/transitType";
import { findConfiguredTransitType, transitTypeConfigurationError } from "@/lib/transitTypeConfiguration";
import { materialPlantFilter } from "@/lib/materialPlants";
import { withApiResponse } from "@/lib/apiResponse";
import { associatedTransactionFilter } from "@/lib/transactionDeletion";
import { allocateTransferWeight, assertTransferWeightAvailable, calculateBinTransfer, transferDocumentLabel, validateBinTransferAllocations } from "@/lib/binTransfer";
import type { StackCardRecord } from "@/models/StackCard";
import type { MaterialRecord } from "@/models/Material";
import { getStackCardAvailability } from "@/lib/stackCardAvailability";
import { categoryNameVariants } from "@/lib/stackCardCategoryStock";
import { convertQuantity, quantityKg } from "@/lib/weightCalc";
import {
  duplicateTransactionMessage, matchesDuplicateTransaction, shouldCheckTransactionDuplicate,
  transactionDuplicateLockKey, type DuplicateTransactionValues
} from "@/lib/transactionDuplicate";
import { resolveUserFinancialYear } from "@/lib/financialYear";
import { recalculateFinancialYearCascade } from "@/lib/financialYearCascade";
import { uniqueRecentTruckNumbers } from "@/lib/vehicleRegistration";

function movementLogField(raw: unknown, field: string) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  const value = (raw as Record<string, unknown>)[field];
  return typeof value === "string" ? value.replace(/[\r\n\t]/g, " ").trim().slice(0, 120) : "";
}

function redactMovementError(error: unknown) {
  let stack = error instanceof Error ? error.stack || error.message : String(error);
  const secretVariable = /(?:PASSWORD|SECRET|TOKEN|API[_-]?KEY|PRIVATE[_-]?KEY|CREDENTIAL|MONGODB_URI)/i;
  for (const [name, value] of Object.entries(process.env)) {
    if (value && secretVariable.test(name)) stack = stack.split(value).join(`[REDACTED_${name}]`);
  }
  return stack
    .replace(/((?:mongodb(?:\+srv)?|redis|rediss|postgres(?:ql)?):\/\/)[^/@\s]+@/gi, "$1[REDACTED]@")
    .replace(/\b(password|secret|token|api[_-]?key|authorization)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1$2[REDACTED]");
}

function logMovementFailure(request: Request, raw: unknown, error: unknown) {
  const pathname = new URL(request.url).pathname;
  const route = pathname.endsWith("/api/inventory/inward") ? "/api/inventory/inward"
    : pathname.endsWith("/api/inventory/outward") ? "/api/inventory/outward"
    : "/api/transactions";
  console.error(`[${route}] Inventory movement save failed:`, {
    plantCode: movementLogField(raw, "plantCode"),
    binNo: movementLogField(raw, "binNo"),
    transitType: movementLogField(raw, "transitType"),
    stack: redactMovementError(error)
  });
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function partialRegex(value: string) {
  const trimmed = value.trim();
  return trimmed ? new RegExp(escapeRegex(trimmed), "i") : null;
}

async function getHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    await connectDB();
    const url = new URL(request.url);
    const plantCode = url.searchParams.get("plantCode") || "";
    const financialYear = resolveUserFinancialYear(user, url.searchParams.get("financialYear") || undefined);
    const materialId = url.searchParams.get("materialId");
    const category = url.searchParams.get("category") || "";
    const view = url.searchParams.get("view") || "";
    const sort = z.enum(["latest", "oldest"]).parse(url.searchParams.get("sort") || "latest");
    const filter: Record<string, unknown> = {
      ...allowedPlantFilter(user, plantCode || undefined),
      financialYear
    };
    if (view === "truck-suggestions") {
      const stackCardId = url.searchParams.get("stackCardId") || "";
      if (!mongoose.Types.ObjectId.isValid(stackCardId)) {
        return NextResponse.json({ items: [] });
      }
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - 30);
      const records = await Transaction.find({
        ...filter,
        stackCardId: new mongoose.Types.ObjectId(stackCardId),
        type: { $in: ["INWARD", "OUTWARD"] },
        truckNo: { $nin: ["", null] },
        isDeleted: { $ne: true },
        dateTime: { $gte: cutoff }
      }).select("truckNo dateTime").sort({ dateTime: -1, _id: -1 }).limit(1000).lean();
      const suggestionRecords = records.map(record => ({
        truckNo: record.truckNo,
        dateTime: record.dateTime
      }));
      return NextResponse.json({
        items: uniqueRecentTruckNumbers(suggestionRecords)
      });
    }
    const andFilters: Record<string, unknown>[] = [];
    const date = url.searchParams.get("date") || "";
    const truck = url.searchParams.get("truck") || "";
    const document = url.searchParams.get("document") || "";
    const transit = url.searchParams.get("transit") || "";
    const plantBin = url.searchParams.get("plantBin") || "";
    const materialSearch = url.searchParams.get("material") || "";
    const categorySearch = url.searchParams.get("categorySearch") || "";
    const quantitySearch = url.searchParams.get("quantity") || "";
    const enteredBy = url.searchParams.get("enteredBy") || "";

    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const start = new Date(`${date}T00:00:00.000Z`);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 1);
      if (!Number.isNaN(start.getTime())) {
        andFilters.push({ dateTime: { $gte: start, $lt: end } });
      }
    }
    if (truck.trim()) {
      const normalizedTruck = truck.replace(/[\s-]+/g, "").toUpperCase();
      if (normalizedTruck) {
        const pattern = escapeRegex(normalizedTruck).split("").join("[\\s-]*");
        andFilters.push({ truckNo: new RegExp(pattern, "i") });
      }
    }
    const documentRegex = partialRegex(document);
    if (documentRegex) andFilters.push({ documentNo: documentRegex });
    const transitRegex = transit.trim() ? new RegExp(`^${escapeRegex(transit.trim())}$`, "i") : null;
    if (transitRegex) andFilters.push({ transitType: transitRegex });
    const plantBinRegex = partialRegex(plantBin);
    if (plantBinRegex) {
      andFilters.push({ $or: [{ plantCode: plantBinRegex }, { binNo: plantBinRegex }] });
    }
    const materialRegex = partialRegex(materialSearch);
    if (materialRegex) {
      const matchingMaterials = await Material.find({
        $or: [{ materialCode: materialRegex }, { materialName: materialRegex }]
      }).select("_id").lean();
      andFilters.push({ materialId: { $in: matchingMaterials.map(item => item._id) } });
    }
    const categoryRegex = categorySearch.trim()
      ? new RegExp(`^${escapeRegex(categorySearch.trim())}$`, "i")
      : null;
    if (categoryRegex) andFilters.push({ category: categoryRegex });
    if (quantitySearch.trim()) {
      const quantity = Number(quantitySearch.trim());
      if (Number.isFinite(quantity)) andFilters.push({ qty: quantity });
    }
    const enteredByRegex = partialRegex(enteredBy);
    if (enteredByRegex) {
      andFilters.push({
        $or: [
          { "createdBy.fullName": enteredByRegex },
          { "editHistory.editedBy.fullName": enteredByRegex },
          { "editHistory.editedBy.name": enteredByRegex },
          { "editHistory.editedBy.username": enteredByRegex }
        ]
      });
    }
    if (andFilters.length) filter.$and = andFilters;

    if (materialId) filter.materialId = new mongoose.Types.ObjectId(materialId);
    if (category) filter.category = category;
    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "50");
    const sortOrder = sort === "oldest" ? 1 : -1;
    const optionFilter = {
      ...allowedPlantFilter(user, plantCode || undefined),
      financialYear
    };
    const [items, total, transitTypes, categories] = await Promise.all([
      Transaction.find(filter)
        .populate("materialId", "materialCode materialName qtyType packWeight loose")
        .populate("conversionMaterialId", "materialCode materialName qtyType packWeight loose")
        .sort({ dateTime: sortOrder, _id: sortOrder }).skip((page - 1) * limit).limit(limit).lean(),
      Transaction.countDocuments(filter),
      Transaction.distinct("transitType", optionFilter),
      Transaction.distinct("category", optionFilter)
    ]);
    const itemsWithDeleteCounts = await Promise.all(items.map(async item => {
      if (item.type !== "OPENING") return item;
      const materialId = item.materialId && typeof item.materialId === "object" && "_id" in item.materialId
        ? item.materialId._id
        : item.materialId;
      let stackCardId: typeof item.stackCardId | undefined = item.stackCardId;
      if (!stackCardId) {
        const card = await StackCard.findOne({
          plantCode: item.plantCode, binNo: item.binNo, materialId, category: item.category
        }).select("_id").lean();
        stackCardId = card?._id;
      }
      const relatedTransactionCount = await Transaction.countDocuments({
        $and: [
          associatedTransactionFilter({ ...item, materialId }, stackCardId),
          { _id: { $ne: item._id }, type: { $in: ["INWARD", "OUTWARD"] } }
        ]
      });
      return { ...item, relatedTransactionCount };
    }));
    return NextResponse.json({
      items: itemsWithDeleteCounts,
      page,
      pages: Math.ceil(total / limit),
      total,
      transitTypes: transitTypes.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).sort((left, right) => left.localeCompare(right)),
      categories: categories.filter((value): value is string => typeof value === "string" && Boolean(value.trim())).sort((left, right) => left.localeCompare(right))
    });
  } catch (error) { return apiError(error); }
}

async function postHandler(request: Request) {
  let raw: unknown;
  try {
    const user = await requireUser("inventory");
    raw = await request.json();
    if (raw && typeof raw === "object" && !Array.isArray(raw) && "category" in raw) {
      throw new Error("Category is assigned by the selected Stack Card and must not be sent.");
    }
    const input = movementSchema.parse(raw);
    const financialYear = resolveUserFinancialYear(user, input.financialYear);
    const plantCode = input.plantCode.toUpperCase();
    if (!mongoose.Types.ObjectId.isValid(input.stackCardId)) throw new Error("Select a valid Stack Card.");
    const binTransfer = isBinToBinTransfer(input.transitType);
    const checkDuplicate = shouldCheckTransactionDuplicate({
      type: input.type, transitType: input.transitType,
      truckNo: input.truckNo, documentNo: input.documentNo,
      stackCardId: input.stackCardId,
      plantCode,
      binNo: input.binNo,
      qty: input.qty
    });
    if (input.type === "INWARD" && binTransfer) {
      throw new Error("Select a completed Outward transfer in Pending BIN Transfers to record this Inward.");
    }
    if (input.type !== "OUTWARD" && input.shortageKg > 0) {
      throw new Error("Shortage KG is only valid for a BIN to BIN Outward.");
    }
    if (input.type === "OUTWARD" && !binTransfer && input.destinationAllocations.length) {
      throw new Error("Destination BIN allocations are only valid for a BIN to BIN Outward.");
    }
    if (user.role !== "admin" && !user.accessPlants.includes(plantCode)) throw new Error("FORBIDDEN");
    await connectDB();
    const conversionType = input.type === "OUTWARD" && isConversionTransitType(input.transitType);
    const conversionCategoryVariants = conversionType && input.conversionCategory
      ? categoryNameVariants(input.conversionCategory).map(variant => variant.toUpperCase())
      : [];
    if (conversionType && !input.conversionCategory) {
      throw new Error("Select a conversion category (Good Stock or Damage Stock).");
    }
    const conversionDestination = conversionType
      ? await StackCard.findOne({
        plantCode,
        financialYear,
        binNo: input.conversionBinNo,
        materialId: new mongoose.Types.ObjectId(input.conversionMaterialId!),
        category: { $in: conversionCategoryVariants }
      }).sort({ category: 1, _id: 1 }).select("_id").lean()
      : null;
    if (conversionType && !conversionDestination) {
      throw new Error("No BIN available for the selected conversion material and category.");
    }
    const lockIds = Array.from(new Set([
      input.stackCardId,
      ...(conversionDestination ? [String(conversionDestination._id)] : []),
      ...input.destinationAllocations.map(allocation => allocation.destinationStackCardId),
      ...(checkDuplicate ? [transactionDuplicateLockKey(input.type, plantCode, input.binNo, input.truckNo, input.documentNo, input.qty)] : [])
    ])).sort();
    await Promise.all(lockIds.map(initializeStockLock));
    const session = await mongoose.startSession();
    const newTransactionId = new mongoose.Types.ObjectId(input.requestId);
    let created: unknown;
    try {
      await session.withTransaction(async () => {
        for (const lockId of lockIds) await acquireStockLock(lockId, session);
        const stackCard = await StackCard.findById(input.stackCardId).session(session);
        if (!stackCard || !stackCardMatchesMovementSelection(stackCard, {
          plantCode, binNo: input.binNo, materialId: input.materialId
        })) {
          throw new Error("Select a Stack Card matching the selected plant, BIN and material.");
        }
        if (stackCard.financialYear !== financialYear) {
          throw new Error("Select a Stack Card for the selected Financial Year.");
        }
        const existing = await Transaction.findById(newTransactionId).session(session).lean();
        if (existing) {
          const sameBaseRequest = String(existing.stackCardId) === String(stackCard._id) &&
            existing.type === input.type && existing.plantCode === plantCode &&
            String(existing.createdBy?.userId || "") === user.id &&
            existing.qty === input.qty && normalizeTransitType(existing.transitType || "") === normalizeTransitType(input.transitType) &&
            existing.dateTime.getTime() === input.dateTime.getTime();
          const sameConversionRequest = isConversionTransitType(input.transitType)
            ? String(existing.conversionMaterialId || "") === input.conversionMaterialId &&
              (existing.conversionCategory || "") === (input.conversionCategory || "") &&
              existing.conversionBinNo === input.conversionBinNo
            : !existing.conversionMaterialId && !existing.conversionCategory && existing.conversionQty === undefined && !existing.conversionBinNo;
          const sameTransferRequest = binTransfer && input.type === "OUTWARD" &&
            (existing.shortageKg || 0) === input.shortageKg &&
            JSON.stringify((existing.transferInitialAllocations || []).map(item => [String(item.stackCardId), item.qty])) ===
            JSON.stringify(input.destinationAllocations.map(item => [item.destinationStackCardId, item.qty]));
          const sameRequest = sameBaseRequest && sameConversionRequest && (binTransfer ? sameTransferRequest :
            existing.truckNo === input.truckNo && existing.documentNo === input.documentNo);
          if (!sameRequest) throw new Error("This transaction submission ID has already been used.");
          created = existing;
          return;
        }
        if (checkDuplicate) {
          const duplicateValues: DuplicateTransactionValues = {
            type: input.type,
            plantCode,
            binNo: stackCard.binNo,
            stackCardId: String(stackCard._id),
            truckNo: input.truckNo,
            documentNo: input.documentNo,
            qty: input.qty
          };
          const candidates = await Transaction.find({
            type: input.type,
            isDeleted: { $ne: true }
          }).select("_id type plantCode binNo stackCardId truckNo documentNo qty dateTime createdBy.fullName")
            .sort({ dateTime: 1, _id: 1 }).session(session).lean();
          const duplicate = candidates.find(candidate =>
            matchesDuplicateTransaction(candidate, duplicateValues)
          );
          if (duplicate) throw new Error(duplicateTransactionMessage(duplicate));
        }
        if (input.dateTime < stackCard.openingDateTime) throw new Error("Transaction date cannot be before the Stack Card opening date-time.");
        const material = await Material.findOne({ _id: stackCard.materialId, ...materialPlantFilter(plantCode), active: true }).session(session);
        if (!material) throw new Error("The Stack Card material is not active for this plant.");
        let conversionMaterial: mongoose.HydratedDocument<MaterialRecord> | null = null;
        let conversionStackCard: mongoose.HydratedDocument<StackCardRecord> | null = null;
        let convertedQuantity: number | undefined;
        if (isConversionTransitType(input.transitType)) {
          if (input.type !== "OUTWARD") {
            throw new Error("Conversion transit type is allowed only for Outward inventory type.");
          }
          if (!isConversionMaterialAllowed(String(material._id), input.conversionMaterialId)) {
            throw new Error("Conversion material must be different from the original material.");
          }
          conversionMaterial = await Material.findOne({
            _id: input.conversionMaterialId, ...materialPlantFilter(plantCode), active: true
          }).session(session);
          if (!conversionMaterial) {
            throw new Error("Choose an active conversion material assigned to this plant.");
          }
          conversionStackCard = await StackCard.findById(conversionDestination?._id).session(session);
          if (!conversionStackCard || conversionStackCard.plantCode !== plantCode ||
              conversionStackCard.binNo !== input.conversionBinNo ||
              !conversionStackCard.materialId.equals(conversionMaterial._id) ||
              !conversionCategoryVariants.includes(conversionStackCard.category.toUpperCase())) {
            throw new Error("No BIN available for the selected conversion material and category.");
          }
          if (input.dateTime < conversionStackCard.openingDateTime) {
            throw new Error("Conversion date cannot be before the destination Stack Card opening date-time.");
          }
          convertedQuantity = convertQuantity(input.qty, material, conversionMaterial);
        }
        let transferAccounting = binTransfer && input.type === "OUTWARD"
          ? calculateBinTransfer(input.qty, input.shortageKg, material.qtyType, material.packWeight)
          : null;
        if (transferAccounting) {
          validateBinTransferAllocations(transferAccounting.moveQty, input.destinationAllocations);
          const sourceRange = await BinRange.exists({
            plantCode, prefix: stackCard.binPrefix, active: true,
            fromSequence: { $lte: stackCard.binSequence }, toSequence: { $gte: stackCard.binSequence }
          }).session(session);
          if (!sourceRange) throw new Error("The source BIN is not active for this plant.");
        }
        let destinationCards: mongoose.HydratedDocument<StackCardRecord>[] = [];
        if (transferAccounting) {
          const [inboundTransitType, destinationRanges] = await Promise.all([
            findConfiguredTransitType({
              plantCode, materialIds: [material._id], inventoryType: "INWARD", transitType: input.transitType, session
            }),
            BinRange.find({ plantCode, active: true })
              .select("plantCode prefix fromSequence toSequence").session(session).lean()
          ]);
          if (!inboundTransitType) {
            throw transitTypeConfigurationError(plantCode, material.materialCode, "INWARD", "BIN to BIN Move");
          }
          const candidates = await StackCard.find({
            plantCode,
            financialYear,
            materialId: material._id,
            _id: { $ne: stackCard._id }
          }).session(session);
          const activeCandidates = candidates.filter(destination => destinationRanges.some(range =>
            range.plantCode === destination.plantCode && range.prefix === destination.binPrefix &&
            destination.binSequence >= range.fromSequence && destination.binSequence <= range.toSequence
          ));
          if (input.destinationAllocations.length) {
            const requestedIds = new Set(input.destinationAllocations.map(allocation => allocation.destinationStackCardId));
            destinationCards = activeCandidates.filter(card => requestedIds.has(String(card._id)));
            if (destinationCards.length !== input.destinationAllocations.length) {
              throw new Error("Choose active destination Stack Cards.");
            }
          }
          for (const destination of destinationCards) {
            if (destination._id.equals(stackCard._id)) throw new Error("The source BIN cannot be selected as its own destination.");
            if (destination.plantCode !== plantCode ||
                !destination.materialId.equals(material._id)) {
              throw new Error("Choose a destination Stack Card for the same plant and material.");
            }
            if (input.dateTime < destination.openingDateTime) {
              throw new Error("The transfer date cannot be before a destination Stack Card's opening date-time.");
            }
          }
        }
        const transitType = await findConfiguredTransitType({
          plantCode, materialIds: [material._id], inventoryType: input.type, transitType: input.transitType, session
        });
        if (!transitType) throw transitTypeConfigurationError(plantCode, material.materialCode, input.type, input.transitType);
        const base = {
          stackCardId: stackCard._id, financialYear, plantCode, binPrefix: stackCard.binPrefix,
          binSequence: stackCard.binSequence, materialId: material._id, category: stackCard.category
        };
        if (input.type === "OUTWARD") {
          const availability = await getStackCardAvailability(
            stackCard._id, allowedPlantFilter(user, plantCode), material.qtyType, material.packWeight, input.dateTime, session
          );
          const balance = availability.available;
          if (balance < 0) throw new Error("This stock balance is negative; review back-dated transactions first.");
          const laterTransactions = await Transaction.find({ ...base, dateTime: { $gt: input.dateTime }, isDeleted: { $ne: true } }).sort({ dateTime: 1, _id: 1 }).session(session).lean();
          const balanceWeightKg = availability.availableWeightKg;
          if (transferAccounting) {
            assertTransferWeightAvailable(transferAccounting.grossWeightKg, balanceWeightKg);
          }
          const movement = {
            _id: newTransactionId, type: input.type, dateTime: input.dateTime, qty: input.qty,
            ...(transferAccounting ? {
              balanceQtyDelta: transferAccounting.balanceQtyDelta,
              weightKg: transferAccounting.netWeightKg,
              shortageKg: input.shortageKg
            } : {})
          };
          const timeline = [...laterTransactions, {
            ...movement
          }].sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id)));
          try { checkOutwardTimeline(balance, timeline, newTransactionId); }
          catch { throw new Error(INVALID_OUTWARD_QUANTITY); }
          if (transferAccounting) {
            checkOutwardWeightTimeline(
              balanceWeightKg, timeline, newTransactionId,
              material.qtyType, material.packWeight
            );
          }
        }
        const { destinationAllocations, shortageKg, ...transactionInput } = input;
        const destinationById = new Map(destinationCards.map(card => [String(card._id), card]));
        const allocatedWeights = transferAccounting
          ? allocateTransferWeight(transferAccounting.netWeightKg, transferAccounting.moveQty, destinationAllocations)
          : [];
        const destinationSummary = allocatedWeights.map(allocation => {
          const destination = destinationById.get(allocation.destinationStackCardId);
          if (!destination) throw new Error("Choose a valid destination Stack Card.");
          return { binNo: destination.binNo, qty: allocation.qty };
        });
        const transferDocumentNo = transferAccounting
          ? transferDocumentLabel(destinationSummary, destinationAllocations.length ? 0 : transferAccounting.moveQty)
          : transactionInput.documentNo;
        const [transaction] = await Transaction.create([{
          ...transactionInput, financialYear, plantCode, stackCardId: stackCard._id, binNo: stackCard.binNo,
          binPrefix: stackCard.binPrefix, binSequence: stackCard.binSequence,
          _id: newTransactionId, materialId: material._id, category: stackCard.category,
          ...(transferAccounting ? {
            balanceQtyDelta: transferAccounting.balanceQtyDelta,
            weightKg: transferAccounting.netWeightKg,
            shortageKg,
            transferMoveQty: transferAccounting.moveQty,
            transferOutwardId: newTransactionId,
            transferInitialAllocations: destinationAllocations.map(allocation => ({
              stackCardId: new mongoose.Types.ObjectId(allocation.destinationStackCardId),
              qty: allocation.qty
            })),
            documentNo: transferDocumentNo,
            truckNo: shortageKg > 0 ? `LOSS - ${shortageKg} KG` : ""
          } : {}),
          ...(conversionType ? { conversionQty: convertedQuantity, conversionCategory: input.conversionCategory } : {}),
          createdBy: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName }
          , supervisorName: user.fullName
        }], { session });
        if (conversionType && conversionMaterial && conversionStackCard && convertedQuantity !== undefined) {
          const [conversionInward] = await Transaction.create([{
            type: "INWARD",
            financialYear,
            stackCardId: conversionStackCard._id,
            plantCode,
            binNo: conversionStackCard.binNo,
            binPrefix: conversionStackCard.binPrefix,
            binSequence: conversionStackCard.binSequence,
            materialId: conversionMaterial._id,
            category: conversionStackCard.category,
            qty: convertedQuantity,
            weightKg: quantityKg(input.qty, material.qtyType, material.packWeight),
            transitType: input.transitType,
            truckNo: "",
            documentNo: "",
            remarks: `Linked Conversion ${newTransactionId}`,
            dateTime: input.dateTime,
            conversionOutwardId: newTransactionId,
            createdBy: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName }
            , supervisorName: user.fullName
          }], { session });
          await TransactionAudit.create([
            {
              transactionId: transaction._id, stackCardId: stackCard._id, action: "TRANSFER",
              actor: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName },
              occurredAt: new Date(),
              previousValues: {},
              newValues: {
                conversionMaterialId: String(conversionMaterial._id),
                conversionCategory: input.conversionCategory,
                conversionQty: convertedQuantity,
                conversionBinNo: conversionStackCard.binNo,
                conversionTransactionId: String(conversionInward._id)
              }
            },
            {
              transactionId: conversionInward._id, stackCardId: conversionStackCard._id, action: "TRANSFER",
              actor: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName },
              occurredAt: new Date(),
              previousValues: {},
              newValues: {
                conversionOutwardId: String(transaction._id),
                sourceMaterialId: String(material._id),
                sourceBinNo: stackCard.binNo,
                sourceQty: input.qty
              }
            }
          ], { session, ordered: true });
        }
        if (transferAccounting) {
          const createdInwards = [];
          if (destinationAllocations.length) {
          for (const allocation of allocatedWeights) {
            const destination = destinationById.get(allocation.destinationStackCardId);
            if (!destination) throw new Error("Choose a valid destination Stack Card.");
            const [inward] = await Transaction.create([{
              type: "INWARD",
              financialYear,
              stackCardId: destination._id,
              plantCode,
              binNo: destination.binNo,
              binPrefix: destination.binPrefix,
              binSequence: destination.binSequence,
              materialId: material._id,
              category: destination.category,
              qty: allocation.qty,
              balanceQtyDelta: allocation.qty,
              weightKg: allocation.weightKg,
              transitType: input.transitType,
              truckNo: "",
              documentNo: `FROM BIN - ${stackCard.binNo}`,
              remarks: `Linked Outward ${newTransactionId}`,
              dateTime: input.dateTime,
              transferOutwardId: newTransactionId,
              transferDestinationStackCardId: destination._id,
              createdBy: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName }
              , supervisorName: user.fullName
            }], { session });
            createdInwards.push(inward);
          }
          }
          const occurredAt = new Date();
          await TransactionAudit.create([
            {
              transactionId: transaction._id, stackCardId: stackCard._id, action: "TRANSFER",
              actor: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName },
              occurredAt,
              previousValues: {},
              newValues: {
                transferOutwardId: String(transaction._id), shortageKg,
                destinationAllocations: destinationSummary
              }
            },
            ...createdInwards.map(inward => ({
              transactionId: inward._id, stackCardId: inward.stackCardId, action: "TRANSFER" as const,
              actor: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName },
              occurredAt,
              previousValues: {},
              newValues: {
                transferOutwardId: String(transaction._id),
                sourceBinNo: stackCard.binNo,
                qty: inward.qty,
                weightKg: inward.weightKg
              }
            }))
          ], { session, ordered: true });
        }
        await recalculateFinancialYearCascade(stackCard._id, session);
        if (conversionStackCard) {
          await recalculateFinancialYearCascade(conversionStackCard._id, session);
        }
        for (const destination of destinationCards) {
          await recalculateFinancialYearCascade(destination._id, session);
        }
        created = transaction;
      });
      return NextResponse.json({ item: created }, { status: 201 });
    } finally { await session.endSession(); }
  } catch (error) {
    logMovementFailure(request, raw, error);
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
