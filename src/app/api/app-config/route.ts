import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function asBoolean(value: string | undefined, fallback: boolean) {
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

export async function GET() {
  return NextResponse.json({
    latestVersion: process.env.SIKKA_LATEST_VERSION || "1.0.0",
    minVersion: process.env.SIKKA_MIN_VERSION || "1.0.0",
    maintenanceMode: asBoolean(process.env.SIKKA_MAINTENANCE_MODE, false),
    featureFlags: {}
  }, {
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
