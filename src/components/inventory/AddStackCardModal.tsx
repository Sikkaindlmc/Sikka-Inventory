"use client";
import { StockOptions, User } from "@/types";
import TransactionEntry from "@/components/inventory/TransactionEntry";
export default function AddStackCardModal({ user, options, financialYear, onClose, onSaved }: { user: User; options?: StockOptions; financialYear: string; onClose: () => void; onSaved: (stackCardId?: string) => void }) {
  return <TransactionEntry type="OPENING" user={user} options={options} financialYear={financialYear} onClose={onClose} onSaved={onSaved}/>;
}
