"use client";
import { useI18n } from "@/i18n";
export default function ForbiddenPage() {
  const { t } = useI18n();
  return <main className="grid min-h-screen place-items-center bg-canvas p-6 text-center"><div><p className="text-sm font-bold uppercase tracking-widest text-forest">{t("Access restricted")}</p><h1 className="mt-3 text-3xl font-semibold">{t("You don’t have access to this page.")}</h1><a href="/dashboard" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-forest px-5 text-sm font-semibold text-white">{t("Return to dashboard")}</a></div></main>;
}
