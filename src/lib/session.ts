import { jwtVerify } from "jose";
import { NextRequest } from "next/server";

export const SESSION_COOKIE_NAME = "sikka_session";

export type SessionUser = {
  id: string;
  fullName: string;
  username: string;
  role: "admin" | "sub-user";
  accessPages: string[];
  accessPlants: string[];
  categoryPermissions?: string[];
  language?: "en" | "hi";
  profilePhotoUpdatedAt?: string;
};

export function sessionSecretKey() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error("JWT_SECRET must be at least 32 characters.");
  return new TextEncoder().encode(value);
}

export async function sessionFromToken(token?: string): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecretKey());
    return payload as unknown as SessionUser;
  } catch {
    return null;
  }
}

export async function middlewareSession(request: NextRequest) {
  return sessionFromToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
}
