"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Capacitor } from "@capacitor/core";
import { fetcher } from "@/lib/client";
import { StackCardData } from "@/types";
import Loader from "@/components/common/Loader";
import { useI18n } from "@/i18n";
import { isAndroidWebView, setNativeZoomEnabled } from "@/lib/nativeDownloads";

const StackCardHtmlPreview = dynamic(() => import("@/components/report/StackCardHtmlPreview"), {
  ssr: false,
  loading: () => <div className="flex min-h-0 flex-1 items-center justify-center"><Loader/></div>
});

type PaginatedStackCardData = StackCardData & {
  rowCount: number;
  openingBalanceBeforePage: number;
  page: number;
  pages: number;
};
type PreviewData = StackCardData | PaginatedStackCardData | { items: StackCardData[] };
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
  const [page, setPage] = useState(1);
  const isNative = Capacitor.isNativePlatform() || isAndroidWebView();
  const detailQuery = new URLSearchParams({
    ...(isNative ? { page: String(page), limit: "20" } : {}),
    ...(purpose ? { purpose } : {})
  });
  const detailQueryString = detailQuery.toString();
  const key = stackCardId
    ? `/api/stack-cards/${encodeURIComponent(stackCardId)}${detailQueryString ? `?${detailQueryString}` : ""}`
    : plantCode && binNo && materialId
      ? `/api/reports/stack-card?plantCode=${encodeURIComponent(plantCode)}&binNo=${encodeURIComponent(binNo)}&materialId=${encodeURIComponent(materialId)}`
      : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR<PreviewData>(key, fetcher, { shouldRetryOnError: false });
  const cards = data ? ("items" in data ? data.items : [data]) : [];
  const pagination = data && "rowCount" in data
    ? {
      page: data.page,
      pages: data.pages,
      openingBalanceBeforePage: data.openingBalanceBeforePage,
      onPageChange: setPage
    }
    : undefined;
  useEffect(() => {
    if (isNative && data && "rowCount" in data && page > Math.max(1, data.pages)) {
      setPage(Math.max(1, data.pages));
    }
  }, [data, isNative, page]);
  useEffect(() => {
    setNativeZoomEnabled(true);
    return () => setNativeZoomEnabled(false);
  }, []);
  if (!key) {
    return <div className="stack-card-preview-modal fixed inset-0 z-[70] bg-white pt-[env(safe-area-inset-top)]" role="dialog" aria-modal="true" aria-label={t("Stack Card preview")}>
      <section className="stack-card-preview-frame flex h-[100dvh] flex-col bg-white">
        <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-bold">{t("Stack Card Preview")}</h2>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-line px-4 text-xs font-semibold">{t("Close")}</button>
        </header>
        <p role="alert" className="p-5 text-sm text-red-700">{t("Stack Card details are missing.")}</p>
      </section>
    </div>;
  }
  return <div className="stack-card-preview-modal fixed inset-0 z-[70] bg-white pt-[env(safe-area-inset-top)] sm:bg-[#10231b]/45 sm:p-5" role="dialog" aria-modal="true" aria-label={t("Stack Card preview")}>
    <section className="stack-card-preview-frame mx-auto flex h-[100dvh] w-full flex-col overflow-hidden bg-white sm:h-[94vh] sm:max-w-6xl sm:rounded-2xl sm:shadow-2xl">
      {error ? <>
        <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-sm font-bold">{t("Stack Card Preview")}</h2>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-line px-4 text-xs font-semibold">{t("Close")}</button>
        </header>
        <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center">
          <p className="text-sm font-semibold text-red-700">{t("Unable to load Stack Card preview.")}</p>
          <p className="max-w-lg text-sm text-slate-600">{error.message}</p>
          <button type="button" disabled={isValidating} onClick={() => void mutate()} className="min-h-11 rounded-lg bg-forest px-5 text-sm font-semibold text-white disabled:opacity-60">
            {isValidating ? t("Loading…") : t("Retry")}
          </button>
        </div>
      </> : isLoading || !data ? <>
        <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-sm font-bold">{t("Stack Card Preview")}</h2>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-line px-4 text-xs font-semibold">{t("Close")}</button>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center" role="status"><Loader/><span className="sr-only">{t("Loading…")}</span></div>
      </> : !cards.length ? <>
        <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 sm:px-5">
          <h2 className="text-sm font-bold">{t("Stack Card Preview")}</h2>
          <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-line px-4 text-xs font-semibold">{t("Close")}</button>
        </header>
        <div role="status" className="p-5 text-sm text-slate-600">{t("No matching Stack Cards found.")}</div>
      </> : <>
        {cards.some(card => !(card.material.packWeight > 0)) && <div role="status" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 sm:px-5">{t("Pack Weight (KG) is not set for this material. Weight MT cannot be calculated; update it in Material Master.")}</div>}
        <StackCardHtmlPreview
          data={cards}
          downloadUrl={stackCardId
            ? `/api/stack-cards/${encodeURIComponent(stackCardId)}/pdf?${new URLSearchParams(purpose ? { purpose } : {}).toString()}`
            : `/api/reports/stack-card/pdf?plantCode=${encodeURIComponent(plantCode || "")}&binNo=${encodeURIComponent(binNo || "")}&materialId=${encodeURIComponent(materialId || "")}`}
          pagination={pagination}
          onClose={onClose}
        />
      </>}
    </section>
  </div>;
}
