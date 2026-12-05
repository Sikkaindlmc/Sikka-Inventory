import { NextResponse } from "next/server";
import { apiError, requireUser } from "@/lib/auth";
import { withApiResponse } from "@/lib/apiResponse";
async function getHandler() {
  try { return NextResponse.json({ user: await requireUser() }); }
  catch (error) { return apiError(error); }
}
export const GET = withApiResponse(getHandler);
