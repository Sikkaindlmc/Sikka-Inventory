import { apiSuccess } from "@/lib/apiResponse";

export const dynamic = "force-dynamic";

export async function GET() {
  const commitSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || "";
  const version = process.env.NEXT_PUBLIC_APP_VERSION || commitSha.slice(0, 7) || process.env.npm_package_version || "development";
  const response = apiSuccess({
    version,
    commitSha: commitSha || null
  }, "Application version information.");
  response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}
