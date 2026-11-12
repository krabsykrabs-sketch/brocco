/**
 * fetch() with a deadline. Node's fetch has no default timeout at all: a
 * peer that accepts the connection and then goes quiet holds the request —
 * and whatever awaits it (a chat answer, the webhook, the reminder tick) —
 * until the socket dies on its own, which can be minutes.
 *
 * Rejects with a DOMException named "TimeoutError" when the deadline passes;
 * every caller already treats a rejected fetch as "service unreachable".
 */
export const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

export function fetchWithTimeout(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const deadline = AbortSignal.timeout(timeoutMs);
  // Keep a caller-supplied signal working alongside the deadline.
  const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
  return fetch(input, { ...init, signal });
}

export function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
}
