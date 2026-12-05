import mongoose, { Model, Schema } from "mongoose";
export type MaterialRecord = {
  plantCode: string; plantCodes?: string[]; materialCode: string; materialName: string; qtyType: string; packWeight: number;
  loose: boolean; category: string[]; active: boolean;
};
const schema = new Schema<MaterialRecord>({
  plantCode: { type: String, required: true, uppercase: true },
  plantCodes: { type: [String], uppercase: true, default: undefined },
  materialCode: { type: String, required: true, trim: true }, materialName: { type: String, required: true, trim: true },
  qtyType: { type: String, required: true }, packWeight: { type: Number, required: true, min: 0.000001 },
  loose: { type: Boolean, default: false }, category: { type: [String], default: ["Good", "Damage", "Rejection"] },
  active: { type: Boolean, default: true }
}, { timestamps: true, collection: "materials" });
schema.index({ plantCode: 1, materialCode: 1 }, { unique: true });
schema.index({ plantCode: 1 });
export const Material: Model<MaterialRecord> = (mongoose.models.Material as Model<MaterialRecord> | undefined) || mongoose.model<MaterialRecord>("Material", schema);
