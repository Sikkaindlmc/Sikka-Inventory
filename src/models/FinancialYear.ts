import mongoose, { Model, Schema } from "mongoose";

export type FinancialYearRecord = {
  financialYear: string;
  startDate: Date;
  endDate: Date;
  status: "Active" | "Closed";
  createdAt: Date;
  processedAt?: Date;
};

const schema = new Schema<FinancialYearRecord>({
  financialYear: { type: String, required: true, uppercase: true, trim: true, unique: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: { type: String, enum: ["Active", "Closed"], default: "Active" },
  createdAt: { type: Date, default: Date.now },
  processedAt: { type: Date }
}, { timestamps: false, collection: "financial_years" });

export const FinancialYear: Model<FinancialYearRecord> =
  (mongoose.models.FinancialYear as Model<FinancialYearRecord> | undefined) ||
  mongoose.model<FinancialYearRecord>("FinancialYear", schema);
