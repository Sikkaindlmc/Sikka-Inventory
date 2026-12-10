export const TRANSIT_TYPES = [
  "STO",
  "Customer Rejection",
  "BIN to BIN Move",
  "Raw to FG Move"
] as const;

export type TransitType = string;

export function isInternalTransfer(transitType: string) {
  const normalized = normalizeTransitType(transitType);
  return normalized === normalizeTransitType("BIN to BIN Move") || normalized === normalizeTransitType("Raw to FG Move");
}

export function isBinToBinTransfer(transitType: string) {
  return normalizeTransitType(transitType) === normalizeTransitType("BIN to BIN Move");
}

export function normalizeTransitType(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export const INVALID_INWARD_QUANTITY = "Invalid Quantity! INWARD quantity must be greater than zero.";
export const INVALID_OUTWARD_QUANTITY = "Insufficient Stock! OUTWARD quantity cannot exceed the available balance quantity.";
