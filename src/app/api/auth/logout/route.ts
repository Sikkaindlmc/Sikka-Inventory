import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { withApiResponse } from "@/lib/apiResponse";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "@/lib/session";
async function postHandler() {
  cookies().set(SESSION_COOKIE_NAME, "", { ...sessionCookieOptions(), maxAge: 0 });
  return NextResponse.json({ ok: true });
}
export const POST = withApiResponse(postHandler);
