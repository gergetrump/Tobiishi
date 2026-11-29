import { fetchAuthSession } from "aws-amplify/auth";

/** A failed API call; `status` is the HTTP status so callers can tell "not there" (404/501) from other failures. */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const THROTTLED = new Set([429, 502, 503, 504]);
const RETRY_DELAYS_MS = [400, 1000, 2200];

export async function api<T>(path: string, method = "GET", body?: unknown, tokenType: "access" | "id" = "access", requestHeaders?: HeadersInit, options: { keepalive?: boolean } = {}): Promise<T> {
  const { tokens } = await fetchAuthSession();
  const token = tokenType === "id" ? tokens?.idToken : tokens?.accessToken;
  if (!token) throw new Error("Sign in again to continue.");

  const headers = new Headers(requestHeaders);
  headers.set("Authorization", `Bearer ${token}`);
  const binary = body instanceof Blob;
  if (body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", binary ? body.type || "application/octet-stream" : "application/json");
  }
  const send = () => fetch(`/api${path}`, {
    method,
    headers,
    body: binary ? body : body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    // A small write that may still be in flight while the page closes (reading progress).
    keepalive: options.keepalive || undefined,
  });
  let response = await send();
  // The API is throttled (a few requests per second, a handful of concurrent calls), so a burst can come back as
  // 429/503. Reads are idempotent: retry them a few times with a short, jittered backoff. Writes are never retried.
  for (let attempt = 0; method === "GET" && THROTTLED.has(response.status) && attempt < RETRY_DELAYS_MS.length; attempt++) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : RETRY_DELAYS_MS[attempt];
    await new Promise(resolve => setTimeout(resolve, wait + Math.random() * 250));
    response = await send();
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    const message = typeof problem?.detail === "string" ? problem.detail : null;
    throw new ApiError(message ?? (
      response.status === 401 ? "Sign in again to continue." : "The request failed. Please try again."
    ), response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
