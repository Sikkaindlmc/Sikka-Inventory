import path from "node:path";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { connectDB, safeDatabaseErrorMessage } from "../src/lib/db";
import { Category } from "../src/models/Category";
import { QtyType } from "../src/models/QtyType";
import { User } from "../src/models/User";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local"), override: true });

const defaultCategories = ["Good", "Damage", "Rejection"];
const defaultQtyTypes = ["MT", "Box", "Bag", "CAN", "Drum", "Pcs"];
const adminPages = ["dashboard", "masters", "inventory", "reports", "users"];

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set in .env.local.`);
  if (/[<>]/.test(value)) throw new Error(`${name} contains a placeholder in .env.local.`);
  return value;
}

async function seedAdmin() {
  const fullName = requiredEnv("ADMIN_FULLNAME");
  const username = requiredEnv("ADMIN_USERNAME").toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!password) throw new Error("ADMIN_PASSWORD is not set in .env.local.");
  if (/[<>]/.test(password)) throw new Error("ADMIN_PASSWORD contains a placeholder in .env.local.");
  if (password.length < 12) throw new Error("ADMIN_PASSWORD must be at least 12 characters.");

  await connectDB({ logSuccess: false });
  await Promise.all([User.syncIndexes(), Category.syncIndexes(), QtyType.syncIndexes()]);

  const existing = await User.findOne({ username });
  const resetPassword = process.argv.includes("--reset");
  if (existing && existing.role !== "admin" && !resetPassword) {
    throw new Error("The configured ADMIN_USERNAME is already assigned to a non-admin account.");
  }

  if (existing && resetPassword) {
    existing.passwordHash = await bcrypt.hash(password, 12);
    existing.authVersion = (existing.authVersion || 0) + 1;
    existing.fullName = fullName;
    existing.role = "admin";
    existing.accessPages = adminPages;
    existing.accessPlants = [];
    await existing.save();
    console.log("Admin updated");
  } else if (existing) {
    console.log("Admin already exists");
  } else {
    await User.create({
      fullName,
      username,
      passwordHash: await bcrypt.hash(password, 12),
      role: "admin",
      accessPages: adminPages,
      accessPlants: []
    });
    console.log("Admin created");
  }

  await Category.bulkWrite(defaultCategories.map(name => ({
    updateOne: { filter: { name }, update: { $setOnInsert: { name } }, upsert: true }
  })));
  await QtyType.bulkWrite(defaultQtyTypes.map(name => ({
    updateOne: { filter: { name }, update: { $setOnInsert: { name } }, upsert: true }
  })));
}

seedAdmin()
  .catch(error => {
    const message = error instanceof Error ? error.message : "";
    const safeMessage = /^(ADMIN_|MONGODB_|JWT_SECRET|The configured ADMIN_USERNAME)/.test(message)
      ? message
      : safeDatabaseErrorMessage(error);
    console.error(`Admin seed failed: ${safeMessage}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
