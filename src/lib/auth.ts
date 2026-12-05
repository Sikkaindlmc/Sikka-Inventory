import { SignJWT } from "jose";
import { cookies } from "next/headers";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
import { hasPageAccess, plantFilter } from "@/lib/permissions";
import { apiErrorResponse } from "@/lib/apiResponse";
import {
  SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, SessionUser, sessionCookieOptions,
  sessionFromToken, sessionSecretKey
} from "@/lib/session";

export type { SessionUser } from "@/lib/session";

export async function createSession(user: SessionUser) {
  const token = await new SignJWT(user).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`).sign(sessionSecretKey());
  cookies().set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
}

export async function getSession(): Promise<SessionUser | null> {
  return sessionFromToken(cookies().get(SESSION_COOKIE_NAME)?.value);
}

export async function requireUser(page?: string) {
  const session = await getSession();
  if (!session) throw new Error("UNAUTHORIZED");
  await connectDB();
  const user = await User.findById(session.id).select("active fullName username role accessPages accessPlants categoryPermissions authVersion language profilePhotoUpdatedAt").lean();
  if (!user || !user.active || session.role !== user.role ||
      (session.authVersion ?? 0) !== (user.authVersion ?? 0)) throw new Error("UNAUTHORIZED");
  const current = {
    id: String(user._id), fullName: user.fullName, username: user.username,
    role: user.role, accessPages: user.accessPages, accessPlants: user.accessPlants,
    categoryPermissions: user.categoryPermissions || [],
    language: user.language || "en",
    profilePhotoUpdatedAt: user.profilePhotoUpdatedAt?.toISOString()
  } as SessionUser;
  if (page && !hasPageAccess(current, page)) throw new Error("FORBIDDEN");
  return current;
}

export function allowedPlantFilter(user: SessionUser, plantCode?: string) {
  return plantFilter(user, plantCode);
}

export function apiError(error: unknown) {
  return apiErrorResponse(error);
}

