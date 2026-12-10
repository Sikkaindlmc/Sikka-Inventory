export const qtyTypes = ["MT", "Box", "Bag", "CAN", "Drum", "Pcs"];
export const categories = ["Good", "Damage", "Rejection"];

function uppercaseExceptFixedValue(value: string, fixedValues: string[]) {
  const trimmed = value.trim();
  return fixedValues.find(fixedValue => fixedValue.toUpperCase() === trimmed.toUpperCase()) || trimmed.toUpperCase();
}

export function normalizeQtyType(value: string) {
  return uppercaseExceptFixedValue(value, qtyTypes);
}

export function normalizeCategoryValue(value: string) {
  return uppercaseExceptFixedValue(value, categories);
}
