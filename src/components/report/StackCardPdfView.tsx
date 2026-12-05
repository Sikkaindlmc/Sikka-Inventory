"use client";
import { useRef } from "react";
import { PDFDownloadLink, PDFViewer } from "@react-pdf/renderer";
import StackCardDocument from "@/components/report/StackCardDocument";
import { StackCardData } from "@/types";
import { stackCardFileName } from "@/lib/stackCardFileName";
import { useI18n } from "@/i18n";

export default function StackCardPdfView({ data }: { data: StackCardData[] }) {
  const { t } = useI18n();
  const viewer = useRef<HTMLIFrameElement>(null);
  const document = <StackCardDocument data={data}/>;
  const firstCard = data[0];
  const fileName = firstCard
    ? stackCardFileName(firstCard.stackCard.plantCode, firstCard.stackCard.binNo, firstCard.material.materialCode)
    : "StackCard.pdf";
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex shrink-0 flex-wrap gap-2 border-b border-line px-3 py-2 sm:px-5">
      <PDFDownloadLink document={document} fileName={fileName} className="flex min-h-10 items-center justify-center rounded-lg bg-forest px-4 text-xs font-semibold text-white">
        {({ loading, error }) => loading ? t("Preparing PDF…") : error ? t("PDF unavailable") : t("Download PDF")}
      </PDFDownloadLink>
      <button type="button" onClick={() => { const frame = viewer.current?.contentWindow; frame?.focus(); frame?.print(); }} className="min-h-10 rounded-lg border border-line px-4 text-xs font-semibold">{t("Print")}</button>
    </div>
    <div className="min-h-0 flex-1 bg-slate-100 p-1 sm:p-4">
      <PDFViewer innerRef={viewer} showToolbar={false} style={{ width: "100%", height: "100%", border: 0 }}>
        {document}
      </PDFViewer>
    </div>
  </div>;
}
