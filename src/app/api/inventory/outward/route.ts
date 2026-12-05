import { POST as create } from "@/app/api/transactions/route";
import { withBodyFields } from "@/lib/routeAdapters";
import { withApiResponse } from "@/lib/apiResponse";
export const POST = withApiResponse(async (request: Request) => create(await withBodyFields(request, { type: "OUTWARD" })));
