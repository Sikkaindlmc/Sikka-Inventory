import { weightMT } from "@/lib/weightCalc";

export function stockBalanceAccumulators() {
  const inbound = { $in: ["$type", ["OPENING", "INWARD"]] };
  const quantity = { $ifNull: ["$balanceQtyDelta", "$qty"] };
  const signedQuantity = { $cond: [inbound, quantity, { $multiply: [quantity, -1] }] };
  const signedFallbackWeightQuantity = {
    $cond: [
      { $eq: [{ $type: "$weightKg" }, "missing"] },
      { $cond: [inbound, "$qty", { $multiply: ["$qty", -1] }] },
      0
    ]
  };
  const signedExplicitWeight = {
    $cond: [
      { $eq: [{ $type: "$weightKg" }, "missing"] },
      0,
      { $cond: [inbound, "$weightKg", { $multiply: ["$weightKg", -1] }] }
    ]
  };
  return {
    balance: { $sum: signedQuantity },
    weightBalanceQty: { $sum: signedFallbackWeightQuantity },
    explicitWeightKg: { $sum: signedExplicitWeight }
  };
}

export function aggregateWeightMT(
  fallbackQuantity: number,
  explicitWeightKg: number,
  qtyType: string,
  packWeightKg: number
) {
  return weightMT(fallbackQuantity, qtyType, packWeightKg) + explicitWeightKg / 1000;
}
