import test from "node:test";
import assert from "node:assert/strict";
import { apiRequest, isUnauthorizedError } from "../src/lib/apiClient";
import { apiErrorResponse } from "../src/lib/apiResponse";
import { isMongoConnectionFailure, safeDatabaseErrorMessage } from "../src/lib/db";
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

    globalThis.fetch = async () => new Response("", { status: 503, statusText: "Service Unavailable" });
    await assert.rejects(apiRequest("/api/inventory/outward"), error => {
      assert.equal((error as Error).message, "Server returned HTTP 503 without a readable error message.");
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

    globalThis.fetch = async () => new Response(JSON.stringify({
      success: false,
      message: "MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability.",
      data: null,
      code: "SERVICE_UNAVAILABLE"
    }), { status: 503, headers: { "Content-Type": "application/json" } });
    await assert.rejects(apiRequest("/api/inventory/outward"), error => {
      assert.equal((error as Error).message, "MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability.");
      return true;
    });

    globalThis.fetch = async () => new Response(JSON.stringify({
      message: "MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability."
    }), { status: 503, headers: { "Content-Type": "application/json" } });
    await assert.rejects(apiRequest("/api/inventory/outward"), error => {
      assert.equal((error as Error).message, "MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability.");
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

test("database connection errors preserve their safe diagnostic in the API response", async () => {
  const error = new Error("MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability.");
  error.name = "DatabaseConnectionError";
  const response = apiErrorResponse(error);
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.message, error.message);
});

test("MongoDB connection diagnostics classify nested Atlas errors accurately", () => {
  const ipRejected = Object.assign(new Error("IP address is not allowed to access this cluster."), { code: 8000 });
  const selectionFailure = Object.assign(new Error("Server selection timed out."), {
    name: "MongoServerSelectionError",
    reason: { servers: new Map([["atlas", { error: ipRejected }]]) }
  });
  assert.match(safeDatabaseErrorMessage(selectionFailure), /rejected this server IP/i);

  const authRejected = Object.assign(new Error("Authentication failed."), { code: 18 });
  const authSelectionFailure = Object.assign(new Error("Server selection timed out."), {
    name: "MongoServerSelectionError",
    cause: authRejected
  });
  assert.match(safeDatabaseErrorMessage(authSelectionFailure), /authentication failed/i);

  const networkTimeout = Object.assign(new Error("connection timed out"), { name: "MongoNetworkTimeoutError" });
  assert.match(safeDatabaseErrorMessage(networkTimeout), /connection timed out/i);

  const srvPortError = Object.assign(new Error("mongodb+srv URI cannot have port number"), { name: "MongoParseError" });
  assert.match(safeDatabaseErrorMessage(srvPortError), /cannot include a port or colon in the hostname/i);
});

test("nested MongoDB transaction failures preserve their diagnostic API response", async () => {
  const originalError = console.error;
  try {
    console.error = () => undefined;
    const networkTimeout = Object.assign(new Error("connection timed out"), { name: "MongoNetworkTimeoutError" });
    const transactionFailure = Object.assign(new Error("Transaction failed."), { cause: networkTimeout });
    const response = apiErrorResponse(transactionFailure);
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.match(body.message, /connection timed out/i);
  } finally {
    console.error = originalError;
  }
});

test("Mongoose operation errors are not mislabeled as MongoDB connection failures", async () => {
  const originalError = console.error;
  try {
    console.error = () => undefined;
    const error = Object.assign(
      new Error("Cannot call `create()` with a session and multiple documents unless `ordered: true` is set"),
      { name: "MongooseError" }
    );
    assert.equal(isMongoConnectionFailure(error), false);
    const response = apiErrorResponse(error);
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.code, "SERVER_ERROR");
  } finally {
    console.error = originalError;
  }
});

test("missing MongoDB database configuration is reported as a server configuration error", async () => {
  const originalError = console.error;
  try {
    console.error = () => undefined;
    const response = apiErrorResponse(new Error("MONGODB_DB is not set in .env.local."));
    assert.equal(response.status, 500);
    const body = await response.json();
    assert.equal(body.code, "SERVER_ERROR");
    assert.match(body.message, /MONGODB_DB/);
  } finally {
    console.error = originalError;
  }
});
