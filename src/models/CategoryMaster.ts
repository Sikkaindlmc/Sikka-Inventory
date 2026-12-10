import mongoose, { Model, Schema } from "mongoose";

export type CategoryMasterActor = { id: mongoose.Types.ObjectId; fullName: string };
export type CategoryMasterRecord = {
  plantId: mongoose.Types.ObjectId;
  categoryName: string;
  normalizedCategoryName: string;
  historicalNames: string[];
  status: "Active" | "Inactive";
  createdBy: CategoryMasterActor;
  updatedBy?: CategoryMasterActor;
  deletedBy?: CategoryMasterActor;
  deletedAt?: Date;
};

const actorSchema = new Schema<CategoryMasterActor>({
  id: { type: Schema.Types.ObjectId, ref: "User", required: true },
  fullName: { type: String, required: true }
}, { _id: false });

const schema = new Schema<CategoryMasterRecord>({
  plantId: { type: Schema.Types.ObjectId, ref: "Plant", required: true },
  categoryName: { type: String, required: true, uppercase: true, trim: true, maxlength: 80 },
  normalizedCategoryName: { type: String, required: true, trim: true },
  historicalNames: { type: [{ type: String, uppercase: true }], default: [] },
  status: { type: String, enum: ["Active", "Inactive"], default: "Active", required: true },
  createdBy: { type: actorSchema, required: true },
  updatedBy: { type: actorSchema },
  deletedBy: { type: actorSchema },
  deletedAt: { type: Date }
}, { timestamps: true, collection: "plant_categories" });

schema.index({ plantId: 1, normalizedCategoryName: 1 }, { unique: true });
schema.index({ plantId: 1, createdAt: -1 });
schema.index({ status: 1 });

export const CategoryMaster: Model<CategoryMasterRecord> =
  (mongoose.models.CategoryMaster as Model<CategoryMasterRecord> | undefined) ||
  mongoose.model<CategoryMasterRecord>("CategoryMaster", schema);
