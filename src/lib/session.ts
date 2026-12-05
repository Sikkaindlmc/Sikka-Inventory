import { jwtVerify } from "jose";
import { NextRequest } from "next/server";

export const SESSION_COOKIE_NAME = "sikka_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export type SessionUser = {
  id: string;
  fullName: string;
  username: string;
  role: "admin" | "sub-user";
  accessPages: string[];
  accessPlants: string[];
  categoryPermissions?: string[];
  authVersion?: number;
  language?: "en" | "hi";
  profilePhotoUpdatedAt?: string;
};

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS
  };
}

export function sessionSecretKey() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error("JWT_SECRET must be at least 32 characters.");
  return new TextEncoder().encode(value);
}

export async function sessionFromToken(token?: string): Promise<SessionUser | null> {
  if (!token) return null;
  const key = sessionSecretKey();
  try {
    const { payload } = await jwtVerify(token, key);
    return payload as unknown as SessionUser;
  } catch {
    return null;
  }
}

export async function middlewareSession(request: NextRequest) {
  return sessionFromToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
}
