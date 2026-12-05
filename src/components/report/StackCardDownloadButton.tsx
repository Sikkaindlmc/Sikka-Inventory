"use client";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { pdf } from "@react-pdf/renderer";
import { fetcher } from "@/lib/client";
import { notifyNativeDownload, saveDownload } from "@/lib/nativeDownloads";
import { stackCardFileName } from "@/lib/stackCardFileName";
import StackCardDocument from "@/components/report/StackCardDocument";
import { StackCardData } from "@/types";

type Props = { plantCode: string; binNo: string; materialId: string; disabled?: boolean };

export default function StackCardDownloadButton({ plantCode, binNo, materialId, disabled = false }: Props) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setDownloading(true);
    setError("");
    try {
      const query = new URLSearchParams({ plantCode, binNo, materialId });
      const { items } = await fetcher<{ items: StackCardData[] }>(`/api/reports/stack-card?${query.toString()}`);
      const firstCard = items[0];
      if (!firstCard) throw new Error("No matching Stack Cards found.");
      const blob = await pdf(<StackCardDocument data={items}/>).toBlob();
      const fileName = stackCardFileName(firstCard.stackCard.plantCode, firstCard.stackCard.binNo, firstCard.material.materialCode);
      const saved = await saveDownload(blob, fileName, "application/pdf");
      notifyNativeDownload(saved, "Stack Card");
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "PDF generation failed. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  return <div>
    <button type="button" onClick={download} disabled={disabled || downloading} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
      {downloading ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}
      {downloading ? "Generating PDF…" : "Download"}
    </button>
    {error && <p role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
  </div>;
}
