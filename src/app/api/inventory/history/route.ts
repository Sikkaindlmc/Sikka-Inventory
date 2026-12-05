import { GET as history } from "@/app/api/transactions/route";
import { withApiResponse } from "@/lib/apiResponse";
export const GET = withApiResponse((request: Request) => history(request));
