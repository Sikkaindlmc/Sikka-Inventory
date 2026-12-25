import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { StackCard, Transaction } from "../src/lib/models";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const MIN_YEAR = "2026-27";

function financialYearForDate(value: Date) {
  if (value.getTime() < new Date("2026-04-01T00:00:00.000Z").getTime()) return MIN_YEAR;
  const india = new Date(value.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const startYear = india.getUTCMonth() >= 3 ? india.getUTCFullYear() : india.getUTCFullYear() - 1;
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
}

async function main() {
  const apply = process.argv.includes("--apply");
  if (process.argv.slice(2).some(argument => argument !== "--apply" && argument !== "--dry-run")) {
    throw new Error("Unknown migration option.");
  }
  await connectDB();
  const cards = await StackCard.find({}).lean();
  const transactions = await Transaction.find({}).lean();

  const cardPlans: Array<{
    card: (typeof cards)[number];
    financialYear: string;
    closingQty: number;
  }> = [];
  for (const card of cards) {
    const financialYear = card.financialYear || financialYearForDate(card.openingDateTime);
    const movements = transactions
      .filter(transaction => String(transaction.stackCardId) === String(card._id))
      .filter(transaction => transaction.type === "INWARD" || transaction.type === "OUTWARD")
      .filter(transaction => transaction.isDeleted !== true)
      .sort((left, right) => new Date(left.dateTime).getTime() - new Date(right.dateTime).getTime());
    let closingQty = card.openingQty;
    for (const movement of movements) {
      closingQty += (movement.balanceQtyDelta ?? movement.qty) * (movement.type === "OUTWARD" ? -1 : 1);
    }
    if (closingQty < 0) {
      throw new Error(`Card ${card.plantCode}/${card.binNo} would have a negative closing balance.`);
    }
    cardPlans.push({ card, financialYear, closingQty });
  }

  const identities = new Map<string, string[]>();
  for (const plan of cardPlans) {
    const key = JSON.stringify([
      plan.financialYear,
      plan.card.plantCode,
      plan.card.binNo,
      String(plan.card.materialId),
      String(plan.card.category).toUpperCase()
    ]);
    const ids = identities.get(key) || [];
    ids.push(String(plan.card._id));
    identities.set(key, ids);
  }
  const collisions = Array.from(identities.entries()).filter(([, ids]) => ids.length > 1);
  if (collisions.length) {
    collisions.forEach(([key, ids]) => console.error(`Collision ${key}: ${ids.join(", ")}`));
    throw new Error("Financial Year migration stopped: duplicate card identities found.");
  }

  console.log(`Mode: ${apply ? "APPLY" : "DRY RUN"}`);
  console.log(`Stack Cards: ${cards.length}; Transactions: ${transactions.length}`);
  console.log(`Cards requiring year/closing updates: ${cardPlans.filter(plan =>
    plan.card.financialYear !== plan.financialYear ||
    plan.card.closingQty !== plan.closingQty
  ).length}`);

  if (!apply) return;

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.resolve(process.cwd(), "..", "sikka-financial-year-backups");
  await mkdir(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `financial-year-${timestamp}.json`);
  await writeFile(backupFile, JSON.stringify({
    createdAt: new Date().toISOString(),
    stackCards: cards,
    transactions
  }, null, 2), { flag: "wx" });

  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB database handle unavailable.");
  for (const name of ["stackcards", "transactions"]) {
    const backupName = `${name}_financial_year_backup_${timestamp.replace(/-/g, "")}`;
    await db.collection(name).aggregate([{ $match: {} }, { $out: backupName }]).toArray();
    console.log(`Collection backup created: ${backupName}`);
  }
  console.log(`JSON export created: ${backupFile}`);

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const plan of cardPlans) {
        await StackCard.updateOne(
          { _id: plan.card._id },
          { $set: { financialYear: plan.financialYear, closingQty: plan.closingQty } },
          { session, runValidators: true }
        );
      }
      for (const transaction of transactions) {
        const card = cardPlans.find(plan => String(plan.card._id) === String(transaction.stackCardId));
        const financialYear = card
          ? card.financialYear
          : financialYearForDate(new Date(transaction.dateTime));
        await Transaction.updateOne(
          { _id: transaction._id },
          { $set: { financialYear } },
          { session, runValidators: true }
        );
      }
    });
  } finally {
    await session.endSession();
  }

  await StackCard.syncIndexes();
  await Transaction.syncIndexes();
  console.log("Financial Year migration applied.");
}

main()
  .catch(error => {
    console.error(error instanceof Error ? error.message : safeDatabaseErrorMessage(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
