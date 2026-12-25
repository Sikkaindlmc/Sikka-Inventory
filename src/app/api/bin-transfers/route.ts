import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { BinRange, Material, StackCard, Transaction, TransactionAudit } from "@/lib/models";
import { acquireStockLock, initializeStockLock } from "@/lib/stockLock";
import { isBinToBinTransfer } from "@/lib/transitType";
import { findConfiguredTransitType, transitTypeConfigurationError } from "@/lib/transitTypeConfiguration";
import { calculateBinTransfer, transferDocumentLabel } from "@/lib/binTransfer";
import { withApiResponse } from "@/lib/apiResponse";

const allocationSchema = z.object({
  outwardTransactionId: z.string().regex(/^[a-f\d]{24}$/i),
  destinationStackCardId: z.string().regex(/^[a-f\d]{24}$/i),
  qty: z.coerce.number().finite().positive(),
  requestId: z.string().regex(/^[a-f\d]{24}$/i),
  dateTime: z.coerce.date()
}).strict();

function isActiveBin(
  card: { plantCode: string; binPrefix: string; binSequence: number },
  ranges: Array<{ plantCode: string; prefix: string; fromSequence: number; toSequence: number }>
) {
  return ranges.some(range => range.plantCode === card.plantCode && range.prefix === card.binPrefix &&
    card.binSequence >= range.fromSequence && card.binSequence <= range.toSequence);
}

async function getHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    const url = new URL(request.url);
    const view = z.enum(["pending", "destinations", "edit"]).parse(url.searchParams.get("view") || "pending");
    const plantCode = (url.searchParams.get("plantCode") || "").trim().toUpperCase();
    if (!plantCode) throw new Error("Choose a plant.");
    const plantFilter = allowedPlantFilter(user, plantCode);
    await connectDB();

    if (view === "edit") {
      const outwardId = url.searchParams.get("outwardTransactionId") || "";
      if (!mongoose.Types.ObjectId.isValid(outwardId)) throw new Error("Choose a valid BIN transfer.");
      const outward = await Transaction.findOne({
        ...plantFilter, _id: new mongoose.Types.ObjectId(outwardId), type: "OUTWARD"
      }).select("stackCardId plantCode transitType transferOutwardId transferInitialAllocations").lean();
      if (!outward) throw new Error("Choose a valid Outward entry.");
      const requestedSourceId = url.searchParams.get("sourceStackCardId");
      if (requestedSourceId && !mongoose.Types.ObjectId.isValid(requestedSourceId)) {
        throw new Error("Choose a valid source Stack Card.");
      }
      const source = await StackCard.findById(requestedSourceId || outward.stackCardId).lean();
      if (!source || source.plantCode !== plantCode) throw new Error("Source Stack Card not found for this plant.");
      const [ranges, candidates, inwards] = await Promise.all([
        BinRange.find({ ...plantFilter, plantCode, active: true })
          .select("plantCode prefix fromSequence toSequence").lean(),
        StackCard.find({
          ...plantFilter, plantCode, materialId: source.materialId, _id: { $ne: source._id }
        }).populate("materialId", "materialCode materialName qtyType packWeight")
          .sort({ binPrefix: 1, binSequence: 1 }).lean(),
        Transaction.find({
          transferOutwardId: outward._id, type: "INWARD", isDeleted: { $ne: true }
        }).select("stackCardId transferDestinationStackCardId qty").lean()
      ]);
      const activeCandidates = candidates.filter(card => isActiveBin(card, ranges));
      const destinationIds = Array.from(new Set(inwards.map(inward =>
        String(inward.transferDestinationStackCardId || inward.stackCardId)
      )));
      const existingCards = destinationIds.length
        ? await StackCard.find({ ...plantFilter, _id: { $in: destinationIds } })
          .populate("materialId", "materialCode materialName qtyType packWeight").lean()
        : [];
      const cardById = new Map([...activeCandidates, ...existingCards].map(card => [String(card._id), card]));
      const allocations = new Map<string, number>();
      for (const inward of inwards) {
        const destinationId = String(inward.transferDestinationStackCardId || inward.stackCardId);
        allocations.set(destinationId, (allocations.get(destinationId) || 0) + inward.qty);
      }
      if (!allocations.size && outward.transferInitialAllocations?.length) {
        for (const allocation of outward.transferInitialAllocations) {
          allocations.set(String(allocation.stackCardId), allocation.qty);
        }
      }
      return NextResponse.json({
        items: Array.from(cardById.values()),
        allocations: Array.from(allocations, ([destinationStackCardId, qty]) => ({ destinationStackCardId, qty }))
      }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    if (view === "destinations") {
      const sourceStackCardId = url.searchParams.get("sourceStackCardId") || "";
      if (!mongoose.Types.ObjectId.isValid(sourceStackCardId)) throw new Error("Choose a source Stack Card.");
      const source = await StackCard.findById(sourceStackCardId).lean();
      if (!source || source.plantCode !== plantCode) throw new Error("Source Stack Card not found for this plant.");
      const ranges = await BinRange.find({ ...plantFilter, plantCode, active: true })
        .select("plantCode prefix fromSequence toSequence").lean();
      const candidates = await StackCard.find({
        ...plantFilter,
        plantCode,
        materialId: source.materialId,
        _id: { $ne: source._id }
      }).populate("materialId", "materialCode materialName qtyType packWeight")
        .sort({ binPrefix: 1, binSequence: 1 }).lean();
      return NextResponse.json({
        items: candidates.filter(card => isActiveBin(card, ranges))
      }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }

    const destinationStackCardId = url.searchParams.get("destinationStackCardId") || "";
    let destination: {
      _id: mongoose.Types.ObjectId;
      plantCode: string;
      materialId: mongoose.Types.ObjectId;
      categoryId?: mongoose.Types.ObjectId;
      category: string;
    } | null = null;
    if (destinationStackCardId) {
      if (!mongoose.Types.ObjectId.isValid(destinationStackCardId)) throw new Error("Choose a valid destination Stack Card.");
      destination = await StackCard.findById(destinationStackCardId).lean();
      if (!destination || destination.plantCode !== plantCode) throw new Error("Destination Stack Card not found for this plant.");
    }
    const filter: Record<string, unknown> = {
      ...plantFilter,
      plantCode,
      type: "OUTWARD",
      isDeleted: { $ne: true },
      transferOutwardId: { $exists: true }
    };
    if (destination) {
      filter.materialId = destination.materialId;
    } else {
      const materialId = url.searchParams.get("materialId") || "";
      const category = url.searchParams.get("category") || "";
      if (materialId) {
        if (!mongoose.Types.ObjectId.isValid(materialId)) throw new Error("Choose a valid material.");
        filter.materialId = new mongoose.Types.ObjectId(materialId);
      }
      if (category) filter.category = category;
    }
    const outwards = (await Transaction.find(filter).sort({ dateTime: 1, _id: 1 }).lean())
      .filter(transaction => isBinToBinTransfer(transaction.transitType || ""));
    const materials = outwards.length
      ? await Material.find({ _id: { $in: outwards.map(outward => outward.materialId) } })
        .select("_id qtyType packWeight").lean()
      : [];
    const materialById = new Map(materials.map(material => [String(material._id), material]));
    const outwardIds = outwards.map(transaction => transaction._id);
    const inwards = outwardIds.length
      ? await Transaction.find({
        transferOutwardId: { $in: outwardIds },
        type: "INWARD",
        isDeleted: { $ne: true }
      }).select("transferOutwardId qty").lean()
      : [];
    const assignedByOutward = new Map<string, number>();
    for (const inward of inwards) {
      const key = String(inward.transferOutwardId);
      assignedByOutward.set(key, (assignedByOutward.get(key) || 0) + inward.qty);
    }
    const items = outwards.flatMap(outward => {
      const allocatedQty = assignedByOutward.get(String(outward._id)) || 0;
      const material = materialById.get(String(outward.materialId));
      const moveQty = typeof outward.transferMoveQty === "number"
        ? outward.transferMoveQty
        : material
          ? calculateBinTransfer(outward.qty, outward.shortageKg || 0, material.qtyType, material.packWeight).moveQty
          : outward.qty;
      const pendingQty = Math.max(0, moveQty - allocatedQty);
      return pendingQty > 1e-8 ? [{
        _id: String(outward._id),
        sourceStackCardId: String(outward.stackCardId),
        sourceBinNo: outward.binNo,
        plantCode: outward.plantCode,
        materialId: String(outward.materialId),
        category: outward.category,
        qty: moveQty,
        shortageKg: outward.shortageKg || 0,
        allocatedQty,
        pendingQty,
        dateTime: outward.dateTime,
        documentNo: outward.documentNo,
        createdBy: outward.createdBy
      }] : [];
    });
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    return apiError(error);
  }
}

async function postHandler(request: Request) {
  try {
    const user = await requireUser("inventory");
    const input = allocationSchema.parse(await request.json());
    await connectDB();
    const outwardId = new mongoose.Types.ObjectId(input.outwardTransactionId);
    const destinationId = new mongoose.Types.ObjectId(input.destinationStackCardId);
    const lockIds = [String(outwardId), String(destinationId)].sort();
    await Promise.all(lockIds.map(initializeStockLock));
    const session = await mongoose.startSession();
    let created: unknown;
    try {
      await session.withTransaction(async () => {
        for (const lockId of lockIds) await acquireStockLock(lockId, session);
        const existing = await Transaction.findById(input.requestId).session(session).lean();
        if (existing) {
          if (String(existing.transferOutwardId) !== String(outwardId) ||
              String(existing.transferDestinationStackCardId) !== String(destinationId) ||
              existing.qty !== input.qty ||
              String(existing.createdBy?.userId || "") !== user.id) {
            throw new Error("This transfer submission ID has already been used.");
          }
          created = existing;
          return;
        }

        const outward = await Transaction.findById(outwardId).session(session);
        if (!outward || outward.type !== "OUTWARD" || outward.isDeleted ||
            !isBinToBinTransfer(outward.transitType || "") ||
            String(outward.transferOutwardId || "") !== String(outward._id)) {
          throw new Error("Select a valid, completed BIN to BIN Outward transaction.");
        }
        allowedPlantFilter(user, outward.plantCode);
        if (input.dateTime < outward.dateTime) throw new Error("The Inward date cannot be before its Outward transfer.");
        const destination = await StackCard.findById(destinationId).session(session);
        const sourceCard = await StackCard.findById(outward.stackCardId).session(session);
        if (!destination || !sourceCard || destination.plantCode !== outward.plantCode ||
            !destination.materialId.equals(outward.materialId)) {
          throw new Error("Choose a destination Stack Card for the transfer's plant and material.");
        }
        if (destination._id.equals(outward.stackCardId)) throw new Error("The source BIN cannot be its own destination.");
        const [ranges, inwardTransit, material] = await Promise.all([
          BinRange.find({ plantCode: outward.plantCode, active: true }).select("plantCode prefix fromSequence toSequence").session(session).lean(),
          findConfiguredTransitType({
            plantCode: outward.plantCode, materialIds: [outward.materialId],
            inventoryType: "INWARD", transitType: "BIN to BIN Move", session
          }),
          Material.findById(outward.materialId).select("materialCode qtyType packWeight").session(session).lean()
        ]);
        if (!isActiveBin(destination, ranges)) throw new Error(`Destination BIN ${destination.binNo} is not active for this plant.`);
        if (!inwardTransit) {
          throw transitTypeConfigurationError(
            outward.plantCode, material?.materialCode || String(outward.materialId), "INWARD", "BIN to BIN Move"
          );
        }

        const existingInwards = await Transaction.find({
          transferOutwardId: outward._id,
          type: "INWARD",
          isDeleted: { $ne: true }
        }).session(session);
        const allocatedQty = existingInwards.reduce((total, transaction) => total + transaction.qty, 0);
        const moveQty = typeof outward.transferMoveQty === "number"
          ? outward.transferMoveQty
          : material
            ? calculateBinTransfer(outward.qty, outward.shortageKg || 0, material.qtyType, material.packWeight).moveQty
            : outward.qty;
        const pendingQty = Math.max(0, moveQty - allocatedQty);
        if (input.qty - pendingQty > 1e-8) {
          throw new Error(`Inward quantity exceeds the pending transfer quantity (${pendingQty}).`);
        }
        if (input.dateTime < destination.openingDateTime) {
          throw new Error("The Inward date cannot be before the destination Stack Card's opening date-time.");
        }
        if (typeof outward.weightKg !== "number" || !Number.isFinite(outward.weightKg)) {
          throw new Error("This Outward has no recorded net transfer weight and cannot be assigned.");
        }
        const transferWeightKg = outward.weightKg;
        const previousWeightKg = existingInwards.reduce((total, transaction) =>
          total + (transaction.weightKg || 0), 0);
        const weightKg = Math.abs(input.qty - pendingQty) < 1e-8
          ? Math.max(0, transferWeightKg - previousWeightKg)
          : transferWeightKg * input.qty / moveQty;
        const inwardId = new mongoose.Types.ObjectId(input.requestId);
        const [inward] = await Transaction.create([{
          _id: inwardId,
          type: "INWARD",
          stackCardId: destination._id,
          plantCode: outward.plantCode,
          binNo: destination.binNo,
          binPrefix: destination.binPrefix,
          binSequence: destination.binSequence,
          materialId: outward.materialId,
          category: destination.category,
          qty: input.qty,
          balanceQtyDelta: input.qty,
          weightKg,
          transitType: "BIN to BIN Move",
          truckNo: "",
          documentNo: `FROM BIN - ${sourceCard.binNo}`,
          remarks: `Linked Outward ${outward._id}`,
          dateTime: input.dateTime,
          transferOutwardId: outward._id,
          transferDestinationStackCardId: destination._id,
          createdBy: { userId: new mongoose.Types.ObjectId(user.id), fullName: user.fullName },
          supervisorName: user.fullName
        }], { session });

        const allInwards = [...existingInwards, inward];
        const assignedByDestination = new Map<string, { binNo: string; qty: number }>();
        for (const row of allInwards) {
          const destinationId = String(row.transferDestinationStackCardId || row.stackCardId);
          const destinationCard = destinationId === String(destination._id)
            ? destination
            : await StackCard.findById(destinationId).session(session);
          if (!destinationCard) continue;
          const current = assignedByDestination.get(destinationId) || { binNo: destinationCard.binNo, qty: 0 };
          current.qty += row.qty;
          assignedByDestination.set(destinationId, current);
        }
        const updatedPendingQty = Math.max(0, outward.qty - allocatedQty - input.qty);
        const previousDocumentNo = outward.documentNo;
        const nextDocumentNo = transferDocumentLabel(Array.from(assignedByDestination.values()), updatedPendingQty);
        outward.documentNo = nextDocumentNo;
        const actor = { id: new mongoose.Types.ObjectId(user.id), fullName: user.fullName };
        const occurredAt = new Date();
        outward.editedBy = actor;
        outward.editedAt = occurredAt;
        if (user.role !== "admin") outward.supervisorName = user.fullName;
        outward.editHistory.push({
          editedBy: actor,
          editedAt: occurredAt,
          previousValues: { documentNo: previousDocumentNo },
          newValues: { documentNo: nextDocumentNo, allocatedQty: allocatedQty + input.qty }
        });
        await outward.save({ session });
        await TransactionAudit.create([
          {
            transactionId: outward._id, stackCardId: outward.stackCardId, action: "TRANSFER",
            actor: { userId: actor.id, fullName: actor.fullName }, occurredAt,
            previousValues: { documentNo: previousDocumentNo },
            newValues: {
              documentNo: nextDocumentNo,
              allocatedQty: allocatedQty + input.qty,
              pendingQty: updatedPendingQty,
              destinationStackCardId: String(destination._id),
              destinationBinNo: destination.binNo
            }
          },
          {
            transactionId: inward._id, stackCardId: destination._id, action: "TRANSFER",
            actor: { userId: actor.id, fullName: actor.fullName }, occurredAt,
            previousValues: {},
            newValues: {
              transferOutwardId: String(outward._id),
              sourceBinNo: sourceCard.binNo,
              qty: input.qty,
              weightKg
            }
          }
        ], { session, ordered: true });
        created = inward;
      });
    } finally {
      await session.endSession();
    }
    return NextResponse.json({ item: created }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
