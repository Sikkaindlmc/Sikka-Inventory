import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, allowedPlantFilter, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { CategoryMaster, Material, StackCard, Transaction } from "@/lib/models";
import { resolveUserFinancialYear, financialYearBounds } from "@/lib/financialYear";
import { endOfLocalDay } from "@/lib/date";
import { getLatestCardBalance, movementWeightKg, quantityWeightKg } from "@/lib/stockCalc";
import { withApiResponse } from "@/lib/apiResponse";

const querySchema = z.object({
  financialYear: z.string().optional(),
  plantCode: z.string().trim().min(1),
  materialId: z.string().trim().min(1),
  fromDate: z.string().trim().min(1),
  toDate: z.string().trim().min(1),
  timezoneOffset: z.coerce.number().int().min(-840).max(840).optional().default(0)
});

async function getHandler(request: Request) {
  try {
    const user = await requireUser("reports");
    const input = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    const financialYear = resolveUserFinancialYear(user, input.financialYear);
    const bounds = financialYearBounds(financialYear);
    await connectDB();

    const from = z.coerce.date().parse(input.fromDate);
    const to = z.coerce.date().parse(input.toDate);
    if (from > to) throw new Error("From Date must be on or before To Date.");

    const fromStart = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 0, 0, 0));
    fromStart.setUTCMinutes(fromStart.getUTCMinutes() + input.timezoneOffset);
    const toEnd = endOfLocalDay(to, input.timezoneOffset);
    if (fromStart < bounds.start) throw new Error("Selected dates must be within the selected Financial Year.");
    if (toEnd >= bounds.end) throw new Error("Selected dates must be within the selected Financial Year.");
    if (!mongoose.Types.ObjectId.isValid(input.materialId)) throw new Error("Choose a valid material.");

    const plantFilter = allowedPlantFilter(user, input.plantCode);
    const cards = await StackCard.find({
      ...plantFilter,
      financialYear,
      plantCode: input.plantCode.toUpperCase(),
      materialId: new mongoose.Types.ObjectId(input.materialId)
    }).sort({ binPrefix: 1, binSequence: 1, category: 1, _id: 1 }).lean();
    if (!cards.length) {
      return NextResponse.json({
        widgets: { openingQty: 0, openingWeightMT: 0, totalInward: 0, totalInwardWeightMT: 0, totalOutward: 0, totalOutwardWeightMT: 0, availableQty: 0, availableWeightMT: 0 },
        rows: [],
        totalQty: 0,
        totalWeightMT: 0
      });
    }

    const material = await Material.findById(input.materialId).lean();
    if (!material) throw new Error("Material not found.");

    const cardIds = cards.map(card => card._id);
    const transactions = await Transaction.find({
      financialYear,
      stackCardId: { $in: cardIds },
      isDeleted: { $ne: true }
    }).sort({ dateTime: 1, _id: 1 }).lean();

    let openingQty = 0;
    let openingWeightKg = 0;
    let totalInward = 0;
    let totalInwardWeightKg = 0;
    let totalOutward = 0;
    let totalOutwardWeightKg = 0;
    const detailRows: Array<Record<string, unknown>> = [];

    for (const card of cards) {
      const cardTransactions = transactions.filter(transaction =>
        String(transaction.stackCardId) === String(card._id)
      );
      const before = cardTransactions.filter(transaction => new Date(transaction.dateTime).getTime() < fromStart.getTime());
      const opening = getLatestCardBalance(before, material.qtyType, material.packWeight || 0, new Date(fromStart.getTime() - 1));
      let runningQty = opening.balance;
      let runningWeightKg = opening.weightMT * 1000;
      openingQty += runningQty;
      openingWeightKg += runningWeightKg;

      const range = cardTransactions.filter(transaction => {
        const time = new Date(transaction.dateTime).getTime();
        return time >= fromStart.getTime() && time <= toEnd.getTime();
      });

      for (const transaction of range) {
        const qty = transaction.balanceQtyDelta ?? transaction.qty;
        const weightKg = movementWeightKg(transaction, material.qtyType, material.packWeight || 0);
        const openingForTransaction = runningQty;
        if (transaction.type === "INWARD") {
          runningQty += qty;
          runningWeightKg += weightKg;
          totalInward += qty;
          totalInwardWeightKg += weightKg;
        } else if (transaction.type === "OUTWARD") {
          runningQty -= qty;
          runningWeightKg -= weightKg;
          totalOutward += qty;
          totalOutwardWeightKg += weightKg;
        } else if (transaction.type === "OPENING") {
          runningQty += qty;
          runningWeightKg += quantityWeightKg(qty, material.qtyType, material.packWeight || 0);
        }
        detailRows.push({
          plantCode: card.plantCode,
          binNo: card.binNo,
          materialCode: material.materialCode,
          materialName: material.materialName,
          category: card.category,
          date: transaction.dateTime,
          transitType: transaction.transitType || (transaction.type === "OPENING" ? "Opening" : transaction.type),
          openingQty: openingForTransaction,
          inwardQty: transaction.type === "INWARD" ? qty : 0,
          outwardQty: transaction.type === "OUTWARD" ? qty : 0,
          truckNo: transaction.truckNo || "",
          documentNo: transaction.documentNo || "",
          balanceQty: runningQty,
          weightMT: runningWeightKg / 1000,
          supervisor: transaction.supervisorName || transaction.editedBy?.fullName || transaction.createdBy?.fullName || ""
        });
      }
    }

    detailRows.sort((left, right) =>
      new Date(String(left.date)).getTime() - new Date(String(right.date)).getTime() ||
      String(left.plantCode).localeCompare(String(right.plantCode)) ||
      String(left.binNo).localeCompare(String(right.binNo))
    );
    const availableQty = openingQty + totalInward - totalOutward;
    const availableWeightMT = (openingWeightKg + totalInwardWeightKg - totalOutwardWeightKg) / 1000;

    return NextResponse.json({
      widgets: {
        openingQty,
        openingWeightMT: openingWeightKg / 1000,
        totalInward,
        totalInwardWeightMT: totalInwardWeightKg / 1000,
        totalOutward,
        totalOutwardWeightMT: totalOutwardWeightKg / 1000,
        availableQty,
        availableWeightMT
      },
      rows: detailRows.map((row, index) => ({ srNo: index + 1, ...row })),
      totalQty: detailRows.reduce((sum, row) => sum + Number(row.inwardQty || 0), 0),
      totalWeightMT: availableWeightMT
    });
  } catch (error) {
    return apiError(error);
  }
}

export const dynamic = "force-dynamic";
export const GET = withApiResponse(getHandler);
