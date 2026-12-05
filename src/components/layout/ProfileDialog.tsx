"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/apiClient";
import { isProfilePhotoMimeType, isProfilePhotoSizeAllowed } from "@/lib/profileImage";
import { useI18n } from "@/i18n";
import { Language } from "@/i18n";
import { User } from "@/types";
import Modal from "@/components/common/Modal";
import UserAvatar from "@/components/layout/UserAvatar";

type ProfileUpdate = { language: Language; profilePhotoUpdatedAt?: string };

export default function ProfileDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const { mutate } = useAuth();
  const { t, language, setLanguage } = useI18n();
  const [selectedLanguage, setSelectedLanguage] = useState<Language>(user.language || language);
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photo) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    if (!selected) return;
    if (!isProfilePhotoSizeAllowed(selected.size) || !isProfilePhotoMimeType(selected.type)) {
      toast.error(t("Image must be under 1 MB (JPG, PNG or WEBP)"));
      event.target.value = "";
      return;
    }
    setPhoto(selected);
    setRemovePhoto(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    const form = new FormData();
    form.set("language", selectedLanguage);
    form.set("removePhoto", String(removePhoto));
    if (photo) form.set("photo", photo);
    try {
      const updated = await apiRequest<ProfileUpdate>("/api/profile", { method: "PATCH", body: form });
      setLanguage(updated.language);
      await mutate();
      toast.success(t("Profile updated."));
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Server error. Please try again later."));
    } finally {
      setSaving(false);
    }
  }

  const avatarUser = previewUrl
    ? { ...user, profilePhotoUpdatedAt: undefined }
    : user;
  return <Modal title={t("My Profile")} subtitle={t("My Profile settings")} onClose={onClose}>
    <form onSubmit={save} className="space-y-5">
      <div className="flex items-center gap-4">
        {previewUrl
          ? <img src={previewUrl} alt={t("Profile photo")} className="h-20 w-20 rounded-full object-cover"/>
          : removePhoto
            ? <span className="grid h-20 w-20 place-items-center rounded-full bg-mint text-2xl font-bold text-forest">{user.fullName.slice(0, 1).toUpperCase()}</span>
            : <UserAvatar user={avatarUser} className="h-20 w-20 text-2xl"/>}
        <div className="flex flex-wrap gap-2">
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="hidden" onChange={choosePhoto}/>
          <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm font-semibold" onClick={() => fileInput.current?.click()}>{t("Upload / Change photo")}</button>
          <button type="button" disabled={!user.profilePhotoUpdatedAt && !photo} className="rounded-lg border border-line px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40" onClick={() => { setPhoto(null); setRemovePhoto(true); if (fileInput.current) fileInput.current.value = ""; }}>{t("Remove photo")}</button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-xs font-semibold text-slate-600">{t("Name")}<input value={user.fullName} readOnly className="mt-1.5 h-11 w-full rounded-xl border border-line bg-slate-50 px-3 text-sm text-slate-500"/></label>
        <label className="block text-xs font-semibold text-slate-600">{t("Role")}<input value={t(user.role === "admin" ? "Admin" : "Sub-user")} readOnly className="mt-1.5 h-11 w-full rounded-xl border border-line bg-slate-50 px-3 text-sm text-slate-500"/></label>
        <label className="block text-xs font-semibold text-slate-600">{t("Username")}<input value={user.username} readOnly className="mt-1.5 h-11 w-full rounded-xl border border-line bg-slate-50 px-3 text-sm text-slate-500"/></label>
        <label className="block text-xs font-semibold text-slate-600">{t("Language")}<select value={selectedLanguage} onChange={event => setSelectedLanguage(event.target.value as Language)} className="mt-1.5 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm">
          <option value="en">{t("English")}</option><option value="hi">{t("हिन्दी (Hindi)")}</option>
        </select></label>
      </div>
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" disabled={saving} onClick={onClose} className="h-10 rounded-xl border border-line px-4 text-sm font-semibold">{t("Cancel")}</button>
        <button type="submit" disabled={saving} className="h-10 rounded-xl bg-forest px-4 text-sm font-semibold text-white disabled:opacity-60">{saving ? t("Saving…") : t("Save")}</button>
      </div>
    </form>
  </Modal>;
}
