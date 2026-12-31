import mongoose, { Model, Schema } from "mongoose";
export type TransactionRecord = {
  financialYear: string;
  supervisorName: string;
  type: "OPENING" | "INWARD" | "OUTWARD"; stackCardId: mongoose.Types.ObjectId; plantCode: string; binNo: string;
  binPrefix: string; binSequence: number; materialId: mongoose.Types.ObjectId;
  category: string; qty: number; balanceQtyDelta?: number; weightKg?: number;
  conversionMaterialId?: mongoose.Types.ObjectId; conversionCategory?: string; conversionQty?: number; conversionBinNo?: string;
  conversionOutwardId?: mongoose.Types.ObjectId;
  shortageKg?: number; transferOutwardId?: mongoose.Types.ObjectId;
  transferMoveQty?: number;
  transferVehicleNo?: string; transferDocumentNo?: string;
  transferDestinationStackCardId?: mongoose.Types.ObjectId;
  transferInitialAllocations?: { stackCardId: mongoose.Types.ObjectId; qty: number }[];
  transitType?: string; truckNo: string; documentNo: string; remarks: string; dateTime: Date;
  createdBy: { userId: mongoose.Types.ObjectId; fullName: string }; createdAt: Date;
  isDeleted: boolean; deletedBy?: { id: mongoose.Types.ObjectId; fullName: string }; deletedAt?: Date;
  deleteReason?: string; editedBy?: { id: mongoose.Types.ObjectId; fullName: string }; editedAt?: Date;
  editHistory: {
    editedBy?: { id?: mongoose.Types.ObjectId; fullName?: string; userId?: string; name?: string; username?: string; role?: string };
    editedAt?: Date;
    previousValues?: Record<string, unknown>;
    newValues?: Record<string, unknown>;
  }[];
};
const auditSchema = new Schema({
  editedBy: { type: Schema.Types.Mixed },
  editedAt: { type: Date },
  previousValues: { type: Schema.Types.Mixed },
  newValues: { type: Schema.Types.Mixed }
}, { _id: false });
const schema = new Schema<TransactionRecord>({
  financialYear: { type: String, required: true, uppercase: true, trim: true, default: "2026-27", index: true },
  supervisorName: { type: String, trim: true, default: "" },
  type: { type: String, enum: ["OPENING", "INWARD", "OUTWARD"], required: true },
  stackCardId: { type: Schema.Types.ObjectId, ref: "StackCard", required: true, index: true },
  plantCode: { type: String, required: true, uppercase: true },
  binNo: { type: String, required: true, uppercase: true },
  binPrefix: { type: String, required: true, uppercase: true },
  binSequence: { type: Number, required: true, min: 0 },
  materialId: { type: Schema.Types.ObjectId, ref: "Material", required: true },
  category: { type: String, required: true, uppercase: true }, qty: { type: Number, required: true, min: 0 },
  balanceQtyDelta: { type: Number, min: 0 },
  weightKg: { type: Number, min: 0 },
  conversionMaterialId: { type: Schema.Types.ObjectId, ref: "Material" },
  conversionCategory: { type: String, uppercase: true, trim: true },
  conversionQty: { type: Number, min: 0 },
  conversionBinNo: { type: String, uppercase: true, trim: true },
  conversionOutwardId: { type: Schema.Types.ObjectId, ref: "Transaction", index: true },
  shortageKg: { type: Number, min: 0 },
  transferOutwardId: { type: Schema.Types.ObjectId, ref: "Transaction", index: true },
  transferMoveQty: { type: Number, min: 0 },
  transferVehicleNo: { type: String, uppercase: true, default: "" },
  transferDocumentNo: { type: String, default: "" },
  transferDestinationStackCardId: { type: Schema.Types.ObjectId, ref: "StackCard", index: true },
  transferInitialAllocations: {
    type: [{
      stackCardId: { type: Schema.Types.ObjectId, ref: "StackCard", required: true },
      qty: { type: Number, required: true, min: 0 }
    }],
    default: undefined
  },
  transitType: { type: String, uppercase: true, trim: true },
  truckNo: { type: String, uppercase: true, default: "" }, documentNo: { type: String, default: "" },
  remarks: { type: String, uppercase: true, default: "" },
  dateTime: { type: Date, required: true },
  createdBy: { userId: { type: Schema.Types.ObjectId, ref: "User", required: true }, fullName: { type: String, required: true } },
  createdAt: { type: Date, default: Date.now },
  isDeleted: { type: Boolean, default: false, index: true },
  deletedBy: { id: { type: Schema.Types.ObjectId, ref: "User" }, fullName: { type: String } },
  deletedAt: { type: Date }, deleteReason: { type: String, uppercase: true, default: "" },
  editedBy: { id: { type: Schema.Types.ObjectId, ref: "User" }, fullName: { type: String } },
  editedAt: { type: Date }, editHistory: { type: [auditSchema], default: [] }
}, { timestamps: false, collection: "transactions" });
schema.index({ plantCode: 1, binPrefix: 1, binSequence: 1, stackCardId: 1, dateTime: 1, _id: 1 });
schema.index({ plantCode: 1, dateTime: 1 });
schema.index({ plantCode: 1 });
schema.index({ binNo: 1 });
schema.index({ materialId: 1 });
schema.index({ dateTime: 1 });
schema.index({ transferOutwardId: 1, type: 1, isDeleted: 1 });
export const Transaction: Model<TransactionRecord> = (mongoose.models.Transaction as Model<TransactionRecord> | undefined) || mongoose.model<TransactionRecord>("Transaction", schema);
const lockSchema = new Schema({ _id: { type: String }, version: { type: Number, default: 0 } }, { versionKey: false, collection: "stock_locks" });
type StockLockRecord = { _id: string; version: number };
export const StockLock: Model<StockLockRecord> = (mongoose.models.StockLock as Model<StockLockRecord> | undefined) || mongoose.model<StockLockRecord>("StockLock", lockSchema);
