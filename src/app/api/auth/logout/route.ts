import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { withApiResponse } from "@/lib/apiResponse";
async function postHandler() {
  cookies().delete("sikka_session");
  return NextResponse.json({ ok: true });
}
export const POST = withApiResponse(postHandler);
