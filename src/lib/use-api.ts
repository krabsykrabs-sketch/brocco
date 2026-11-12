"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { DATA_CHANGED_EVENT } from "@/lib/capture-context";

/**
 * The one way screens talk to /api.
 *
 *   const { data, error, loading, refresh } = useApi<TodayData>("/api/today", { domains: ["plan"] });
 *
 * What it guarantees, so no screen has to remember to:
 *  - A failed load is an ERROR, never "you have nothing". `data` stays null
 *    and `error` is set; a failed *refresh* keeps the last good data and sets
 *    `error` alongside it (render <StaleStrip> then).
 *  - The last good JSON per URL is kept in memory and localStorage, so a screen
 *    paints at once from cache — also offline, also mid-run in a tunnel — and
 *    revalidates behind it.
 *  - Requests are aborted when the URL changes or the screen unmounts, and a
 *    slow old response can never overwrite a newer one.
 *  - It revalidates when the app comes back to the foreground, when the
 *    network returns, and when a mutation announces itself on the
 *    `emitDataChanged` bus for one of the hook's `domains`.
 *  - A 401 means the session is gone: the cache is dropped and the browser is
 *    sent to /login once — not left showing an empty app.
 *
 * For mutations and one-off calls use `apiFetch` (a fetch that handles 401)
 * or `apiJson` (also parses, and throws ApiError carrying the server's own
 * message).
 */

// --- Errors -----------------------------------------------------------------

export class ApiError extends Error {
  /** HTTP status; 0 when the request never got an answer (offline, DNS, aborted by the network). */
  status: number;
  /** Parsed JSON error body, when the server sent one. */
  body: unknown;
  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** The server's own words for a failure when it sent some, otherwise `fallback`. */
export function apiErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.status > 0 && e.message) return e.message;
  return fallback;
}

// --- 401 → login ------------------------------------------------------------

/** Pages that work signed out; a 401 there is an answer, not an expired session. */
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password", "/legal"];
let redirecting = false;

/**
 * The session is gone. Drop everything cached for this user and send the
 * browser to /login — once, however many requests fail at the same moment.
 */
export function handleUnauthorized() {
  if (typeof window === "undefined" || redirecting) return;
  if (PUBLIC_PATHS.some((p) => window.location.pathname.startsWith(p))) return;
  redirecting = true;
  clearApiCache();
  window.location.assign("/login");
}

/** `fetch` for our own API: same signature, plus the expired-session redirect. */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401) handleUnauthorized();
  return res;
}

/**
 * Fetch + parse. Resolves with the JSON body on 2xx; otherwise throws an
 * ApiError whose message is the server's `error` string when there is one.
 */
export async function apiJson<T = unknown>(input: string, init?: RequestInit): Promise<T> {
  return (await apiJsonWithResponse<T>(input, init)).body;
}

async function apiJsonWithResponse<T>(input: string, init?: RequestInit): Promise<{ body: T; res: Response }> {
  let res: Response;
  try {
    res = await apiFetch(input, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("", 0);
  }
  const body: unknown = await res.json().catch(() => null);
  // The service worker's "offline and nothing cached" answer is a network failure, not a server error.
  if (res.headers.get("X-SW-Offline")) throw new ApiError("", 0);
  if (!res.ok) {
    const msg =
      body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string"
        ? (body as { error: string }).error
        : "";
    throw new ApiError(msg, res.status, body);
  }
  return { body: body as T, res };
}

/** JSON-body convenience for the common mutation shape. */
export function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

// --- Store ------------------------------------------------------------------

interface Rec {
  data: unknown;
  /** When `data` was fetched (ms epoch); null while there is none. */
  at: number | null;
  error: ApiError | null;
  /** A request for this URL is in flight. */
  fetching: boolean;
}

const EMPTY: Rec = { data: null, at: null, error: null, fetching: false };
/** What the server render and hydration see: nothing yet, on its way. */
const PENDING: Rec = { data: null, at: null, error: null, fetching: true };

const recs = new Map<string, Rec>();
const subs = new Map<string, Set<() => void>>();
const inflight = new Map<string, { ctrl: AbortController; seq: number }>();
const lastStarted = new Map<string, number>();
let seqCounter = 0;

const LS_PREFIX = "brocco_api:";
const LS_INDEX = "brocco_api_index";
const LS_MAX_ENTRIES = 40;
const LS_MAX_BYTES = 400_000;

function readDisk(url: string): { data: unknown; at: number } | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + url);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.at === "number" && "data" in parsed) return parsed;
  } catch {
    /* blocked, full or corrupt — the network copy will do */
  }
  return null;
}

function writeDisk(url: string, entry: { data: unknown; at: number }) {
  if (redirecting) return; // session ended — nothing more gets cached for this user
  try {
    const raw = JSON.stringify(entry);
    if (raw.length > LS_MAX_BYTES) return;
    const index: Record<string, number> = JSON.parse(localStorage.getItem(LS_INDEX) || "{}");
    index[url] = entry.at;
    // Calendar ranges mint a new URL per week/month viewed — keep the newest few.
    const keys = Object.keys(index);
    if (keys.length > LS_MAX_ENTRIES) {
      keys.sort((a, b) => index[a] - index[b]);
      for (const k of keys.slice(0, keys.length - LS_MAX_ENTRIES)) {
        localStorage.removeItem(LS_PREFIX + k);
        delete index[k];
      }
    }
    localStorage.setItem(LS_PREFIX + url, raw);
    localStorage.setItem(LS_INDEX, JSON.stringify(index));
  } catch {
    /* blocked or full — memory cache still works */
  }
}

function getRec(url: string): Rec {
  let rec = recs.get(url);
  if (!rec) {
    const disk = readDisk(url);
    rec = disk ? { data: disk.data, at: disk.at, error: null, fetching: false } : EMPTY;
    recs.set(url, rec);
  }
  return rec;
}

function setRec(url: string, rec: Rec) {
  recs.set(url, rec);
  subs.get(url)?.forEach((fn) => fn());
}

function revalidate(url: string, persist: boolean): Promise<void> {
  cancel(url);
  const ctrl = new AbortController();
  const seq = ++seqCounter;
  inflight.set(url, { ctrl, seq });
  lastStarted.set(url, Date.now());
  const before = getRec(url);
  if (!before.fetching) setRec(url, { ...before, fetching: true });

  return apiJsonWithResponse<unknown>(url, { signal: ctrl.signal }).then(
    ({ body: data, res }) => {
      if (inflight.get(url)?.seq !== seq) return; // a newer request owns this URL
      inflight.delete(url);
      // The service worker answered from ITS cache because the network didn't:
      // usable data, but old — keep whichever copy is newer and report the
      // failure so the screen shows "offline — showing data from HH:MM".
      const swCachedAt = res.headers.get("X-SW-Cached-At");
      if (swCachedAt !== null) {
        const cur = getRec(url);
        const swAt = Number(swCachedAt) || 0;
        const useSw = cur.data == null || (cur.at ?? 0) < swAt;
        setRec(url, {
          data: useSw ? data : cur.data,
          at: useSw ? swAt || null : cur.at,
          error: new ApiError("", 0),
          fetching: false,
        });
        return;
      }
      const at = Date.now();
      setRec(url, { data, at, error: null, fetching: false });
      if (persist) writeDisk(url, { data, at });
    },
    (e: unknown) => {
      if (inflight.get(url)?.seq !== seq) return;
      inflight.delete(url);
      const cur = getRec(url);
      const error = e instanceof ApiError ? e : new ApiError("", 0);
      // Keep the last good data: a failed refresh must not blank the screen.
      setRec(url, { ...cur, error, fetching: false });
    },
  );
}

/** Stop the in-flight request for a URL, synchronously, leaving its data alone. */
function cancel(url: string) {
  const running = inflight.get(url);
  if (!running) return;
  inflight.delete(url); // first, so the rejection handler sees it is no longer the owner
  running.ctrl.abort();
  const cur = recs.get(url);
  if (cur?.fetching) recs.set(url, { ...cur, fetching: false });
}

function subscribe(url: string, fn: () => void): () => void {
  const set = subs.get(url) ?? new Set<() => void>();
  subs.set(url, set);
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0) {
      if (subs.get(url) === set) subs.delete(url);
      // Nobody is looking any more — don't let the response land.
      cancel(url);
    }
  };
}

/**
 * Forget every cached response, in memory, on disk and in the service
 * worker. Called on logout, on login (a different person may be signing in
 * on this phone) and on any 401.
 */
export function clearApiCache() {
  for (const url of [...inflight.keys()]) cancel(url);
  lastStarted.clear();
  for (const url of [...recs.keys()]) setRec(url, EMPTY);
  recs.clear();
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(LS_PREFIX) || k === LS_INDEX)) localStorage.removeItem(k);
    }
  } catch {
    /* blocked */
  }
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_API_CACHE" });
  } catch {
    /* no service worker */
  }
}

/**
 * Replace the cached value for a URL without a round-trip — for optimistic
 * updates, and for mutations whose response already carries the fresh row.
 * Returns the previous value so a failed mutation can put it back.
 */
export function mutateApi<T>(url: string, next: T | null | ((prev: T | null) => T | null)): T | null {
  // A GET already in flight was answered from the pre-mutation state; letting
  // it land would silently undo the optimistic value.
  cancel(url);
  const cur = getRec(url);
  const prev = cur.data as T | null;
  const data = typeof next === "function" ? (next as (p: T | null) => T | null)(prev) : next;
  const at = cur.at ?? Date.now();
  setRec(url, { ...cur, data, at: data == null ? null : at });
  if (data != null) writeDisk(url, { data, at });
  return prev;
}

/** Refetch a URL from anywhere (no-op if no screen is showing it). */
export function refreshApi(url: string): Promise<void> {
  if (!subs.has(url)) {
    recs.delete(url);
    return Promise.resolve();
  }
  return revalidate(url, true);
}

// --- Hook -------------------------------------------------------------------

export interface UseApiOptions {
  /** `emitDataChanged` domains that should trigger a refetch. */
  domains?: string[];
  /**
   * While a NEW url has nothing cached yet, keep showing the previous url's
   * data instead of a loading state (calendar ranges, paged lists).
   */
  keepPrevious?: boolean;
  /** Set false for responses that must not be written to localStorage. */
  persist?: boolean;
}

export interface UseApiResult<T> {
  /** Last good response; null until one exists. */
  data: T | null;
  /** Set when the most recent request failed — possibly alongside older `data`. */
  error: ApiError | null;
  /** First load: nothing to show yet and a request is on its way. */
  loading: boolean;
  /** A request is in flight (first load or background revalidation). */
  fetching: boolean;
  /** When `data` was fetched, ms epoch. */
  fetchedAt: number | null;
  /** `data` belongs to the previous url (keepPrevious) — the new one is still loading. */
  isPrevious: boolean;
  refresh: () => Promise<void>;
  /** Optimistically replace `data`; returns the previous value for rollback. */
  mutate: (next: T | null | ((prev: T | null) => T | null)) => T | null;
}

/** Background revalidation (foreground/online) is skipped if we fetched this recently. */
const FOCUS_THROTTLE_MS = 15_000;

const noopSubscribe = () => () => {};

export function useApi<T>(url: string | null, options: UseApiOptions = {}): UseApiResult<T> {
  const { domains, keepPrevious = false, persist = true } = options;
  const domainKey = domains ? domains.join(",") : "";

  const sub = useCallback((fn: () => void) => (url ? subscribe(url, fn) : noopSubscribe()), [url]);
  const rec = useSyncExternalStore(
    sub,
    () => (url ? getRec(url) : EMPTY),
    () => (url ? PENDING : EMPTY),
  );

  // Last data seen, for keepPrevious. State (not a ref) so render stays pure.
  const [previous, setPrevious] = useState<unknown>(null);
  if (keepPrevious && rec.data != null && previous !== rec.data) setPrevious(rec.data);

  const refresh = useCallback(() => (url ? revalidate(url, persist) : Promise.resolve()), [url, persist]);

  // Load on mount and whenever the URL changes. If another component already
  // has this URL in flight, share that request instead of starting a second.
  useEffect(() => {
    if (!url) return;
    if (!inflight.has(url)) void revalidate(url, persist);
  }, [url, persist]);

  // Back in the foreground / back online → revalidate.
  useEffect(() => {
    if (!url) return;
    const target = url;
    function maybe(force: boolean) {
      if (document.visibilityState !== "visible") return;
      const age = Date.now() - (lastStarted.get(target) ?? 0);
      if (force || getRec(target).error || age > FOCUS_THROTTLE_MS) void revalidate(target, persist);
    }
    const onVisible = () => maybe(false);
    const onOnline = () => maybe(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [url, persist]);

  // Mutations elsewhere in the app announce themselves on the data-changed bus.
  useEffect(() => {
    if (!url || !domainKey) return;
    const target = url;
    const wanted = domainKey.split(",");
    function onChanged(e: Event) {
      const changed: string[] = (e as CustomEvent).detail?.domains || [];
      if (changed.some((d) => wanted.includes(d))) void revalidate(target, persist);
    }
    window.addEventListener(DATA_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, onChanged);
  }, [url, domainKey, persist]);

  const mutate = useCallback(
    (next: T | null | ((prev: T | null) => T | null)) => (url ? mutateApi<T>(url, next) : null),
    [url],
  );

  return useMemo(() => {
    const own = rec.data as T | null;
    const usePrev = own == null && keepPrevious && previous != null && !rec.error;
    const data = usePrev ? (previous as T) : own;
    return {
      data,
      error: rec.error,
      // Before the effect has started the request there is no data, no error
      // and nothing in flight yet — that is still "loading", not "empty".
      loading: !!url && data == null && !rec.error,
      fetching: rec.fetching,
      fetchedAt: usePrev ? null : rec.at,
      isPrevious: usePrev,
      refresh,
      mutate,
    };
  }, [rec, previous, keepPrevious, url, refresh, mutate]);
}
