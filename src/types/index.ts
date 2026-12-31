import type { TransitType } from "@/lib/transitType";
export { categories, qtyTypes } from "@/lib/textNormalization";
export type User = { id: string; fullName: string; username: string; role: "admin" | "sub-user"; accessPages: string[]; accessPlants: string[]; categoryPermissions?: string[]; language?: "en" | "hi"; profilePhotoUpdatedAt?: string };
export type CategoryMasterPlant = Pick<Plant, "_id" | "plantCode" | "companyName">;
export type CategoryMasterRecord = {
  _id: string;
  plantId: CategoryMasterPlant | string;
  categoryName: string;
  historicalNames?: string[];
  status: "Active" | "Inactive";
  createdBy: { id: string; fullName: string };
  createdAt: string;
  updatedBy?: { id: string; fullName: string };
  updatedAt?: string;
  deletedBy?: { id: string; fullName: string };
  deletedAt?: string;
};
export type Plant = { _id: string; plantCode: string; companyName: string; companyLogo?: string; plantAddress: string; careOf?: string; active?: boolean };
export type Material = { _id: string; plantCode: string; plantCodes?: string[]; materialCode: string; materialName: string; qtyType: string; packWeight: number; loose: boolean; category: string[]; active?: boolean };
export type BinRange = { _id: string; plantCode: string; from: string; to: string; prefix: string; fromSequence: number; toSequence: number; active?: boolean };
export type StockCategoryOption = { _id: string; name: string; plantId: string; plantCode: string };
export type DashboardRow = { plantCode: string; materialId: string; materialIds: string[]; materialCode: string; materialName: string; qtyType: string; good: number; damage: number; total: number; weightMT: number };
export type DashboardPlantTotal = { plantCode: string; plantName: string; balanceQty: number; weightMT: number; categoryCount: number; categories: { categoryName: string; quantity: number; weightMT: number; unit: string }[] };
export type EditHistory = {
  editedBy?: { id?: string; userId?: string; fullName?: string; name?: string; username?: string; role?: string };
  editedAt?: string;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  changedFields?: string[];
  detailsAvailable?: boolean;
};
export type StackCard = { _id: string; financialYear: string; plantCode: string; binNo: string; binNoNormalized: string; binPrefix: string; binSequence: number; materialCodeNormalized: string; categoryNormalized: string; materialId: Material | string; categoryId?: string; category: string; qtyType: string; openingQty: number; closingQty: number; openingDateTime: string; balance?: number; createdBy: { id: string; fullName: string }; createdAt: string; editedBy?: { id?: string; userId?: string; fullName?: string; name?: string; username?: string; role?: string }; editedAt?: string; editHistory?: EditHistory[] };
export type TransitTypeRecord = { _id: string; plantCode: string; materialId: Material | string; inventoryType: "INWARD" | "OUTWARD"; transitType: string; normalizedTransitType?: string };
export type Tx = { _id: string; financialYear: string; supervisorName?: string; stackCardId?: string; relatedTransactionCount?: number; type: "OPENING" | "INWARD" | "OUTWARD"; transitType?: TransitType; plantCode: string; binNo: string; binPrefix: string; binSequence: number; materialId: Material | string; category: string; qty: number; balanceQtyDelta?: number; weightKg?: number; conversionMaterialId?: Material | string; conversionCategory?: string; conversionQty?: number; conversionBinNo?: string; conversionOutwardId?: string; shortageKg?: number; transferOutwardId?: string; transferMoveQty?: number; transferVehicleNo?: string; transferDocumentNo?: string; transferInitialAllocations?: { stackCardId: string; qty: number }[]; transferDestinationStackCardId?: string; truckNo: string; documentNo: string; remarks?: string; dateTime: string; createdBy: { userId?: string; fullName: string }; balance: number; balanceWeight: number; isDeleted: boolean; deletedBy?: { id: string; fullName: string }; deletedAt?: string; deleteReason?: string; editedBy?: { id: string; fullName: string }; editedAt?: string; editHistory: EditHistory[] };
export type MasterKind = "plants" | "materials" | "bin-ranges" | "qty-types" | "categories";
export type MasterItem = Plant | Material | BinRange | CategoryMasterRecord | { _id: string; name: string; active?: boolean };
export type StockOptions = { plants: Plant[]; bins: BinRange[]; materials: Material[]; categories?: StockCategoryOption[] };
export type StackCardData = { stackCard: StackCard; plant: Plant; material: Material; rows: Tx[]; balance: number };
export type StockReportData = {
  widgets: {
    openingQty: number;
    openingWeightMT: number;
    totalInward: number;
    totalInwardWeightMT: number;
    totalOutward: number;
    totalOutwardWeightMT: number;
    availableQty: number;
    availableWeightMT: number;
  };
  rows: Array<{
    srNo: number;
    plantCode: string;
    binNo: string;
    materialCode: string;
    materialName: string;
    category: string;
    date: string;
    transitType: string;
    openingQty: number;
    inwardQty: number;
    outwardQty: number;
    truckNo: string;
    documentNo: string;
    balanceQty: number;
    weightMT: number;
    supervisor: string;
  }>;
  totalQty: number;
  totalWeightMT: number;
};
export const masterTabs: { id: MasterKind | "transit-types" | "category-master"; label: string }[] = [
  { id: "plants", label: "Plant Master" }, { id: "materials", label: "Material Master" }, { id: "bin-ranges", label: "BIN Master" }, { id: "transit-types", label: "Transit Type" }, { id: "category-master", label: "Category Master" }
];
