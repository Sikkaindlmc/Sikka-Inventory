import mongoose, { Model, Schema } from "mongoose";
import { normalizeQtyType } from "@/lib/textNormalization";
export type StackCardAudit = {
  editedBy?: {
    userId?: string;
    name?: string;
    username?: string;
    role?: string;
    id?: mongoose.Types.ObjectId | string;
    fullName?: string;
  };
  editedAt?: Date;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  changedFields?: string[];
  detailsAvailable?: boolean;
};
export type StackCardRecord = {
  financialYear: string;
  plantCode: string; binNo: string; binNoNormalized: string; binPrefix: string; binSequence: number;
  materialCodeNormalized: string; categoryNormalized: string;
  materialId: mongoose.Types.ObjectId; categoryId?: mongoose.Types.ObjectId; category: string; qtyType: string;
  openingQty: number; closingQty: number; openingDateTime: Date;
  createdBy: { id: mongoose.Types.ObjectId; fullName: string }; createdAt: Date;
  editedBy?: { id: mongoose.Types.ObjectId; fullName: string }; editedAt?: Date;
  editHistory: StackCardAudit[];
};
const auditSchema = new Schema<StackCardAudit>({
  editedBy: { type: Schema.Types.Mixed },
  editedAt: { type: Date },
  previousValues: { type: Schema.Types.Mixed },
  newValues: { type: Schema.Types.Mixed },
  changedFields: { type: [String] },
  detailsAvailable: { type: Boolean }
}, { _id: false });
const schema = new Schema<StackCardRecord>({
  financialYear: { type: String, required: true, uppercase: true, trim: true, default: "2026-27", index: true },
  plantCode: { type: String, required: true, uppercase: true, trim: true },
  binNo: { type: String, required: true, uppercase: true, trim: true },
  binNoNormalized: { type: String, required: true, trim: true },
  binPrefix: { type: String, required: true, uppercase: true },
  binSequence: { type: Number, required: true, min: 0 },
  materialCodeNormalized: { type: String, required: true, trim: true },
  categoryNormalized: { type: String, required: true, trim: true },
  materialId: { type: Schema.Types.ObjectId, ref: "Material", required: true },
  categoryId: { type: Schema.Types.ObjectId, ref: "CategoryMaster", index: true },
  category: { type: String, required: true, uppercase: true, trim: true },
  qtyType: { type: String, required: true, set: normalizeQtyType },
  openingQty: { type: Number, required: true, min: 0 },
  closingQty: { type: Number, required: true, min: 0, default: 0 },
  openingDateTime: { type: Date, required: true },
  createdBy: { id: { type: Schema.Types.ObjectId, ref: "User", required: true }, fullName: { type: String, required: true } },
  createdAt: { type: Date, default: Date.now },
  editedBy: { id: { type: Schema.Types.ObjectId, ref: "User" }, fullName: { type: String } },
  editedAt: { type: Date },
  editHistory: { type: [auditSchema], default: [] }
}, { timestamps: false, collection: "stackcards" });
schema.index({ financialYear: 1, binNoNormalized: 1, materialCodeNormalized: 1, categoryNormalized: 1 }, { unique: true });
schema.index({ financialYear: 1, plantCode: 1, binNo: 1, materialId: 1, category: 1 }, { unique: true });
schema.index({ plantCode: 1, binPrefix: 1, binSequence: 1, materialId: 1, category: 1 });
export const StackCard: Model<StackCardRecord> = (mongoose.models.StackCard as Model<StackCardRecord> | undefined) || mongoose.model<StackCardRecord>("StackCard", schema);
