export const TRANSIT_TYPES = [
  "STO",
  "Customer Rejection",
  "BIN to BIN Move",
  "Raw to FG Move"
] as const;

export type TransitType = string;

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

function materialIdStrings(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap(item => {
    if (typeof item === "string" || typeof item === "number") return [String(item).toLowerCase()];
    if (item && typeof item === "object" && "_id" in item) return materialIdStrings(item._id);
    if (item && typeof item === "object" && "toHexString" in item && typeof item.toHexString === "function") {
      return [item.toHexString().toLowerCase()];
    }
    return [];
  });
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
