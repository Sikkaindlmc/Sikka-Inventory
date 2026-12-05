import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedPlantFilter, apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { parseBinCode } from "@/lib/binCode";
import { materialPlantFilter } from "@/lib/materialPlants";
import { Material, Plant, StackCard, Transaction } from "@/lib/models";
import { calculateRunningBalance, calculateRunningWeight } from "@/lib/stockCalc";
import { withApiResponse } from "@/lib/apiResponse";

const querySchema = z.object({
  plantCode: z.string().trim().min(1),
  binNo: z.string().trim().min(1),
  materialId: z.string().trim().min(1)
});

const categoryOrder: Record<string, number> = { Good: 0, Damage: 1, Rejection: 2 };

function cardIdentityKey(record: { plantCode: string; binNo: string; materialId: unknown; category: string }) {
  return JSON.stringify([record.plantCode, record.binNo, String(record.materialId), record.category]);
}

async function getHandler(request: Request) {
  try {
    const user = await requireUser("reports");
    const input = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    if (!mongoose.Types.ObjectId.isValid(input.materialId)) throw new Error("Material not found.");
    const plantCode = input.plantCode.toUpperCase();
    const bin = parseBinCode(input.binNo);
    await connectDB();

    const plantFilter = allowedPlantFilter(user, plantCode);
    const [plant, material, cards] = await Promise.all([
      Plant.findOne({ ...plantFilter, plantCode }).lean(),
      Material.findOne({ _id: input.materialId, ...materialPlantFilter(plantCode) }).lean(),
      StackCard.find({
        ...plantFilter,
        plantCode,
        binPrefix: bin.prefix,
        binSequence: bin.sequence,
        materialId: input.materialId
      }).lean()
    ]);

    if (!plant) throw new Error("Plant not found.");
    if (!material) throw new Error("Material not found for this plant.");
    if (!cards.length) return NextResponse.json({ items: [] });

    const sortedCards = cards.sort((left, right) => {
      const leftOrder = categoryOrder[left.category] ?? 3;
      const rightOrder = categoryOrder[right.category] ?? 3;
      return leftOrder - rightOrder || left.category.localeCompare(right.category);
    });
    const cardIds = sortedCards.map(card => card._id);
    const legacyCardsByIdentity = new Map(sortedCards.map(card => [cardIdentityKey(card), String(card._id)]));
    const transactions = await Transaction.find({
      $or: [
        { stackCardId: { $in: cardIds } },
        ...sortedCards.map(card => ({
          plantCode: card.plantCode,
          binNo: card.binNo,
          materialId: card.materialId,
          category: card.category,
          stackCardId: { $in: [null] }
        }))
      ]
    })
      .sort({ dateTime: 1, _id: 1 })
      .lean();
    const transactionsByCard = new Map<string, typeof transactions>();
    for (const transaction of transactions) {
      const key = transaction.stackCardId
        ? String(transaction.stackCardId)
        : legacyCardsByIdentity.get(cardIdentityKey(transaction));
      if (!key) continue;
      const group = transactionsByCard.get(key) ?? [];
      group.push(transaction);
      transactionsByCard.set(key, group);
    }

    const items = sortedCards.map(stackCard => {
      const cardTransactions = transactionsByCard.get(String(stackCard._id)) ?? [];
      const quantityRows = calculateRunningBalance(cardTransactions);
      const weightRows = calculateRunningWeight(cardTransactions, material.qtyType, material.packWeight);
      const rows = quantityRows.map((transaction, index) => ({
        ...transaction,
        balanceWeight: weightRows[index].balanceWeight
      }));
      return { stackCard, plant, material, rows, balance: rows.at(-1)?.balance ?? 0 };
    });

    return NextResponse.json({ items });
  } catch (error) {
    return apiError(error);
  }
}

export const GET = withApiResponse(getHandler);
