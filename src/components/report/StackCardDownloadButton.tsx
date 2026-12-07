"use client";
import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { downloadFileFromUrl } from "@/lib/nativeDownloads";
import { stackCardFileName } from "@/lib/stackCardFileName";

type Props = { plantCode: string; binNo: string; materialId: string; materialCode: string; category?: string; disabled?: boolean };

export default function StackCardDownloadButton({ plantCode, binNo, materialId, materialCode, category = "Stack Card", disabled = false }: Props) {
  const [downloading, setDownloading] = useState(false);

  async function download() {
    setDownloading(true);
    try {
      const query = new URLSearchParams({ plantCode, binNo, materialId });
      const fileName = stackCardFileName(binNo, materialCode, category);
      await downloadFileFromUrl(`/api/reports/stack-card/pdf?${query.toString()}`, fileName, "application/pdf");
    } catch (error) {
      console.error("[stack-card-pdf] Download failed:", error);
      const reason = error instanceof Error ? error.message : "Unknown error.";
      toast.error(`PDF download failed: ${reason}`);
    } finally {
      setDownloading(false);
    }
  }

  return <div>
    <button type="button" onClick={download} disabled={disabled || downloading} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink shadow-sm transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
      {downloading ? <Loader2 size={16} className="animate-spin"/> : <Download size={16}/>}
      {downloading ? "Generating PDF…" : "Download"}
    </button>
  </div>;
}
