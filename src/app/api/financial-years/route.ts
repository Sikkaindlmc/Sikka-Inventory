import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { requireUser, apiError } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { FinancialYear } from "@/lib/models";
import { withApiResponse } from "@/lib/apiResponse";
import { currentFinancialYear, financialYearListFromTo, resolveUserFinancialYear } from "@/lib/financialYear";
import { ensureFinancialYearCarryForward } from "@/lib/financialYearCascade";

async function getHandler() {
  try {
    const user = await requireUser();
    await connectDB();
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await ensureFinancialYearCarryForward(session);
      });
    } finally {
      await session.endSession();
    }
    const current = currentFinancialYear();
    const stored = await FinancialYear.find({}).sort({ financialYear: 1 }).select("financialYear startDate endDate status").lean();
    const items = user.role === "admin"
      ? Array.from(new Set([
          ...financialYearListFromTo("2026-27", current),
          ...stored.map(item => item.financialYear)
        ])).sort()
      : [resolveUserFinancialYear(user, current)];
    return NextResponse.json({ items, current });
  } catch (error) {
    return apiError(error);
  }
}

export const dynamic = "force-dynamic";
export const GET = withApiResponse(getHandler);
