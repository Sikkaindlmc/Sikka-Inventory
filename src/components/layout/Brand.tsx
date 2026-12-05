"use client";
import { Boxes } from "lucide-react";
import { useI18n } from "@/i18n";
export default function Brand() {
  const { t } = useI18n();
  return <div className="flex h-[68px] items-center gap-3 border-b border-line px-5"><span className="grid h-10 w-10 place-items-center rounded-xl bg-forest text-white"><Boxes size={21}/></span><div><p className="text-sm font-extrabold tracking-[.09em]">SIKKA</p><p className="text-[10px] font-semibold tracking-[.13em] text-slate-400">{t("Inventory")} {t("SYSTEM")}</p></div></div>;
}
