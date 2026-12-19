import test from "node:test";
import assert from "node:assert/strict";
import { fetchDownloadBlob } from "../src/lib/webDownloads";

test("validates a fetched PDF before returning it for download", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    new Uint8Array([37, 80, 68, 70, 45, 49]),
    { headers: { "content-type": "application/pdf" } }
  );
  try {
    const blob = await fetchDownloadBlob("/api/stack-cards/23/pdf", "application/pdf");
    assert.equal(blob.type, "application/pdf");
    assert.equal(blob.size, 6);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("returns the API's JSON error instead of treating it as a downloadable file", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    JSON.stringify({ message: "PDF generation failed." }),
    { status: 500, headers: { "content-type": "application/json" } }
  );
  try {
    await assert.rejects(
      fetchDownloadBlob("/api/stack-cards/23/pdf", "application/pdf"),
      /PDF generation failed\./
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects a zero-byte PDF instead of treating it as downloaded", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(
    new Uint8Array(0),
    { headers: { "content-type": "application/pdf" } }
  );
  try {
    await assert.rejects(
      fetchDownloadBlob("/api/stack-cards/23/pdf", "application/pdf"),
      /generated file is empty/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
