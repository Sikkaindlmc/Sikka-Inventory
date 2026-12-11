export function stockAvailabilityMatch(
  stackCardId: unknown,
  plantFilter: Record<string, unknown>,
  asOf?: Date
) {
  return {
    ...plantFilter,
    stackCardId,
    isDeleted: { $ne: true },
    ...(asOf ? { dateTime: { $lte: asOf } } : {})
  };
}

export function stockBalanceAccumulators() {
  const inbound = { $in: ["$type", ["OPENING", "INWARD"]] };
  const quantity = { $ifNull: ["$balanceQtyDelta", "$qty"] };
  const signedQuantity = { $cond: [inbound, quantity, { $multiply: [quantity, -1] }] };
  const hasStoredWeight = {
    $and: [
      { $ne: [{ $type: "$weightKg" }, "missing"] },
      { $ne: ["$weightKg", null] },
      { $ne: ["$weightKg", 0] }
    ]
  };
  const signedFallbackWeightQuantity = {
    $cond: [
      { $not: [hasStoredWeight] },
      { $cond: [inbound, "$qty", { $multiply: ["$qty", -1] }] },
      0
    ]
  };
  const signedExplicitWeight = {
    $cond: [
      { $not: [hasStoredWeight] },
      0,
      {
        $cond: [
          inbound,
          "$weightKg",
          { $multiply: [{ $add: ["$weightKg", { $ifNull: ["$shortageKg", 0] }] }, -1] }
        ]
      }
    ]
  };
  return {
    balance: { $sum: signedQuantity },
    weightBalanceQty: { $sum: signedFallbackWeightQuantity },
    explicitWeightKg: { $sum: signedExplicitWeight }
  };
}
