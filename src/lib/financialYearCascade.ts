import mongoose, { ClientSession } from "mongoose";
import { FinancialYear, Material, StackCard, Transaction } from "@/lib/models";
import { financialYearBounds, nextFinancialYear } from "@/lib/financialYear";
import { movementSign, movementWeightKg, quantityWeightKg } from "@/lib/stockCalc";

function compareFinancialYear(left: string, right: string) {
  return Number(left.slice(0, 4)) - Number(right.slice(0, 4));
}

export async function recalculateFinancialYearCascade(
  changedCardId: mongoose.Types.ObjectId | string,
  session: ClientSession
) {
  const changedCard = await StackCard.findById(changedCardId).session(session);
  if (!changedCard) throw new Error("Stack Card not found.");

  const identityCards = await StackCard.find({
    plantCode: changedCard.plantCode,
    binNo: changedCard.binNo,
    materialId: changedCard.materialId,
    category: changedCard.category
  }).sort({ financialYear: 1, _id: 1 }).session(session);

  const followingCards = identityCards
    .filter(card => compareFinancialYear(card.financialYear, changedCard.financialYear) >= 0)
    .sort((left, right) => compareFinancialYear(left.financialYear, right.financialYear));

  let previousClosing = 0;
  for (let index = 0; index < followingCards.length; index += 1) {
    const card = followingCards[index];
    if (index === 0) {
      previousClosing = card.openingQty;
    } else {
      card.openingQty = previousClosing;
      card.openingDateTime = financialYearBounds(card.financialYear).start;
    }

    const material = await Material.findById(card.materialId).session(session);
    if (!material) throw new Error("The Stack Card material no longer exists.");

    const movements = await Transaction.find({
      stackCardId: card._id,
      type: { $in: ["INWARD", "OUTWARD"] },
      isDeleted: { $ne: true }
    }).sort({ dateTime: 1, _id: 1 }).session(session);

    let balance = card.openingQty;
    let weightKg = quantityWeightKg(card.openingQty, material.qtyType, material.packWeight || 0);
    for (const movement of movements) {
      balance += (movement.balanceQtyDelta ?? movement.qty) * movementSign(movement.type);
      weightKg += movementWeightKg(movement, material.qtyType, material.packWeight || 0) * movementSign(movement.type);
      if (balance < 0) {
        throw new Error("Cascade update would make the running stock balance invalid.");
      }
      if (weightKg < -1e-8) {
        throw new Error("Cascade update would make the running stock weight invalid.");
      }
    }

    card.closingQty = balance;
    await card.save({ session });
    previousClosing = balance;
  }
}

export async function ensureFinancialYearCarryForward(session: ClientSession) {
  const currentYear = (() => {
    const now = new Date();
    const india = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const year = india.getUTCMonth() >= 3 ? india.getUTCFullYear() : india.getUTCFullYear() - 1;
    return `${year}-${String(year + 1).slice(-2)}`;
  })();

  let year = "2026-27";
  let cards = await StackCard.find({ financialYear: year }).sort({ plantCode: 1, binPrefix: 1, binSequence: 1, materialId: 1, category: 1 }).session(session);

  const minEnd = Number(year.slice(0, 4));
  const currentStart = Number(currentYear.slice(0, 4));
  for (let startYear = minEnd; startYear <= currentStart; startYear += 1) {
    const financialYear = `${startYear}-${String(startYear + 1).slice(-2)}`;
    const bounds = financialYearBounds(financialYear);
    await FinancialYear.updateOne(
      { financialYear },
      { $setOnInsert: { financialYear, startDate: bounds.start, endDate: bounds.end, status: startYear === currentStart ? "Active" : "Closed", createdAt: new Date() } },
      { upsert: true, session }
    );
  }

  while (year < currentYear) {
    const previousCards = await StackCard.find({ financialYear: year }).sort({ plantCode: 1, binPrefix: 1, binSequence: 1, materialId: 1, category: 1 }).session(session);
    const nextYear = nextFinancialYear(year);
    for (const previousCard of previousCards) {
      const existing = await StackCard.findOne({
        financialYear: nextYear,
        plantCode: previousCard.plantCode,
        binNo: previousCard.binNo,
        materialId: previousCard.materialId,
        category: previousCard.category
      }).session(session);
      if (existing) continue;

      const closing = await recalculateOneCard(previousCard._id, session);
      const bounds = financialYearBounds(nextYear);
      await StackCard.create([{
        plantCode: previousCard.plantCode,
        binNo: previousCard.binNo,
        binNoNormalized: previousCard.binNoNormalized,
        binPrefix: previousCard.binPrefix,
        binSequence: previousCard.binSequence,
        financialYear: nextYear,
        materialCodeNormalized: previousCard.materialCodeNormalized,
        categoryNormalized: previousCard.categoryNormalized,
        materialId: previousCard.materialId,
        categoryId: previousCard.categoryId,
        category: previousCard.category,
        qtyType: previousCard.qtyType,
        openingQty: closing,
        closingQty: closing,
        openingDateTime: bounds.start,
        createdBy: previousCard.createdBy
      }], { session });
    }
    year = nextYear;
  }

  for (const card of cards) {
    await recalculateFinancialYearCascade(card._id, session);
  }
}

async function recalculateOneCard(cardId: mongoose.Types.ObjectId, session: ClientSession) {
  const card = await StackCard.findById(cardId).session(session);
  if (!card) throw new Error("Stack Card not found.");
  const material = await Material.findById(card.materialId).session(session);
  if (!material) throw new Error("The Stack Card material no longer exists.");
  const movements = await Transaction.find({
    stackCardId: card._id,
    type: { $in: ["INWARD", "OUTWARD"] },
    isDeleted: { $ne: true }
  }).sort({ dateTime: 1, _id: 1 }).session(session);
  let balance = card.openingQty;
  for (const movement of movements) {
    balance += (movement.balanceQtyDelta ?? movement.qty) * movementSign(movement.type);
  }
  if (balance < 0) throw new Error("A carry-forward closing balance would be invalid.");
  card.closingQty = balance;
  await card.save({ session });
  return balance;
}
