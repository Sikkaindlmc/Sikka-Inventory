"use client";

import { ReactNode } from "react";
import { useI18n } from "@/i18n";
export const inputClass = "h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-forest";
export const selectClass = `${inputClass} pr-8`;
export default function Field({ label, children, required = false }: { label: string; children: ReactNode; required?: boolean }) {
  const { t } = useI18n();
  return <label className="block text-xs font-semibold text-slate-600">{t(label)}{required && <span className="ml-1 text-red-500">*</span>}<div className="mt-1.5">{children}</div></label>;
}
