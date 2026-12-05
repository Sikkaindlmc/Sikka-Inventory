"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import Modal from "@/components/common/Modal";
import Field, { inputClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
export default function TypeToDeleteDialog({ id, name, onClose, onDeleted }: { id: string; name: string; onClose: () => void; onDeleted: () => void }) {
  const [confirmation, setConfirmation] = useState(""); const [busy, setBusy] = useState(false);
  const { t } = useI18n();
  async function remove() {
    if (confirmation !== "DELETE") return;
    setBusy(true);
    try { await api(`/api/users/${id}`, "DELETE", { confirmation }); toast.success(t("User deleted.")); onDeleted(); }
    catch (error) { toast.error(error instanceof Error ? error.message : t("Could not delete user.")); }
    finally { setBusy(false); }
  }
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button onClick={remove} disabled={confirmation !== "DELETE" || busy} className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-40">{busy ? t("Deleting…") : t("Delete user")}</button></div>;
  return <Modal title="Delete sub-user" subtitle="This action immediately removes the account's access." onClose={onClose} footer={footer}><div className="mb-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm leading-6 text-red-800"><b>{t("Warning")}:</b> {t("You are deleting")} {name}. {t("This cannot be undone. Type")} <b>DELETE</b> {t("below to confirm.")}</div><Field label="Type DELETE to confirm"><input autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} className={inputClass} placeholder="DELETE"/></Field></Modal>;
}
