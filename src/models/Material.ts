import mongoose, { Model, Schema } from "mongoose";
import { normalizeCategoryValue, normalizeQtyType } from "@/lib/textNormalization";
export type MaterialRecord = {
  plantCode: string; plantCodes?: string[]; materialCode: string; materialName: string; qtyType: string; packWeight: number;
  loose: boolean; category: string[]; active: boolean;
};
const schema = new Schema<MaterialRecord>({
  plantCode: { type: String, required: true, uppercase: true },
  plantCodes: { type: [{ type: String, uppercase: true }], default: undefined },
  materialCode: { type: String, required: true, uppercase: true, trim: true }, materialName: { type: String, required: true, uppercase: true, trim: true },
  qtyType: { type: String, required: true, set: normalizeQtyType }, packWeight: { type: Number, required: true, min: 0.000001 },
  loose: { type: Boolean, default: false }, category: { type: [{ type: String, set: normalizeCategoryValue }], default: ["Good", "Damage", "Rejection"] },
  active: { type: Boolean, default: true }
}, { timestamps: true, collection: "materials" });
schema.index({ plantCode: 1, materialCode: 1 }, { unique: true });
schema.index({ plantCode: 1 });
export const Material: Model<MaterialRecord> = (mongoose.models.Material as Model<MaterialRecord> | undefined) || mongoose.model<MaterialRecord>("Material", schema);
