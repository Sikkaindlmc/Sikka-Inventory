"use client";

import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { formatStackCardPageSerial, splitStackCardRows, STACK_CARD_ROWS_PER_PAGE } from "@/lib/stackCardLayout";
import { buildStackCardDisplayRows, STACK_CARD_COLUMNS } from "@/lib/stackCardDisplayRows";
import { stackCardFileName } from "@/lib/stackCardFileName";
import { downloadFileFromUrl, printCurrentPage, usesWebShareForFiles } from "@/lib/nativeDownloads";
import { StackCardData } from "@/types";
import { useI18n } from "@/i18n";

type Props = { data: StackCardData[]; downloadUrl: string; onClose: () => void };

function MetaCell({ label, value, className = "" }: { label?: string; value: React.ReactNode; className?: string }) {
  return <div className={`stack-card-meta-cell ${className}`}>
    {label && <span className="stack-card-meta-label">{label}</span>}
    <span className="stack-card-meta-value">{value}</span>
  </div>;
}

export default function StackCardHtmlPreview({ data, downloadUrl, onClose }: Props) {
  const { t } = useI18n();
  const [downloading, setDownloading] = useState(false);

  async function downloadPdf(): Promise<boolean> {
    if (downloading) return false;
    setDownloading(true);
    try {
      const firstCard = data[0];
      const fileName = firstCard
        ? stackCardFileName(firstCard.stackCard.plantCode, firstCard.stackCard.binNo, firstCard.material.materialCode)
        : "StackCard.pdf";
      await downloadFileFromUrl(downloadUrl, fileName, "application/pdf");
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PDF download failed. Please try again.");
      return false;
    } finally {
      setDownloading(false);
    }
  }

  function printOrDownload() {
    if (Capacitor.isNativePlatform()) {
      void printCurrentPage("Stack Card").catch(error =>
        toast.error(error instanceof Error ? error.message : "Unable to open the print dialog.")
      );
      return;
    }
    if (usesWebShareForFiles()) {
      void downloadPdf().then(saved => {
        if (saved) toast.message("Choose Print or Save to Files in the share sheet.");
      });
      return;
    }
    window.print();
  }

  const pages = data.flatMap(card => {
    const rows = buildStackCardDisplayRows(card.rows, card.material.qtyType, card.material.packWeight);
    return splitStackCardRows(rows, STACK_CARD_ROWS_PER_PAGE).map(pageRows => ({ card, pageRows }));
  });

  return <div className="stack-card-preview">
    <header className="stack-card-preview-toolbar no-print">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-bold">{t("Stack Card Preview")}</h2>
        <p className="mt-1 truncate text-[10px] text-slate-500">{data.map(card => `${card.stackCard.plantCode} · ${card.stackCard.binNo}`).join(" | ")}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-line px-3 text-xs font-semibold">{t("Close")}</button>
        <button type="button" disabled={downloading} onClick={() => void downloadPdf()} className="flex min-h-11 items-center gap-1.5 rounded-lg bg-forest px-3 text-xs font-semibold text-white disabled:opacity-60">
          <Download size={15}/>{downloading ? t("Preparing PDF…") : t("Download PDF")}
        </button>
        <button type="button" onClick={printOrDownload} className="flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold">
          <Printer size={15}/>{t("Print")}
        </button>
      </div>
    </header>
    <div className="stack-card-preview-scroll" aria-label={t("Stack Card preview pages")}>
      {pages.map(({ card, pageRows }, pageIndex) => <article className="stack-card-sheet" key={`${card.stackCard._id}-${pageIndex}`}>
          <div className="stack-card-meta-grid stack-card-meta-first">
            <MetaCell value={<div className="flex items-center justify-center gap-1"><img src={card.plant.companyLogo || "/logo.jpg"} alt="" className="h-4 w-4 object-contain"/><span className="font-bold underline">Stack Card</span></div>} className="stack-card-meta-company"/>
            <MetaCell label="Company Name" value=""/>
            <MetaCell value={`${card.plant.companyName} C/o SIKKA INDUSTRIES & LOGISTOCS`} className="stack-card-meta-company"/>
            <MetaCell label="Plant" value=""/>
            <MetaCell value={card.stackCard.plantCode} className="stack-card-meta-company"/>
          </div>
          <div className="stack-card-meta-grid stack-card-meta-second">
            <MetaCell label="Address" value=""/>
            <MetaCell value={card.plant.plantAddress} className="stack-card-meta-company"/>
            <MetaCell label="BIN No." value=""/>
            <MetaCell value={card.stackCard.binNo} className="stack-card-meta-company"/>
          </div>
          <div className="stack-card-meta-grid stack-card-meta-third">
            <MetaCell label="Material code" value=""/>
            <MetaCell value={card.material.materialCode}/>
            <MetaCell label="Material Name" value=""/>
            <MetaCell value={card.material.materialName}/>
            <MetaCell label="Category" value=""/>
            <MetaCell value={card.stackCard.category}/>
          </div>
          <table className="stack-card-ledger">
            <colgroup>{STACK_CARD_COLUMNS.map(column => <col key={column.title} style={{ width: column.width }}/>)}</colgroup>
            <thead><tr>{STACK_CARD_COLUMNS.map(column => <th key={column.title}>{column.title}</th>)}</tr></thead>
            <tbody>
              {Array.from({ length: STACK_CARD_ROWS_PER_PAGE }, (_, rowIndex) => {
                const row = pageRows[rowIndex];
                const tx = row?.tx;
                const values = row ? [
                  row.date, row.transitType, row.opening, row.inward, row.outward,
                  tx.truckNo, row.documentNo, row.balance, row.weightMT, tx.createdBy.fullName
                ] : Array.from({ length: STACK_CARD_COLUMNS.length }, () => "");
                return <tr key={tx?._id ?? `${pageIndex}-${rowIndex}`} className={tx?.isDeleted ? "stack-card-preview-row-deleted" : undefined}>
                  {values.map((value, index) => <td key={STACK_CARD_COLUMNS[index].title}>
                    {value && <span
                      className={index === 1 || index === 6 ? "stack-card-ledger-multiline" : undefined}
                      style={index === 1 || index === 6 ? { fontSize: `${Math.min(0.82, 2.2 / value.split("\n").length)}cqw` } : undefined}
                    >{value}</span>}
                    {index === 1 && tx?.isDeleted && <small className="stack-card-deleted-note">Deleted</small>}
                  </td>)}
                </tr>;
              })}
            </tbody>
          </table>
          <footer className="stack-card-preview-footer">
            <span>This Stack Card digitally generated consider as Original</span>
            <span>{formatStackCardPageSerial(pageIndex + 1, pages.length)}</span>
          </footer>
        </article>)}
    </div>
  </div>;
}
