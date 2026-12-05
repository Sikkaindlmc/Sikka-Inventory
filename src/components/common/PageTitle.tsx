import { ReactNode } from "react";
import { useI18n } from "@/i18n";

export default function PageTitle({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  const { t } = useI18n();
  return <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
    <div>{eyebrow && <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[.18em] text-forest">{t(eyebrow)}</p>}<h1 className="text-[25px] font-semibold tracking-tight sm:text-[30px]">{t(title)}</h1>{description && <p className="mt-1.5 text-sm text-slate-500">{t(description)}</p>}</div>
    {action}
  </div>;
}
