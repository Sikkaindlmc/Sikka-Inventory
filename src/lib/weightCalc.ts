export function weightMT(quantity: number, qtyType: string, packWeightKg: number) {
  return qtyType === "MT" ? quantity : quantity * packWeightKg / 1000;
}

export function quantityKg(quantity: number, qtyType: string, packWeightKg: number) {
  return qtyType === "MT" ? quantity * 1000 : quantity * packWeightKg;
}

export function convertQuantity(quantity: number, from: { qtyType: string; packWeight: number }, to: { qtyType: string; packWeight: number }) {
  if (from.qtyType === to.qtyType && from.packWeight === to.packWeight) return quantity;
  if (from.qtyType !== "MT" && from.packWeight <= 0) throw new Error("Cannot convert material quantities without a source pack weight.");
  if (to.qtyType !== "MT" && to.packWeight <= 0) throw new Error("Cannot convert to a material without a target pack weight.");
  const metricTons = weightMT(quantity, from.qtyType, from.packWeight);
  return to.qtyType === "MT" ? metricTons : metricTons * 1000 / to.packWeight;
}
