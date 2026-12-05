import { NextResponse } from "next/server";
import { ZodError } from "zod";

type ApiEnvelope<T> = { success: boolean; message: string; data: T | null; code?: string };

export function apiSuccess<T>(data: T, message = "Request completed successfully.", status = 200) {
  return NextResponse.json<ApiEnvelope<T>>({ success: true, message, data }, { status });
}

export function apiFailure(message: string, status = 500, code?: string) {
  const errorCode = code || (status === 401 ? "UNAUTHORIZED"
    : status === 403 ? "FORBIDDEN"
    : status === 503 ? "SERVICE_UNAVAILABLE"
    : status === 400 ? "VALIDATION_ERROR"
    : status === 409 ? "DUPLICATE_RECORD"
    : "SERVER_ERROR");
  return NextResponse.json<ApiEnvelope<null>>({ success: false, message, data: null, code: errorCode }, { status });
}

function logServerError(error: unknown) {
  if (error instanceof Error) {
    console.error("[api] Request failed:", { name: error.name, message: error.message, stack: error.stack });
  } else {
    console.error("[api] Request failed:", error);
  }
}

export function apiErrorResponse(error: unknown) {
  if (error instanceof ZodError) {
    return apiFailure(error.issues[0]?.message || "Please check the submitted information.", 400, "VALIDATION_ERROR");
  }

  if (error && typeof error === "object" && "code" in error && error.code === 11000) {
    return apiFailure("A record with that unique value already exists.", 409, "DUPLICATE_RECORD");
  }

  const message = error instanceof Error ? error.message : "";
  if (message === "UNAUTHORIZED") return apiFailure("Please sign in to continue.", 401, "UNAUTHORIZED");
  if (message === "FORBIDDEN") return apiFailure("You do not have permission to do that.", 403, "FORBIDDEN");
  if (message === "Already exists") {
    return apiFailure(
      "This Transit Type already exists for the selected Plant, Material and Inventory Type.",
      409,
      "DUPLICATE_RECORD"
    );
  }
  if (error instanceof Error && error.name === "DatabaseConnectionError") {
    return apiFailure("Server not reachable. Please try again later.", 503, "SERVICE_UNAVAILABLE");
  }

  if (message.includes("MONGODB_URI") || message.includes("JWT_SECRET")) {
    logServerError(error);
    return apiFailure("Server error. Please try again later.", 500, "SERVER_ERROR");
  }

  if (error instanceof Error && /Mongo|Mongoose|ECONNREFUSED|ETIMEDOUT|ENOTFOUND/.test(`${error.name} ${error.message}`)) {
    logServerError(error);
    return apiFailure("Server not reachable. Please try again later.", 503, "SERVICE_UNAVAILABLE");
  }

  if (error instanceof Error && ["CastError", "ValidationError"].includes(error.name)) {
    logServerError(error);
    if (error.name === "CastError") {
      const path = "path" in error && typeof error.path === "string" ? error.path : "";
      return apiFailure(path ? `Invalid ${path} value.` : "Please verify the submitted information.", 400, "VALIDATION_ERROR");
    }
    const paths = "errors" in error && typeof error.errors === "object" && error.errors !== null
      ? Object.keys(error.errors)
      : [];
    return apiFailure(paths.length
      ? `Invalid or missing ${paths.join(", ")}.`
      : "Please verify the submitted information.", 400, "VALIDATION_ERROR");
  }

  if (error instanceof Error && error.name === "Error") return apiFailure(message, 400, "REQUEST_FAILED");

  logServerError(error);
  return apiFailure("Server error. Please try again later.", 500, "SERVER_ERROR");
}

function isEnvelope(value: unknown): value is ApiEnvelope<unknown> {
  return typeof value === "object" && value !== null &&
    "success" in value && typeof value.success === "boolean" &&
    "message" in value && typeof value.message === "string" && "data" in value;
}

export function withApiResponse<Args extends unknown[]>(
  handler: (...args: Args) => Response | Promise<Response>
) {
  return async (...args: Args): Promise<Response> => {
    try {
      const response = await handler(...args);
      const text = await response.clone().text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        return apiFailure(
          response.ok ? "Server error. Please try again later." : "Request could not be completed.",
          response.ok ? 500 : response.status
        );
      }

      if (isEnvelope(payload)) return response;
      const object = typeof payload === "object" && payload !== null
        ? payload as Record<string, unknown>
        : null;
      if (!response.ok) {
        const message = typeof object?.message === "string" ? object.message
          : typeof object?.error === "string" ? object.error
          : "Request could not be completed.";
        const code = typeof object?.code === "string" ? object.code : undefined;
        return apiFailure(message, response.status, code);
      }
      return apiSuccess(payload, "Request completed successfully.", response.status);
    } catch (error) {
      return apiErrorResponse(error);
    }
  };
}
