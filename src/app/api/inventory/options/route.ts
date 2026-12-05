import { GET as stockOptions } from "@/app/api/stock/route";
import { withQuery } from "@/lib/routeAdapters";
import { withApiResponse } from "@/lib/apiResponse";
export const GET = withApiResponse((request: Request) => stockOptions(withQuery(request, { view: "options" })));
