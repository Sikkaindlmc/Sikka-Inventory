import mongoose, { ClientSession } from "mongoose";
import { SessionUser } from "@/lib/session";
import { StackCard, Transaction, StockLock } from "@/lib/models";

export const MIN_FINANCIAL_YEAR = "2026-27";

export function financialYearFromDate(date: Date | string = new Date()) {
  const value = new Date(date);
  const year = value.getUTCMonth() >= 3 ? value.getUTCFullYear() : value.getUTCFullYear() - 1;
  return `${year}-${String(year + 1).slice(-2)}`;
}

export function currentFinancialYear() {
  const now = new Date();
  const india = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  return financialYearFromDate(india);
}

export function financialYearBounds(financialYear: string) {
  const match = /^([0-9]{4})-([0-9]{2})$/.exec(financialYear);
  if (!match) throw new Error("Invalid Financial Year.");
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (endYear !== (startYear + 1) % 100) throw new Error("Invalid Financial Year.");
  return {
    start: new Date(Date.UTC(startYear, 3, 1, 0, 0, 0)),
    end: new Date(Date.UTC(startYear + 1, 3, 1, 0, 0, 0))
  };
}

export function validateFinancialYear(financialYear: string) {
  try {
    const bounds = financialYearBounds(financialYear);
    return financialYear >= MIN_FINANCIAL_YEAR && Number.isFinite(bounds.start.getTime());
  } catch {
    return false;
  }
}

export function resolveUserFinancialYear(user: SessionUser, requested?: string) {
  if (user.role !== "admin") {
    const current = currentFinancialYear();
    if (requested && requested !== current) {
      throw new Error("Sub Users can view and edit only the current Financial Year.");
    }
    return current;
  }
  const selected = requested || currentFinancialYear();
  if (!validateFinancialYear(selected)) throw new Error("Invalid Financial Year.");
  return selected;
}

export function financialYearListFromTo(start = MIN_FINANCIAL_YEAR, end = currentFinancialYear()) {
  const startYear = Number(start.slice(0, 4));
  const endYear = Number(end.slice(0, 4));
  const result: string[] = [];
  for (let year = startYear; year <= endYear; year += 1) {
    result.push(`${year}-${String(year + 1).slice(-2)}`);
  }
  return result;
}

export function nextFinancialYear(financialYear: string) {
  const startYear = Number(financialYear.slice(0, 4));
  return `${startYear + 1}-${String(startYear + 2).slice(-2)}`;
}
