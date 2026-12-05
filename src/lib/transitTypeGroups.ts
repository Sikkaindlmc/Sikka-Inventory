export type TransitTypeGroupSource = {
  _id: unknown;
  plantCode: string;
  materialId: unknown;
  inventoryType: "INWARD" | "OUTWARD";
  transitType: string;
};

export function groupTransitTypeRecords<T extends TransitTypeGroupSource>(records: T[]) {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    const materialId = typeof record.materialId === "object" && record.materialId !== null && "_id" in record.materialId
      ? String(record.materialId._id)
      : String(record.materialId);
    const key = JSON.stringify([record.plantCode, materialId, record.inventoryType]);
    const group = groups.get(key) || [];
    group.push(record);
    groups.set(key, group);
  }
  return Array.from(groups, ([key, groupRecords]) => ({ key, records: groupRecords }));
}

export function transitTypeGroupMatchesSearch(records: TransitTypeGroupSource[], query: string) {
  const search = query.trim().toLocaleLowerCase("en-US");
  if (!search) return true;
  const record = records[0];
  if (!record) return false;
  const material = record.materialId;
  const materialText = typeof material === "object" && material !== null
    ? ["materialCode" in material ? material.materialCode : "", "materialName" in material ? material.materialName : ""].join(" ")
    : "";
  return record.plantCode.toLocaleLowerCase("en-US").includes(search) ||
    materialText.toLocaleLowerCase("en-US").includes(search) ||
    records.some(item => item.transitType.toLocaleLowerCase("en-US").includes(search));
}
