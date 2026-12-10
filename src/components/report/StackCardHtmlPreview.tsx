"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { ChevronLeft, ChevronRight, Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { formatStackCardPageSerial, parseStackCardPageRange, splitStackCardRows, stackCardPageCount, STACK_CARD_ROWS_PER_PAGE } from "@/lib/stackCardLayout";
import { buildStackCardDisplayRows, STACK_CARD_COLUMNS } from "@/lib/stackCardDisplayRows";
import { stackCardFileName } from "@/lib/stackCardFileName";
import { downloadFileFromUrl, isAndroidWebView, usesWebShareForFiles } from "@/lib/nativeDownloads";
import { StackCardData } from "@/types";
import { useI18n } from "@/i18n";

type Props = {
  data: StackCardData[];
  downloadUrl: string;
  pagination?: {
    page: number;
    pages: number;
    openingBalanceBeforePage: number;
    onPageChange: (page: number) => void;
  };
  onClose: () => void;
};

function MetaCell({ label, value, className = "" }: { label?: string; value: React.ReactNode; className?: string }) {
  return <div className={`stack-card-meta-cell ${className}`}>
    {label && <span className="stack-card-meta-label">{label}</span>}
    <span className="stack-card-meta-value">{value}</span>
  </div>;
}

export default function StackCardHtmlPreview({ data, downloadUrl, pagination, onClose }: Props) {
  const { t } = useI18n();
  const [downloading, setDownloading] = useState(false);
  const [optionsAction, setOptionsAction] = useState<"download" | "print" | null>(null);
  const [pageChoice, setPageChoice] = useState<"all" | "current" | "custom">("all");
  const [pageRange, setPageRange] = useState("1");
  const [rangeError, setRangeError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [printPageSelection, setPrintPageSelection] = useState<number[] | null>(null);
  const [pdfFallbackUrl, setPdfFallbackUrl] = useState("");
  const previewScrollRef = useRef<HTMLDivElement>(null);
  const originalTitleRef = useRef<string | null>(null);

  const pages = data.flatMap(card => {
    const rows = buildStackCardDisplayRows(card.rows, pagination?.openingBalanceBeforePage ?? 0);
    return splitStackCardRows(rows, STACK_CARD_ROWS_PER_PAGE).map(pageRows => ({ card, pageRows }));
  });
  const totalPages = pagination?.pages ?? stackCardPageCount(data.map(card =>
    buildStackCardDisplayRows(card.rows, pagination?.openingBalanceBeforePage ?? 0).length
  ));
  const activePage = pagination?.page ?? currentPage;
  const lastPrintPage = printPageSelection?.[printPageSelection.length - 1] ?? totalPages;

  useEffect(() => {
    const restorePrintState = () => {
      if (originalTitleRef.current !== null) {
        document.title = originalTitleRef.current;
        originalTitleRef.current = null;
      }
      setPrintPageSelection(null);
    };
    window.addEventListener("afterprint", restorePrintState);
    return () => {
      window.removeEventListener("afterprint", restorePrintState);
      restorePrintState();
    };
  }, []);

  function getFileName() {
    const card = data[0];
    return card
      ? stackCardFileName(card.stackCard.plantCode, card.stackCard.binNo)
      : "StackCard.pdf";
  }

  function selectedPages() {
    if (pageChoice === "all") return Array.from({ length: totalPages }, (_, index) => index + 1);
    if (pageChoice === "current") return [activePage];
    return parseStackCardPageRange(pageRange, totalPages);
  }

  function urlForPages(selected: number[]) {
    const url = new URL(downloadUrl, window.location.href);
    url.searchParams.set("pages", selected.join(","));
    return `${url.pathname}${url.search}`;
  }

  function showOptions(action: "download" | "print") {
    setPageChoice("all");
    setPageRange("1");
    setRangeError("");
    setOptionsAction(action);
  }

  function updateCurrentPage() {
    if (pagination) return;
    const container = previewScrollRef.current;
    if (!container) return;
    const containerTop = container.getBoundingClientRect().top + 8;
    const sheets = Array.from(container.querySelectorAll<HTMLElement>(".stack-card-sheet"));
    const visibleIndex = sheets.findIndex(sheet => sheet.getBoundingClientRect().bottom > containerTop);
    setCurrentPage(Math.max(1, visibleIndex < 0 ? totalPages : visibleIndex + 1));
  }

  async function downloadPdf(selected: number[]): Promise<boolean> {
    if (downloading) return false;
    setDownloading(true);
    try {
      const saved = await downloadFileFromUrl(urlForPages(selected), getFileName(), "application/pdf");
      if (saved.fallbackUrl) {
        if (isAndroidWebView()) {
          throw new Error("PDF files cannot be previewed inside the Android app.");
        }
        const viewerUrl = new URL(saved.fallbackUrl, window.location.href);
        viewerUrl.searchParams.set("inline", "1");
        setPdfFallbackUrl(`${viewerUrl.pathname}${viewerUrl.search}`);
        toast.message("PDF opened. Use Back to return to the Stack Card.");
      }
      return true;
    } catch (error) {
      console.error("[stack-card-pdf] Download failed:", error);
      const reason = error instanceof Error ? error.message : "Unknown error.";
      toast.error(`PDF download failed: ${reason}`);
      return false;
    } finally {
      setDownloading(false);
    }
  }

  async function printOrDownload(selected: number[]) {
    const fileName = getFileName();
    if (Capacitor.isNativePlatform()) {
      void downloadPdf(selected);
      return;
    }
    if (usesWebShareForFiles()) {
      void downloadPdf(selected);
      return;
    }
    setPrintPageSelection(selected);
    originalTitleRef.current = document.title;
    document.title = fileName;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.print()));
  }

  function submitOptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let selected: number[];
    try {
      selected = selectedPages();
      if (!selected.length) throw new Error("Select at least one page.");
    } catch (error) {
      setRangeError(error instanceof Error ? error.message : "Enter a valid page range.");
      return;
    }

    const action = optionsAction;
    setOptionsAction(null);
    setRangeError("");
    if (action === "download") {
      void downloadPdf(selected);
    } else if (action === "print") {
      void printOrDownload(selected);
    }
  }

  if (pdfFallbackUrl) {
    return <div className="flex min-h-0 flex-1 flex-col bg-white">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
        <button type="button" onClick={() => setPdfFallbackUrl("")} className="min-h-11 rounded-lg border border-line px-4 text-xs font-semibold">Back</button>
        <h2 className="truncate text-sm font-bold">{getFileName()}</h2>
      </header>
      <iframe title="Stack Card PDF" src={pdfFallbackUrl} className="min-h-0 flex-1 border-0"/>
    </div>;
  }

  return <div className="stack-card-preview">
    <header className="stack-card-preview-toolbar no-print">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-bold">{t("Stack Card Preview")}</h2>
        <p className="mt-1 truncate text-[10px] text-slate-500">{data.map(card => `${card.stackCard.plantCode.toUpperCase()} · ${card.stackCard.binNo.toUpperCase()}`).join(" | ")}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        {pagination && pagination.pages > 1 && <>
          <button type="button" aria-label={t("Previous page")} disabled={pagination.page <= 1} onClick={() => pagination.onPageChange(pagination.page - 1)} className="grid min-h-11 w-11 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button>
          <span className="flex items-center text-xs text-slate-500">{t("Page {page} of {pages}", { page: pagination.page, pages: pagination.pages })}</span>
          <button type="button" aria-label={t("Next page")} disabled={pagination.page >= pagination.pages} onClick={() => pagination.onPageChange(pagination.page + 1)} className="grid min-h-11 w-11 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button>
        </>}
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-line px-3 text-xs font-semibold">{t("Close")}</button>
        <button type="button" disabled={downloading} onClick={() => showOptions("download")} className="flex min-h-11 items-center gap-1.5 rounded-lg bg-forest px-3 text-xs font-semibold text-white disabled:opacity-60">
          <Download size={15}/>{downloading ? t("Preparing PDF…") : t("Download PDF")}
        </button>
        <button type="button" disabled={downloading} onClick={() => showOptions("print")} className="flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-60">
          <Printer size={15}/>{t("Print")}
        </button>
      </div>
    </header>
    <div ref={previewScrollRef} onScroll={updateCurrentPage} className="stack-card-preview-scroll" aria-label={t("Stack Card preview pages")}>
      {pages.map(({ card, pageRows }, pageIndex) => <article
        className="stack-card-sheet"
        data-print-hidden={printPageSelection && !printPageSelection.includes(pagination?.page ?? pageIndex + 1) ? "true" : undefined}
        data-print-last={lastPrintPage === (pagination?.page ?? pageIndex + 1) ? "true" : undefined}
        key={`${card.stackCard._id}-${pagination?.page ?? pageIndex}`}
      >
          <div className="stack-card-meta-grid stack-card-meta-first">
            <MetaCell value={<div className="flex items-center justify-center gap-1"><img src={card.plant.companyLogo || "/logo.jpg"} alt="" className="h-4 w-4 object-contain"/><span className="font-bold underline">Stack Card</span></div>} className="stack-card-meta-company"/>
            <MetaCell label="Company Name" value=""/>
            <MetaCell value={`${card.plant.companyName.toUpperCase()} C/O SIKKA INDUSTRIES & LOGISTOCS`} className="stack-card-meta-company"/>
            <MetaCell label="Plant" value=""/>
            <MetaCell value={card.stackCard.plantCode.toUpperCase()} className="stack-card-meta-company"/>
          </div>
          <div className="stack-card-meta-grid stack-card-meta-second">
            <MetaCell label="Address" value=""/>
            <MetaCell value={card.plant.plantAddress.toUpperCase()} className="stack-card-meta-company"/>
            <MetaCell label="BIN No." value=""/>
            <MetaCell value={card.stackCard.binNo.toUpperCase()} className="stack-card-meta-company"/>
          </div>
          <div className="stack-card-meta-grid stack-card-meta-third">
            <MetaCell label="Material code" value=""/>
            <MetaCell value={card.material.materialCode.toUpperCase()}/>
            <MetaCell label="Material Name" value=""/>
            <MetaCell value={card.material.materialName.toUpperCase()}/>
            <MetaCell label="Category" value=""/>
            <MetaCell value={card.stackCard.category.toUpperCase()}/>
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
                    >{value.toUpperCase()}</span>}
                    {index === 1 && tx?.isDeleted && <small className="stack-card-deleted-note">Deleted</small>}
                  </td>)}
                </tr>;
              })}
            </tbody>
          </table>
          <footer className="stack-card-preview-footer">
            <span>This Stack Card digitally generated consider as Original</span>
            <span>{formatStackCardPageSerial(pagination?.page ?? pageIndex + 1, totalPages)}</span>
          </footer>
        </article>)}
    </div>
    {optionsAction && <div className="stack-card-options-backdrop no-print" role="presentation">
      <section className="stack-card-options-dialog" role="dialog" aria-modal="true" aria-labelledby="stack-card-options-title">
        <form onSubmit={submitOptions}>
          <h3 id="stack-card-options-title" className="text-base font-bold text-ink">{optionsAction === "print" ? "Print options" : "Download PDF options"}</h3>
          <p className="mt-2 text-sm text-slate-600">Total pages: {totalPages}</p>
          <fieldset className="mt-4 grid gap-3 text-sm">
            <legend className="sr-only">Pages to {optionsAction}</legend>
            <label className="flex items-center gap-2"><input type="radio" name="stack-card-pages" checked={pageChoice === "all"} onChange={() => { setPageChoice("all"); setRangeError(""); }}/>All</label>
            <label className="flex items-center gap-2"><input type="radio" name="stack-card-pages" checked={pageChoice === "current"} onChange={() => { setPageChoice("current"); setRangeError(""); }}/>Current page ({activePage})</label>
            <label className="flex items-center gap-2"><input type="radio" name="stack-card-pages" checked={pageChoice === "custom"} onChange={() => { setPageChoice("custom"); setRangeError(""); }}/>Custom range</label>
          </fieldset>
          <input
            type="text"
            aria-label="Custom page range"
            placeholder="Example: 1-2, 4"
            value={pageRange}
            onChange={event => { setPageRange(event.target.value); setRangeError(""); }}
            disabled={pageChoice !== "custom"}
            className="mt-2 min-h-10 w-full rounded-lg border border-line px-3 text-sm disabled:bg-slate-100"
          />
          {rangeError && <p role="alert" className="mt-2 text-xs text-red-600">{rangeError}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setOptionsAction(null)} className="min-h-10 rounded-lg border border-line px-4 text-sm font-semibold">Cancel</button>
            <button type="submit" className="min-h-10 rounded-lg bg-forest px-4 text-sm font-semibold text-white">{optionsAction === "print" ? "Print" : "Download PDF"}</button>
          </div>
        </form>
      </section>
    </div>}
  </div>;
}
