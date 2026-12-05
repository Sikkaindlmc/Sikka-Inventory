"use client";
import { StockOptions, User } from "@/types";
import TransactionEntry from "@/components/inventory/TransactionEntry";
export default function AddStackCardModal({ user, options, onClose, onSaved }: { user: User; options?: StockOptions; onClose: () => void; onSaved: (stackCardId?: string) => void }) {
  return <TransactionEntry type="OPENING" user={user} options={options} onClose={onClose} onSaved={onSaved}/>;
}
