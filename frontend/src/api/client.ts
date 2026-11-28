import { fetchAuthSession } from "aws-amplify/auth";

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const { tokens } = await fetchAuthSession();
  if (!tokens?.accessToken) throw new Error("Sign in again to continue.");

  const headers = new Headers({ Authorization: `Bearer ${tokens.accessToken}` });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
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
