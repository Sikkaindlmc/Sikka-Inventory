import mongoose, { Model, Schema } from "mongoose";
export type BinRangeRecord = {
  plantCode: string; from: string; to: string; prefix: string;
  fromSequence: number; toSequence: number; active: boolean;
};
const schema = new Schema<BinRangeRecord>({
  plantCode: { type: String, required: true, uppercase: true },
  from: { type: String, required: true, uppercase: true }, to: { type: String, required: true, uppercase: true },
  prefix: { type: String, required: true, uppercase: true },
  fromSequence: { type: Number, required: true, min: 0 },
  toSequence: { type: Number, required: true, min: 0 },
  active: { type: Boolean, default: true }
}, { timestamps: true, collection: "binranges" });
schema.index({ plantCode: 1, prefix: 1, fromSequence: 1, toSequence: 1 });
export const BinRange: Model<BinRangeRecord> = (mongoose.models.BinRange as Model<BinRangeRecord> | undefined) || mongoose.model<BinRangeRecord>("BinRange", schema);
