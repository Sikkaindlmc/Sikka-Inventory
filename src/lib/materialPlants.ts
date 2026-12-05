type MaterialPlantAssignment = { plantCode?: string; plantCodes?: string[] };

export function materialPlantCodes(material: MaterialPlantAssignment): string[] {
  const codes = material.plantCodes?.length ? material.plantCodes : material.plantCode ? [material.plantCode] : [];
  return Array.from(new Set(codes.map(code => code.trim().toUpperCase()).filter(Boolean)));
}

export function isMaterialAssignedToPlant(material: MaterialPlantAssignment, plantCode: string): boolean {
  return materialPlantCodes(material).includes(plantCode.trim().toUpperCase());
}

export function materialPlantFilter(plantCode: string) {
  const normalized = plantCode.trim().toUpperCase();
  return { $or: [{ plantCode: normalized }, { plantCodes: normalized }] };
}

export function materialPlantsFilter(plantCodes: string[]) {
  const normalized = Array.from(new Set(plantCodes.map(code => code.trim().toUpperCase()).filter(Boolean)));
  return { $or: [{ plantCode: { $in: normalized } }, { plantCodes: { $in: normalized } }] };
}
