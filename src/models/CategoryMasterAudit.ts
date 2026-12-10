import mongoose, { Model, Schema } from "mongoose";
import type { CategoryMasterActor } from "@/models/CategoryMaster";

export type CategoryMasterAuditRecord = {
  categoryId: mongoose.Types.ObjectId;
  plantId: mongoose.Types.ObjectId;
  plantCode: string;
  categoryName: string;
  deletedBy: CategoryMasterActor;
  deletedAt: Date;
};

const schema = new Schema<CategoryMasterAuditRecord>({
  categoryId: { type: Schema.Types.ObjectId, required: true },
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true },
  plantCode: { type: String, required: true, uppercase: true, trim: true },
  categoryName: { type: String, required: true, uppercase: true, trim: true },
  deletedBy: {
    id: { type: Schema.Types.ObjectId, ref: "User", required: true },
    fullName: { type: String, required: true }
  },
  deletedAt: { type: Date, required: true }
}, { timestamps: false, collection: "plant_category_audits" });

schema.index({ categoryId: 1, deletedAt: -1 });
schema.index({ plantCode: 1, deletedAt: -1 });

export const CategoryMasterAudit: Model<CategoryMasterAuditRecord> =
  (mongoose.models.CategoryMasterAudit as Model<CategoryMasterAuditRecord> | undefined) ||
  mongoose.model<CategoryMasterAuditRecord>("CategoryMasterAudit", schema);
