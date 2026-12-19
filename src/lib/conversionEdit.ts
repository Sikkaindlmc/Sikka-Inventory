import { negativeBalanceDate, negativeWeightDate, type StockMovement } from "@/lib/stockCalc";
import { INVALID_OUTWARD_QUANTITY, isConversionMaterialAllowed, isConversionTransitType } from "@/lib/transitType";
import { convertQuantity, quantityKg } from "@/lib/weightCalc";

export type ConversionMaterialSpec = {
  _id?: unknown;
  qtyType: string;
  packWeight: number;
};

export function resolveConversionOutwardId(transaction: {
  _id: unknown;
  type: string;
  transitType?: string;
  conversionOutwardId?: unknown;
}): string | null {
  if (transaction.type === "INWARD" && transaction.conversionOutwardId) {
    return String(transaction.conversionOutwardId);
  }
  if (transaction.type === "OUTWARD" && isConversionTransitType(transaction.transitType || "")) {
    return String(transaction._id);
  }
  return null;
}

export function calculateConversionPairUpdate(params: {
  sourceQty: number;
  sourceMaterial: ConversionMaterialSpec;
  targetMaterial: ConversionMaterialSpec;
}) {
  const { sourceQty, sourceMaterial, targetMaterial } = params;
  if (!Number.isFinite(sourceQty) || sourceQty <= 0) {
    throw new Error(INVALID_OUTWARD_QUANTITY);
  }
  if (!isConversionMaterialAllowed(String(sourceMaterial._id || ""), String(targetMaterial._id || ""))) {
    throw new Error("Conversion material must be different from the original material.");
  }
  const conversionQty = convertQuantity(sourceQty, sourceMaterial, targetMaterial);
  const weightKg = quantityKg(sourceQty, sourceMaterial.qtyType, sourceMaterial.packWeight);
  return { qty: sourceQty, conversionQty, weightKg };
}

function formatBalanceDate(date: Date | string) {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(date));
}

export function assertConversionTimelinesNonNegative(
  checks: Array<{ label: string; rows: StockMovement[]; qtyType: string; packWeight: number }>
) {
  for (const check of checks) {
    const negativeAt = negativeBalanceDate(check.rows);
    if (negativeAt) {
      throw new Error(`This change would make ${check.label} balance negative on ${formatBalanceDate(negativeAt)}.`);
    }
    const negativeWeightAt = negativeWeightDate(check.rows, check.qtyType, check.packWeight);
    if (negativeWeightAt) {
      throw new Error(`This change would make ${check.label} weight negative on ${formatBalanceDate(negativeWeightAt)}.`);
    }
  }
}
