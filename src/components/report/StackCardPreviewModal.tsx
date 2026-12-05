"use client";
import dynamic from "next/dynamic";
import useSWR from "swr";
import { fetcher } from "@/lib/client";
import { StackCardData } from "@/types";
import Loader from "@/components/common/Loader";
import { useI18n } from "@/i18n";

const StackCardPdfView = dynamic(() => import("@/components/report/StackCardPdfView"), {
  ssr: false,
  loading: () => <div className="flex min-h-0 flex-1 items-center justify-center"><Loader/></div>
});

type PreviewData = StackCardData | { items: StackCardData[] };
type Props = {
  stackCardId?: string;
  plantCode?: string;
  binNo?: string;
  materialId?: string;
  purpose?: "reports";
  onClose: () => void;
};

export default function StackCardPreviewModal({ stackCardId, plantCode, binNo, materialId, purpose, onClose }: Props) {
  const { t } = useI18n();
  const key = stackCardId
    ? `/api/stack-cards/${encodeURIComponent(stackCardId)}${purpose ? `?purpose=${purpose}` : ""}`
    : plantCode && binNo && materialId
      ? `/api/reports/stack-card?plantCode=${encodeURIComponent(plantCode)}&binNo=${encodeURIComponent(binNo)}&materialId=${encodeURIComponent(materialId)}`
      : null;
  const { data, error, isLoading } = useSWR<PreviewData>(key, fetcher);
  const cards = data ? ("items" in data ? data.items : [data]) : [];
  const firstCard = cards[0];
  return <div className="no-print fixed inset-0 z-[70] bg-white sm:bg-[#10231b]/45 sm:p-5" role="dialog" aria-modal="true" aria-label={t("Stack Card preview")}>
    <section className="mx-auto flex h-[100dvh] w-full flex-col overflow-hidden bg-white sm:h-[94vh] sm:max-w-6xl sm:rounded-2xl sm:shadow-2xl">
      <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 sm:px-5">
        <div><h2 className="text-sm font-bold">{t("Stack Card Preview")}</h2>{firstCard && <p className="mt-1 text-[10px] text-slate-500">{firstCard.stackCard.binNo} · {cards.map(card => card.stackCard.category).join(", ")}</p>}</div>
        <button type="button" onClick={onClose} className="min-h-10 rounded-lg border border-line px-4 text-xs font-semibold">{t("Close")}</button>
      </header>
      {error ? <div role="alert" className="p-5 text-sm text-red-600">{error.message}</div>
        : isLoading || !data ? <div className="flex min-h-0 flex-1 items-center justify-center"><Loader/></div>
          : !cards.length ? <div role="status" className="p-5 text-sm text-slate-600">{t("No matching Stack Cards found.")}</div>
            : <>
              {cards.some(card => !(card.material.packWeight > 0)) && <div role="status" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 sm:px-5">{t("Pack Weight (KG) is not set for this material. Weight MT cannot be calculated; update it in Material Master.")}</div>}
              <StackCardPdfView data={cards}/>
            </>}
    </section>
  </div>;
}
