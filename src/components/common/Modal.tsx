"use client";
import { ReactNode } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/i18n";
export default function Modal({ title, subtitle, onClose, children, footer, wide = false }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const { t } = useI18n();
  return <div className="no-print fixed inset-0 z-[60] flex items-end justify-center bg-[#10231b]/45 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:items-center sm:p-5" onMouseDown={onClose}>
    <div onMouseDown={event => event.stopPropagation()} className={`flex max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full flex-col overflow-hidden rounded-t-[22px] bg-white shadow-2xl sm:max-h-[92dvh] sm:rounded-2xl ${wide ? "sm:max-w-4xl" : "sm:max-w-xl"}`}>
      <div className="flex items-start justify-between border-b border-line px-5 py-4 sm:px-6"><div><h2 className="text-lg font-semibold">{t(title)}</h2>{subtitle && <p className="mt-1 text-xs text-slate-500">{t(subtitle)}</p>}</div><button onClick={onClose} aria-label={t("Close")} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-canvas"><X size={19}/></button></div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
      {footer && <div className="safe-bottom border-t border-line bg-white px-5 py-3 sm:px-6">{footer}</div>}
    </div>
  </div>;
}
