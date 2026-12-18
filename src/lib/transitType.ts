export const TRANSIT_TYPES = [
  "STO",
  "Customer Rejection",
  "BIN to BIN Move",
  "Raw to FG Move"
] as const;

export type TransitType = string;

export const CONVERSION_OUTWARD_ONLY_MESSAGE =
  "Conversion transit type is allowed only for Outward inventory type.";

export function isConversionTransitType(transitType: string) {
  return normalizeTransitType(transitType) === "CONVERSION";
}

export function isConversionMaterialAllowed(originalMaterialId: string, conversionMaterialId?: string) {
  if (!conversionMaterialId) return false;
  return originalMaterialId.toLowerCase() !== conversionMaterialId.toLowerCase();
}

export function validateTransitTypeInventory(inventoryType: string, transitTypes: string[]) {
  if (
    normalizeTransitType(inventoryType) !== "OUTWARD" &&
    transitTypes.some(isConversionTransitType)
  ) {
    throw new Error(CONVERSION_OUTWARD_ONLY_MESSAGE);
  }
}

export type TransitTypeConfiguration = {
  plantCode: string;
  materialId: unknown;
  inventoryType: string;
  transitType: string;
};

export type TransitTypeConfigurationCriteria = {
  plantCode: string;
  materialIds: string[];
  inventoryType: string;
  transitType: string;
};

const MAX_MATERIAL_ID_DEPTH = 3;

export function materialIdStrings(value: unknown): string[] {
  return materialIdStringsAtDepth(value, 0);
}

function materialIdStringsAtDepth(value: unknown, depth: number): string[] {
  if (depth > MAX_MATERIAL_ID_DEPTH) return [];
  if (typeof value === "string") {
    const materialId = value.trim();
    return materialId ? [materialId.toLowerCase()] : [];
  }
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) {
    return value.flatMap(item => materialIdStringsAtDepth(item, depth + 1));
  }
  if ("toHexString" in value && typeof value.toHexString === "function") {
    const materialId = value.toHexString();
    return typeof materialId === "string" && materialId.trim()
      ? [materialId.trim().toLowerCase()]
      : [];
  }
  if ("_id" in value) {
    const materialId = value._id;
    if (materialId !== value) return materialIdStringsAtDepth(materialId, depth + 1);
  }
  return [];
}

export function matchesTransitTypeConfiguration(
  record: TransitTypeConfiguration,
  criteria: TransitTypeConfigurationCriteria
) {
  const materialIds = new Set(criteria.materialIds.map(id => id.toLowerCase()));
  return normalizeTransitType(record.plantCode) === normalizeTransitType(criteria.plantCode) &&
    materialIdStrings(record.materialId).some(id => materialIds.has(id)) &&
    normalizeTransitType(record.inventoryType) === normalizeTransitType(criteria.inventoryType) &&
    normalizeTransitType(record.transitType) === normalizeTransitType(criteria.transitType);
}

export function isInternalTransfer(transitType: string) {
  const normalized = normalizeTransitType(transitType);
  return normalized === normalizeTransitType("BIN to BIN Move") || normalized === normalizeTransitType("Raw to FG Move");
}

export function isBinToBinTransfer(transitType: string) {
  return normalizeTransitType(transitType) === normalizeTransitType("BIN to BIN Move");
}

export function normalizeTransitType(value: string) {
  return value.toUpperCase().trim().replace(/\s+/g, " ");
}

export const INVALID_INWARD_QUANTITY = "Invalid Quantity! INWARD quantity must be greater than zero.";
export const INVALID_OUTWARD_QUANTITY = "Insufficient Stock! OUTWARD quantity cannot exceed the available balance quantity.";
