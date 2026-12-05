"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import Modal from "@/components/common/Modal";
import { useI18n } from "@/i18n";
export default function ConfirmDeleteDialog({ title, description, endpoint, id, onClose, onDeleted }: { title: string; description: string; endpoint: string; id: string; onClose: () => void; onDeleted: (message?: string) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try { const result = await api(endpoint, "DELETE", { id }); toast.success(result.message || "Record deleted."); onDeleted(result.message); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not delete record."); }
    finally { setBusy(false); }
  }
  return <Modal title={title} subtitle={description} onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button disabled={busy} onClick={remove} className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Deleting…") : t("Delete record")}</button></div>}>
    <div className="rounded-xl border border-amber-100 bg-amber-50 p-4 text-sm leading-6 text-amber-900"><b>{t("Warning")}:</b> {t(description)} {t("If this record has been used in transactions, it will be archived instead of permanently deleted.")}</div>
  </Modal>;
}
