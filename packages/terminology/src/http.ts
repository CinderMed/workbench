import { TerminologyUnavailable } from "./types.js";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Default time a server has to answer, in milliseconds. */
export const DEFAULT_TIMEOUT = 5_000;

/**
 * A JSON answer, or the status of a 4xx the caller may read (404: not found). Network errors,
 * timeouts, 401/403 and 5xx are `TerminologyUnavailable`: the caller falls back or gives up.
 */
export async function getJson(
  fetch: Fetch,
  provider: string,
  url: string,
  headers: Record<string, string>,
  timeout: number,
): Promise<{ readonly status: number; readonly body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { accept: "application/json, application/fhir+json", ...headers },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "failed";
    throw new TerminologyUnavailable(`${provider}: the request ${reason}`);
  }
  if (response.status === 401 || response.status === 403)
    throw new TerminologyUnavailable(
      `${provider}: the credentials were refused (${String(response.status)})`,
    );
  if (response.status >= 500 || response.status === 429)
    throw new TerminologyUnavailable(`${provider}: the server answered ${String(response.status)}`);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (response.ok) throw new TerminologyUnavailable(`${provider}: the answer is not JSON`);
    body = undefined;
  }
  return { status: response.status, body };
}

/** A property of a JSON object, if the value is an object. */
export function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

export const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** The URL without its trailing slashes; a loop, linear in the URL's length (no backtracking regex). */
export function withoutTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === "/") end--;
  return url.slice(0, end);
}
