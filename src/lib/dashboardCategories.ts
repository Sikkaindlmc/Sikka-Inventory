import { normalizeDuplicateValue } from "@/lib/duplicateValidation";

export type DashboardCategoryBalance = { categoryName: string; quantity: number; weightMT: number; unit: string };

function chooseUnit(units: Set<string>) {
  const distinctUnits = new Map<string, string>();
  for (const unit of Array.from(units)) {
    const key = normalizeDuplicateValue(unit);
    if (!distinctUnits.has(key)) distinctUnits.set(key, unit.trim());
  }
  if (distinctUnits.size === 1) return Array.from(distinctUnits.values())[0];
  return distinctUnits.size > 1 ? "Mixed" : "Units";
}

export function buildPlantCategoryBalances(
  categoryNames: string[],
  quantities: Map<string, number>,
  categoryUnits: Map<string, Set<string>>,
  plantUnits: Set<string>,
  weights: Map<string, number> = new Map()
): DashboardCategoryBalance[] {
  const distinctNames = new Map<string, string>();
  for (const name of categoryNames) {
    const key = normalizeDuplicateValue(name);
    if (!distinctNames.has(key)) distinctNames.set(key, name);
  }

  return Array.from(distinctNames, ([key, categoryName]) => ({
    categoryName,
    quantity: quantities.get(key) || 0,
    weightMT: weights.get(key) || 0,
    unit: chooseUnit(categoryUnits.get(key)?.size ? categoryUnits.get(key)! : plantUnits)
  })).filter(item => item.quantity !== 0);
}
