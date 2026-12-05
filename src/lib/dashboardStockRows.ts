import { normalizeDuplicateValue } from "@/lib/duplicateValidation";

export type DashboardProductStockRow = {
  plantCode: string;
  materialId: string;
  materialIds: string[];
  materialCode: string;
  materialName: string;
  qtyType: string;
  good: number;
  damage: number;
  total: number;
  weightMT: number;
};

export function aggregateDashboardProductRows(rows: DashboardProductStockRow[]) {
  const grouped = new Map<string, DashboardProductStockRow>();
  for (const row of rows) {
    const key = JSON.stringify([
      normalizeDuplicateValue(row.plantCode),
      normalizeDuplicateValue(row.materialCode)
    ]);
    const current = grouped.get(key);
    if (!current) {
      const materialIds = Array.from(new Set(row.materialIds));
      grouped.set(key, {
        ...row,
        materialId: materialIds[0] || row.materialId,
        materialIds,
        total: row.good + row.damage
      });
      continue;
    }

    current.good += row.good;
    current.damage += row.damage;
    current.total = current.good + current.damage;
    current.weightMT += row.weightMT;
    current.materialIds = Array.from(new Set([...current.materialIds, ...row.materialIds]));
    current.materialId = current.materialIds[0] || current.materialId;
  }

  return Array.from(grouped.values()).sort((left, right) =>
    left.plantCode.localeCompare(right.plantCode) ||
    left.materialCode.localeCompare(right.materialCode)
  );
}
