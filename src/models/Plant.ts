import mongoose, { Model, Schema } from "mongoose";
export type PlantRecord = { plantCode: string; companyName: string; companyLogo: string; plantAddress: string; careOf: string; active: boolean };
const schema = new Schema<PlantRecord>({
  plantCode: { type: String, required: true, uppercase: true, trim: true },
  companyName: { type: String, required: true, uppercase: true, trim: true }, companyLogo: { type: String, default: "" },
  plantAddress: { type: String, required: true, uppercase: true, trim: true },
  careOf: { type: String, uppercase: true, trim: true, default: "Sikka Industries & Logistics" },
  active: { type: Boolean, default: true }
}, { timestamps: true, collection: "plants" });
schema.index({ plantCode: 1 }, { unique: true });
export const Plant: Model<PlantRecord> = (mongoose.models.Plant as Model<PlantRecord> | undefined) || mongoose.model<PlantRecord>("Plant", schema);
