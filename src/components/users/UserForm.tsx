"use client";
import { FormEvent, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { Plant } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass } from "@/components/common/Field";
import PermissionPicker from "@/components/users/PermissionPicker";
import { useI18n } from "@/i18n";
export type SubUser = { _id: string; fullName: string; username: string; accessPages: string[]; accessPlants: string[]; categoryPermissions?: string[]; active: boolean; createdAt: string };
export default function UserForm({ item, plants, onClose, onSaved }: { item: SubUser | null; plants: Plant[]; onClose: () => void; onSaved: () => void }) {
  const [fullName, setFullName] = useState(item?.fullName || ""); const [username, setUsername] = useState(item?.username || "");
  const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  const [accessPages, setAccessPages] = useState(item?.accessPages || []); const [accessPlants, setAccessPlants] = useState(item?.accessPlants || []);
  const [categoryPermissions, setCategoryPermissions] = useState(item?.categoryPermissions || []);
  const [busy, setBusy] = useState(false); const isNew = !item;
  const { t } = useI18n();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((isNew || password) && password !== confirm) { toast.error(t("Passwords do not match.")); return; }
    if ((isNew || password) && password.length < 12) { toast.error(t("Password must contain at least 12 characters.")); return; }
    if ((!accessPages.length && !categoryPermissions.length) || !accessPlants.length) { toast.error(t("Choose at least one page or category permission, and one plant.")); return; }
    setBusy(true);
    try {
      if (item) await api(`/api/users/${item._id}`, "PATCH", { fullName, accessPages, accessPlants, categoryPermissions, ...(password ? { password } : {}) });
      else await api("/api/users", "POST", { fullName, username, password, accessPages, accessPlants, categoryPermissions });
      toast.success(t(item ? "User permissions updated." : "Sub-user created.")); onSaved();
    } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not save user.")); }
    finally { setBusy(false); }
  }
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="user-form" disabled={busy} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t(item ? "Save changes" : "Create user")}</button></div>;
  return <Modal title={item ? "Edit sub-user" : "Create sub-user"} subtitle={item ? "Update permissions or reset the user's password." : "Set credentials and limit access to assigned plants and pages."} onClose={onClose} footer={footer}>
    <form id="user-form" onSubmit={save} className="space-y-4">
      <Field label="Full Name" required><input required data-uppercase="off" value={fullName} onChange={e => setFullName(e.target.value)} className={inputClass} placeholder={t("Supervisor full name")}/></Field>
      <Field label="Username" required><input required disabled={!isNew} minLength={3} value={username} onChange={e => setUsername(e.target.value)} className={`${inputClass} disabled:bg-slate-50`} placeholder={t("Unique username")}/></Field>
      <div className="grid gap-3 sm:grid-cols-2"><Field label={isNew ? "Password · min 12 characters" : "New password · optional"} required={isNew}><input required={isNew} minLength={12} type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className={inputClass} placeholder={t(isNew ? "Set a strong password" : "Leave blank to keep current")}/></Field><Field label="Confirm Password" required={isNew || Boolean(password)}><input required={isNew || Boolean(password)} type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className={inputClass} placeholder={t("Re-enter password")}/></Field></div>
      <PermissionPicker accessPages={accessPages} accessPlants={accessPlants} categoryPermissions={categoryPermissions} plants={plants} onPages={setAccessPages} onPlants={setAccessPlants} onCategoryPermissions={setCategoryPermissions}/>
    </form>
  </Modal>;
}
