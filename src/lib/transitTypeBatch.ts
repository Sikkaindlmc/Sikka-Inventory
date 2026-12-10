import { normalizeTransitType } from "./transitType";

export type TransitTypeBatchMaterial = {
  id: string;
  materialCode: string;
  materialName: string;
};

export type TransitTypeBatchName = {
  transitType: string;
  normalizedTransitType: string;
};

export type TransitTypeBatchExisting = {
  materialId: string;
  transitType: string;
};

export type TransitTypeBatchCombination = {
  materialId: string;
  materialCode: string;
  materialName: string;
  transitType: string;
  normalizedTransitType: string;
};

export function partitionTransitTypeBatch(
  materials: TransitTypeBatchMaterial[],
  transitTypes: TransitTypeBatchName[],
  existingRecords: TransitTypeBatchExisting[]
) {
  const existing = new Set(existingRecords.map(record =>
    JSON.stringify([record.materialId, normalizeTransitType(record.transitType)])
  ));
  const added: TransitTypeBatchCombination[] = [];
  const skipped: TransitTypeBatchCombination[] = [];

  for (const material of materials) {
    for (const transitType of transitTypes) {
      const canonicalTransitType = transitType.transitType.trim().toUpperCase();
      const combination = {
        materialId: material.id,
        materialCode: material.materialCode,
        materialName: material.materialName,
        transitType: canonicalTransitType,
        normalizedTransitType: normalizeTransitType(canonicalTransitType)
      };
      const key = JSON.stringify([material.id, transitType.normalizedTransitType]);
      if (existing.has(key)) skipped.push(combination);
      else {
        added.push(combination);
        existing.add(key);
      }
    }
  }

  return { added, skipped };
}
