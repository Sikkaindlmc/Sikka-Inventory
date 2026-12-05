export function parsePackWeightKg(materialName: string): number | null {
  const match = materialName.match(/(\d+(?:\.\d+)?)\s*kg\b/i);
  if (!match) return null;
  const weight = Number(match[1]);
  return Number.isFinite(weight) && weight > 0 ? weight : null;
}
