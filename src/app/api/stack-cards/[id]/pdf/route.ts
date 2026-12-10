import { GET as generateStackCardPdf } from "@/app/api/reports/stack-card/pdf/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Context = { params: { id: string } };

export async function GET(request: Request, context: Context) {
  const url = new URL(request.url);
  url.searchParams.set("stackCardId", context.params.id);
  return generateStackCardPdf(new Request(url, {
    method: "GET",
    headers: request.headers,
    cache: "no-store"
  }));
}
