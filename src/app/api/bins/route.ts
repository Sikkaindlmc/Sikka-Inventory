import { GET as list, POST as create } from "@/app/api/masters/route";
import { withBodyFields, withQuery } from "@/lib/routeAdapters";
import { withApiResponse } from "@/lib/apiResponse";
export const GET = withApiResponse((request: Request) => list(withQuery(request, { kind: "bin-ranges" })));
export const POST = withApiResponse(async (request: Request) => create(await withBodyFields(request, { kind: "bin-ranges" })));
