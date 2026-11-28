import { fetchAuthSession } from "aws-amplify/auth";

export async function api<T>(path: string, method = "GET", body?: unknown, tokenType: "access" | "id" = "access", requestHeaders?: HeadersInit): Promise<T> {
  const { tokens } = await fetchAuthSession();
  const token = tokenType === "id" ? tokens?.idToken : tokens?.accessToken;
  if (!token) throw new Error("Sign in again to continue.");

  const headers = new Headers(requestHeaders);
  headers.set("Authorization", `Bearer ${token}`);
  const binary = body instanceof Blob;
  if (body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", binary ? body.type || "application/octet-stream" : "application/json");
  }
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: binary ? body : body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    const message = typeof problem?.detail === "string" ? problem.detail : null;
    throw new Error(message ?? (
      response.status === 401 ? "Sign in again to continue." : "The request failed. Please try again."
    ));
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
