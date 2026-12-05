import { GET as stock } from "@/app/api/stock/route";
import { withQuery } from "@/lib/routeAdapters";
import { withApiResponse } from "@/lib/apiResponse";
export const GET = withApiResponse((request: Request) => stock(withQuery(request, { view: "available" })));
