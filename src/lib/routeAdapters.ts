export async function withBodyFields(request: Request, fields: Record<string, unknown>) {
  const body = await request.json() as Record<string, unknown>;
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify({ ...body, ...fields })
  });
}
export function withQuery(request: Request, values: Record<string, string>) {
  const url = new URL(request.url);
  for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return new Request(url, { method: "GET", headers });
}
