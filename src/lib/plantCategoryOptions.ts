import { normalizeDuplicateValue } from "@/lib/duplicateValidation";

type CategoryRecord = {
  _id: { toString(): string } | string;
  categoryName: string;
  normalizedCategoryName?: string;
  status: "Active" | "Inactive";
};

export type PlantCategoryOption = { _id: string; categoryName: string };

export function uniquePlantCategoryOptions(records: readonly CategoryRecord[]): PlantCategoryOption[] {
  const sorted = [...records]
    .filter(record => record.status === "Active")
    .sort((left, right) =>
      left.categoryName.localeCompare(right.categoryName, "en", { sensitivity: "base" }) ||
      String(left._id).localeCompare(String(right._id))
    );
  const seen = new Set<string>();

  return sorted.flatMap(record => {
    const normalizedName = normalizeDuplicateValue(record.categoryName);
    if (seen.has(normalizedName)) return [];
    seen.add(normalizedName);
    return [{ _id: String(record._id), categoryName: record.categoryName }];
  });
}
