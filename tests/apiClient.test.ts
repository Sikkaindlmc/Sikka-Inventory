import test from "node:test";
import assert from "node:assert/strict";
import { apiRequest, isUnauthorizedError } from "../src/lib/apiClient";
import { apiErrorResponse } from "../src/lib/apiResponse";
import { translate } from "../src/i18n";

test("Hindi translations preserve interpolation values", () => {
  assert.equal(translate("hi", "Entry updated."), "एंट्री अपडेट हुई।");
  assert.equal(translate("hi", "Stack Card and {count} transactions deleted.", { count: 3 }), "Stack Card और 3 लेन-देन डिलीट हुए।");
});

test("API client turns non-JSON and API error responses into friendly messages", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("Internal Server Error", { status: 500 });
    await assert.rejects(apiRequest("/api/auth/login"), error => {
      assert.equal((error as Error).message, "Server error. Please try again.");
      assert.equal(isUnauthorizedError(error), false);
      return true;
    });

    globalThis.fetch = async () => new Response(JSON.stringify({
      success: false,
      message: "Invalid username or password",
      data: null
    }), { status: 401, headers: { "Content-Type": "application/json" } });
    await assert.rejects(apiRequest("/api/auth/login"), error => {
      assert.equal((error as Error).message, "Invalid username or password");
      assert.equal(isUnauthorizedError(error), true);
      return true;
    });

    globalThis.fetch = async () => new Response(JSON.stringify({
      success: false,
      message: "Server not reachable. Please try again later.",
      data: null
    }), { status: 503, headers: { "Content-Type": "application/json" } });
    await assert.rejects(apiRequest("/api/auth/login"), error => {
      assert.equal((error as Error).message, "Server not reachable. Please try again later.");
      assert.equal(isUnauthorizedError(error), false);
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API client includes the persistent session cookie on requests", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_input, init) => {
      assert.equal(init?.credentials, "include");
      return new Response(JSON.stringify({ success: true, message: "OK", data: { id: "user-1" } }), {
        headers: { "Content-Type": "application/json" }
      });
    };
    assert.deepEqual(await apiRequest("/api/auth/me"), { id: "user-1" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("FORBIDDEN API errors return HTTP 403", async () => {
  const response = apiErrorResponse(new Error("FORBIDDEN"));
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.message, "You do not have permission to do that.");
  assert.equal(body.code, "FORBIDDEN");
});

test("duplicate Transit Type errors return HTTP 409 with a clear message", async () => {
  const response = apiErrorResponse(new Error("Already exists"));
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, "DUPLICATE_RECORD");
  assert.equal(body.message, "This Transit Type already exists for the selected Plant, Material and Inventory Type.");
});
