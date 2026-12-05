import mongoose, { Model, Schema } from "mongoose";

export type TransactionAuditRecord = {
  transactionId: mongoose.Types.ObjectId;
  stackCardId?: mongoose.Types.ObjectId;
  action: "EDIT" | "DELETE" | "TRANSFER";
  actor: { userId: mongoose.Types.ObjectId; fullName: string };
  occurredAt: Date;
  previousValues: Record<string, unknown>;
  newValues?: Record<string, unknown>;
};

const schema = new Schema<TransactionAuditRecord>({
  transactionId: { type: Schema.Types.ObjectId, required: true },
  stackCardId: { type: Schema.Types.ObjectId, required: false },
  action: { type: String, enum: ["EDIT", "DELETE", "TRANSFER"], required: true },
  actor: {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    fullName: { type: String, required: true }
  },
  occurredAt: { type: Date, required: true },
  previousValues: { type: Schema.Types.Mixed, required: true },
  newValues: { type: Schema.Types.Mixed }
}, { timestamps: false, collection: "transaction_audits" });

schema.index({ transactionId: 1, occurredAt: 1 });
schema.index({ stackCardId: 1, occurredAt: 1 });

export const TransactionAudit: Model<TransactionAuditRecord> =
  (mongoose.models.TransactionAudit as Model<TransactionAuditRecord> | undefined) ||
  mongoose.model<TransactionAuditRecord>("TransactionAudit", schema);
