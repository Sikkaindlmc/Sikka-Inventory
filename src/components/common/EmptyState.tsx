import { Package } from "lucide-react";
import { useI18n } from "@/i18n";
export default function EmptyState({ title, note }: { title: string; note: string }) {
  const { t } = useI18n();
  return <div className="flex min-h-[190px] flex-col items-center justify-center px-6 text-center"><span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-slate-400"><Package size={22}/></span><p className="font-semibold">{t(title)}</p><p className="mt-1 max-w-xs text-xs leading-5 text-slate-500">{t(note)}</p></div>;
}
