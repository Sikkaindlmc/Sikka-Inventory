import mongoose, { Model, Schema } from "mongoose";
type NameRecord = { name: string };
const schema = new Schema<NameRecord>({ name: { type: String, required: true, trim: true } }, { timestamps: true, collection: "qtytypes" });
schema.index({ name: 1 }, { unique: true });
export const QtyType: Model<NameRecord> = (mongoose.models.QtyType as Model<NameRecord> | undefined) || mongoose.model<NameRecord>("QtyType", schema);
