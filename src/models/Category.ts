import mongoose, { Model, Schema } from "mongoose";
type NameRecord = { name: string };
const schema = new Schema<NameRecord>({ name: { type: String, required: true, trim: true } }, { timestamps: true, collection: "categories" });
schema.index({ name: 1 }, { unique: true });
export const Category: Model<NameRecord> = (mongoose.models.Category as Model<NameRecord> | undefined) || mongoose.model<NameRecord>("Category", schema);
