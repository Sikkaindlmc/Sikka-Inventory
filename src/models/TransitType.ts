import mongoose, { Model, Schema } from "mongoose";
import { normalizeTransitType } from "@/lib/transitType";

export type TransitTypeRecord = {
  plantCode: string;
  materialId: mongoose.Types.ObjectId;
  inventoryType: "INWARD" | "OUTWARD";
  transitType: string;
  normalizedTransitType: string;
  createdAt: Date;
  updatedAt: Date;
};

const schema = new Schema<TransitTypeRecord>({
  plantCode: { type: String, required: true, uppercase: true, trim: true },
  materialId: { type: Schema.Types.ObjectId, ref: "Material", required: true },
  inventoryType: { type: String, enum: ["INWARD", "OUTWARD"], required: true },
  transitType: { type: String, required: true, uppercase: true, trim: true },
  normalizedTransitType: { type: String, required: true, set: normalizeTransitType }
}, { timestamps: true, collection: "transit_types" });

schema.index(
  { plantCode: 1, materialId: 1, inventoryType: 1, normalizedTransitType: 1 },
  { unique: true }
);
schema.index({ plantCode: 1, inventoryType: 1 });

export const TransitTypeEntry: Model<TransitTypeRecord> =
  (mongoose.models.TransitTypeEntry as Model<TransitTypeRecord> | undefined) ||
  mongoose.model<TransitTypeRecord>("TransitTypeEntry", schema);
