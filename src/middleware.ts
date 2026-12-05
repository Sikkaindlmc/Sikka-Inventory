import { NextRequest, NextResponse } from "next/server";
import { middlewareSession } from "@/lib/session";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (/\.(?:avif|css|gif|ico|jpe?g|js|json|map|png|svg|txt|webp|woff2?|ttf)$/i.test(pathname)) {
    return NextResponse.next();
  }
  if (pathname === "/login" &&
      (request.nextUrl.searchParams.has("username") || request.nextUrl.searchParams.has("password"))) {
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.search = "";
    return NextResponse.redirect(cleanUrl);
  }
  const session = await middlewareSession(request);
  const isApi = pathname.startsWith("/api/");
  const isPublicRoute = pathname === "/login" || pathname === "/forbidden" ||
    pathname === "/api/auth/login" || pathname === "/api/auth/logout" || pathname === "/api/health/db";
  if (!session && !isPublicRoute) {
    if (isApi) return NextResponse.json({ success: false, message: "Please sign in to continue.", data: null }, { status: 401 });
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (session && pathname === "/login") return NextResponse.redirect(new URL("/dashboard", request.url));
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
