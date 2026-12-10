import mongoose, { Model, Schema } from "mongoose";
export type UserRecord = {
  fullName: string; username: string; passwordHash: string; role: "admin" | "sub-user";
  accessPages: string[]; accessPlants: string[]; categoryPermissions: string[]; active: boolean; authVersion: number;
  language: "en" | "hi"; profilePhotoData?: Buffer; profilePhotoContentType?: string;
  profilePhotoUpdatedAt?: Date;
};
const schema = new Schema<UserRecord>({
  fullName: { type: String, required: true, trim: true },
  username: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["admin", "sub-user"], default: "sub-user" },
  authVersion: { type: Number, default: 0 },
  accessPages: { type: [String], default: [] }, accessPlants: { type: [{ type: String, uppercase: true }], default: [] },
  categoryPermissions: { type: [String], enum: ["view", "add", "edit", "delete"], default: [] },
  active: { type: Boolean, default: true },
  language: { type: String, enum: ["en", "hi"], default: "en" },
  profilePhotoData: { type: Buffer, select: false },
  profilePhotoContentType: { type: String, select: false },
  profilePhotoUpdatedAt: { type: Date }
}, { timestamps: true, collection: "users" });
schema.index({ username: 1 }, { unique: true });
export const User: Model<UserRecord> = (mongoose.models.User as Model<UserRecord> | undefined) || mongoose.model<UserRecord>("User", schema);
