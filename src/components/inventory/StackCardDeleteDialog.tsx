"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { StackCard } from "@/types";
import Modal from "@/components/common/Modal";
import { useI18n } from "@/i18n";

export default function StackCardDeleteDialog({ card, onClose, onDeleted }: { card: StackCard; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await api(`/api/stack-cards/${encodeURIComponent(card._id)}`, "DELETE", {});
      toast.success(t("Stack Card deleted."));
      onDeleted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not delete Stack Card."));
    } finally { setBusy(false); }
  }
  return <Modal title="Delete Stack Card" subtitle={`${card.plantCode} · ${card.binNo} · ${card.category}`} onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
    <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button>
    <button type="button" disabled={busy} onClick={remove} className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Deleting…") : t("Delete Stack Card")}</button>
  </div>}>
    <p className="rounded-xl border border-amber-100 bg-amber-50 p-4 text-sm leading-6 text-amber-900">{t("Only Stack Cards with no transaction history can be deleted. Cards with any linked transactions are preserved to protect inventory history.")}</p>
  </Modal>;
}
