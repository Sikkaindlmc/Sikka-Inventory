import { apiFailure, apiSuccess } from "@/lib/apiResponse";

export const dynamic = "force-dynamic";

export async function GET() {
  const minimumRequiredVersionCode = Number(process.env.MIN_REQUIRED_APK_VERSION_CODE || "1");
  if (!Number.isSafeInteger(minimumRequiredVersionCode) || minimumRequiredVersionCode < 1) {
    return apiFailure("The minimum required Android app version is not configured correctly.", 500, "INVALID_APP_VERSION_CONFIG");
  }

  const commitSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GIT_COMMIT_SHA || "";
  const version = process.env.NEXT_PUBLIC_APP_VERSION || commitSha.slice(0, 7) || process.env.npm_package_version || "development";
  const response = apiSuccess({
    version,
    commitSha: commitSha || null,
    minimumRequiredVersionCode,
    downloadUrl: process.env.APK_DOWNLOAD_URL || "https://github.com/Sikkaindlmc/Sikka-Inventory/releases/latest"
  }, "Android app version information.");
  response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}
