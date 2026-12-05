import React from "react";
import path from "node:path";
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { GET as getStackCardReport } from "@/app/api/reports/stack-card/route";
import { GET as getStackCardDetails } from "@/app/api/stack-cards/[id]/route";
import { apiErrorResponse, apiFailure } from "@/lib/apiResponse";
import { stackCardFileName } from "@/lib/stackCardFileName";
import StackCardDocument, { registerStackCardFont } from "@/components/report/StackCardDocument";
import { StackCardData } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getStackCardData(request: Request) {
  const url = new URL(request.url);
  const stackCardId = url.searchParams.get("stackCardId");
  const response = stackCardId
    ? await getStackCardDetails(request, { params: { id: stackCardId } })
    : await getStackCardReport(request);

  if (!response.ok) return response;

  if (stackCardId) {
    return [await response.json() as StackCardData];
  }
  const payload = await response.json() as { items?: StackCardData[] };
  const items = payload.items || [];
  if (!items.length) return apiFailure("No matching Stack Cards found.", 404, "NOT_FOUND");
  return items;
}

export async function GET(request: Request) {
  try {
    const result = await getStackCardData(request);
    if (result instanceof Response) return result;

    registerStackCardFont(path.resolve(process.cwd(), "public", "fonts", "Kalam-Regular.ttf"));
    const document = React.createElement(StackCardDocument, { data: result }) as React.ReactElement;
    const buffer = await renderToBuffer(document);
    const firstCard = result[0];
    const fileName = stackCardFileName(
      firstCard.stackCard.plantCode,
      firstCard.stackCard.binNo,
      firstCard.material.materialCode
    );

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Length": String(buffer.byteLength),
        "Content-Type": "application/pdf",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    console.error("[stack-card-pdf] PDF generation failed:", error);
    return apiErrorResponse(error);
  }
}
