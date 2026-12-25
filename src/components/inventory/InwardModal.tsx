"use client";
import { StockOptions, User } from "@/types";
import TransactionEntry from "@/components/inventory/TransactionEntry";
export default function InwardModal({ user, options, financialYear, onClose, onSaved }: { user: User; options?: StockOptions; financialYear: string; onClose: () => void; onSaved: () => void }) {
  return <TransactionEntry type="INWARD" user={user} options={options} financialYear={financialYear} onClose={onClose} onSaved={onSaved}/>;
}
