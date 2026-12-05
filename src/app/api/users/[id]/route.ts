import { DELETE as remove, PATCH as update } from "@/app/api/users/route";
import { withBodyFields } from "@/lib/routeAdapters";
import { withApiResponse } from "@/lib/apiResponse";
type Context = { params: { id: string } };
export const PATCH = withApiResponse(async (request: Request, context: Context) => update(await withBodyFields(request, { id: context.params.id })));
export const DELETE = withApiResponse(async (request: Request, context: Context) => remove(await withBodyFields(request, { id: context.params.id })));
