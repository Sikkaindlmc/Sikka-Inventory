import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { BinRange } from "../src/models/BinRange";
import { Category } from "../src/models/Category";
import { Material } from "../src/models/Material";
import { Plant } from "../src/models/Plant";
import { QtyType } from "../src/models/QtyType";
import { StockLock, Transaction } from "../src/models/Transaction";
import { User } from "../src/models/User";
import { StackCard } from "../src/models/StackCard";
import { FinancialYear } from "../src/models/FinancialYear";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const models = [
  { model: User, name: "users" },
  { model: StackCard, name: "stackcards" },
  { model: FinancialYear, name: "financial_years" },
  { model: Plant, name: "plants" },
  { model: Material, name: "materials" },
  { model: BinRange, name: "binranges" },
  { model: QtyType, name: "qtytypes" },
  { model: Category, name: "categories" },
  { model: Transaction, name: "transactions" },
  { model: StockLock, name: "stock_locks" }
];

async function initializeDatabase() {
  const connection = await connectDB();
  const db = connection.connection.db;
  if (!db) throw new Error("MongoDB connection did not expose a database handle.");

  for (const { model, name } of models) {
    const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
    if (!exists) {
      await model.createCollection();
      console.log(`Created collection: ${name}`);
    } else {
      console.log(`Collection already exists: ${name}`);
    }
    await model.syncIndexes();
    console.log(`Indexes synchronized: ${name}`);
  }
}

initializeDatabase()
  .catch(error => {
    console.error(`Database initialization failed: ${safeDatabaseErrorMessage(error)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
