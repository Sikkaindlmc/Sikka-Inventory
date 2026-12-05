export const PLANT_CODE_DUPLICATE_MESSAGE = "Plant Code already exists. Please enter a different Plant Code.";
export const STACK_CARD_DUPLICATE_MESSAGE = "Duplicate Record! The same Bin Number, Material Code and Category combination already exists.";

export function normalizeDuplicateValue(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en-US");
}

export function normalizePlantCode(value: string) {
  return value.normalize("NFKC").trim().toUpperCase();
}

export function stackCardDuplicateFields(binNo: string, materialCode: string, category: string) {
  return {
    binNoNormalized: normalizeDuplicateValue(binNo),
    materialCodeNormalized: normalizeDuplicateValue(materialCode),
    categoryNormalized: normalizeDuplicateValue(category)
  };
}

export function plantCodeMatchPattern(value: string) {
  const escaped = normalizePlantCode(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^\\s*${escaped}\\s*$`, "i");
}

export function isDuplicateKeyError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === 11000);
}
