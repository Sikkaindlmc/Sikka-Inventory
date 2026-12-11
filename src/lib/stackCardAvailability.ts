import mongoose from "mongoose";
import { Transaction } from "@/models/Transaction";
import { stockAvailabilityMatch, stockBalanceAccumulators } from "@/lib/stockAggregation";
import { quantityKg } from "@/lib/weightCalc";

type AvailabilityResult = {
  available: number;
  availableWeightKg: number;
};

export async function getStackCardAvailability(
  stackCardId: mongoose.Types.ObjectId,
  plantFilter: Record<string, unknown>,
  qtyType: string,
  packWeightKg: number,
  asOf?: Date,
  session?: mongoose.ClientSession
): Promise<AvailabilityResult> {
  const aggregation = Transaction.aggregate([
    { $match: stockAvailabilityMatch(stackCardId, plantFilter, asOf) },
    { $group: { _id: null, ...stockBalanceAccumulators() } }
  ]);
  if (session) aggregation.session(session);
  const [result] = await aggregation;
  const available = result?.balance || 0;
  let availableWeightKg = result
    ? quantityKg(result.weightBalanceQty || 0, qtyType, packWeightKg) + (result.explicitWeightKg || 0)
    : 0;
  if (available > 0 && availableWeightKg <= 0) {
    availableWeightKg = quantityKg(available, qtyType, packWeightKg);
  }
  return { available, availableWeightKg };
}
