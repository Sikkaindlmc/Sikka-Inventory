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
