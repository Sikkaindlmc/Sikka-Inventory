import React from "react";
import { existsSync } from "node:fs";
import path from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import { GET as getStackCardReport } from "@/app/api/reports/stack-card/route";
import { GET as getStackCardDetails } from "@/app/api/stack-cards/[id]/route";
import { apiErrorResponse, apiFailure } from "@/lib/apiResponse";
import { stackCardFileName } from "@/lib/stackCardFileName";
import StackCardDocument, { registerStackCardFont } from "@/components/report/StackCardDocument";
import { parseStackCardPageRange, stackCardPageCount } from "@/lib/stackCardLayout";
import { buildStackCardDisplayRows } from "@/lib/stackCardDisplayRows";
import { StackCardData } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function getStackCardData(request: Request) {
  const url = new URL(request.url);
  const stackCardId = url.searchParams.get("stackCardId");
  const response = stackCardId
    ? await getStackCardDetails(request, { params: { id: stackCardId } })
    : await getStackCardReport(request);

  if (!response.ok) return response;

  const payload = await response.json() as unknown;
  const data = payload && typeof payload === "object" && "success" in payload
    ? (payload as { success: boolean; data?: unknown; message?: string; code?: string }).data
    : payload;

  if (stackCardId) {
    if (!data || typeof data !== "object") return apiFailure("Stack Card data was not returned.", 500);
    return [data as StackCardData];
  }
  const items = data && typeof data === "object" && "items" in data
    ? (data as { items?: StackCardData[] }).items || []
    : [];
  if (!items.length) return apiFailure("No matching Stack Cards found.", 404, "NOT_FOUND");
  return items;
}

export async function GET(request: Request) {
  try {
    const result = await getStackCardData(request);
    if (result instanceof Response) return result;

    const url = new URL(request.url);
    const pagesValue = url.searchParams.get("pages");
    const totalPages = stackCardPageCount(result.map(card =>
      buildStackCardDisplayRows(card.rows).length
    ));
    const selectedPages = pagesValue === null ? undefined : parseStackCardPageRange(pagesValue, totalPages);
    const fontPath = path.resolve(process.cwd(), "public", "fonts", "Kalam-Regular.ttf");
    if (!existsSync(fontPath)) throw new Error("The Stack Card handwriting font is missing from the deployment.");
    registerStackCardFont(fontPath);
    const document = React.createElement(StackCardDocument, { data: result, selectedPages }) as React.ReactElement;
    const buffer = await renderToBuffer(document);
    const firstCard = result[0];
    const fileName = stackCardFileName(
      firstCard.stackCard.plantCode,
      firstCard.stackCard.binNo
    );
    const disposition = url.searchParams.get("inline") === "1" ? "inline" : "attachment";

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `${disposition}; filename="${fileName}"`,
        "Content-Length": String(buffer.byteLength),
        "Content-Type": "application/pdf",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    console.error("[stack-card-pdf] PDF generation failed:", error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : error);
    return apiErrorResponse(error);
  }
}
