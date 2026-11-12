"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/app/features-provider";
import { apiFetch, ApiError, apiErrorMessage } from "@/lib/use-api";
import { emitDataChanged } from "@/lib/capture-context";

/**
 * One chat turn, end to end — the only place that talks to POST /api/chat.
 * The composer, the check-in chip and the `?msg=` auto-send all go through
 * `send`, so they share the same lock, error handling and recovery.
 *
 * What it guarantees:
 *  - One turn at a time. The lock is a ref, taken synchronously, so a double
 *    tap cannot start two turns between renders.
 *  - A refusal (4xx: rate limit, bad session) shows the server's own words at
 *    once and hands the text back; it never enters the reconnect path.
 *  - A stream that ends without its `done` frame — connection cut, phone
 *    locked, proxy gave up — keeps the text already on screen and polls the
 *    session for the reply the server went on to persist.
 *  - Recovery finds the reply by WHEN the message was sent, not by its text
 *    (see findTurn), so an identical earlier question can't hand back its
 *    old answer.
 *  - Coming back to a thread whose last message is still being answered
 *    (`resumePending`) waits for that reply the same way.
 */

export interface ToolNotification {
  type: string;
  message: string;
  data?: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  displayText: string | null;
  toolNotifications?: ToolNotification[];
}

/** A row as GET /api/chat/sessions/[id] returns it. */
export interface ServerMessage {
  id: string;
  role: string;
  displayText: string | null;
  createdAt: string;
}

// --- Server clock -------------------------------------------------------------

/**
 * Server time minus this device's time, learned from the `Date` header of
 * chat responses. Message timestamps are the server's; a phone clock that is
 * minutes off must not decide which message is "the one I just sent".
 * The header is stamped before the response travels, so the estimate errs
 * early by the latency plus up to a second — never late.
 */
let serverOffsetMs: number | null = null;

function noteServerTime(res: Response) {
  const header = res.headers.get("date");
  const at = header ? Date.parse(header) : NaN;
  if (!Number.isNaN(at)) serverOffsetMs = at - Date.now();
}

function toServerTime(clientMs: number): number {
  return clientMs + (serverOffsetMs ?? 0);
}

/** How far before "sent" a stored message may be dated and still count as it. */
function skewAllowanceMs(): number {
  // Calibrated: only header rounding and app-vs-database clock drift remain.
  // Uncalibrated (no Date header ever seen): trust the device clock loosely.
  return serverOffsetMs == null ? 120_000 : 5_000;
}

/** `apiFetch` (401 → login) for the chat endpoints; also keeps the server clock. */
export async function chatFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await apiFetch(input, init);
  noteServerTime(res);
  return res;
}

/** Fetch + parse; throws ApiError carrying the server's `error` string. */
export async function chatJson<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await chatFetch(input, init);
  } catch {
    throw new ApiError("", 0);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(errorText(body), res.status, body);
  return body as T;
}

function errorText(body: unknown): string {
  return body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string"
    ? (body as { error: string }).error
    : "";
}

// --- Thread helpers -----------------------------------------------------------

export function toThread(rows: ServerMessage[]): ChatMessage[] {
  return rows
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ id: m.id, role: m.role as "user" | "assistant", displayText: m.displayText }));
}

const hasText = (m: { displayText: string | null }) => !!(m.displayText || "").trim();

/**
 * The thread ends on a user message nothing has answered — a reply may still
 * be on its way. (Empty assistant rows are the server's placeholder for a
 * turn in progress, so they don't count as an answer.)
 */
export function tailAwaitsReply(messages: Array<{ role: string; displayText: string | null }>): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return true;
    if (m.role === "assistant" && hasText(m)) return false;
  }
  return false;
}

/** A turn older than this is not "still replying", whatever the rows say. */
const PENDING_MAX_AGE_MS = 10 * 60_000;
/** Without a placeholder row the turn is either seconds old or dead. */
const PENDING_NO_PLACEHOLDER_MS = 20_000;

type Pending = "answered" | "pending" | "dead";

/** Where the last user message of a server thread stands. */
function pendingState(rows: ServerMessage[], serverNow: number): Pending {
  const thread = rows.filter((m) => m.role === "user" || m.role === "assistant");
  let userIdx = -1;
  for (let i = thread.length - 1; i >= 0; i--) {
    if (thread[i].role === "user") { userIdx = i; break; }
  }
  if (userIdx < 0) return "answered";
  // The route creates the (empty) assistant row right after storing the user
  // message and fills it in when the turn completes; a failed turn deletes it.
  const next = thread[userIdx + 1];
  if (next && hasText(next)) return "answered";
  const age = serverNow - Date.parse(thread[userIdx].createdAt);
  if (!(age < PENDING_MAX_AGE_MS)) return "dead";
  if (!next && age > PENDING_NO_PLACEHOLDER_MS) return "dead";
  return "pending";
}

/** Server-side "is a reply to this thread still being generated right now?" */
export function isReplyPending(rows: ServerMessage[]): boolean {
  return pendingState(rows, toServerTime(Date.now())) === "pending";
}

interface TurnLookup {
  /** The stored user message of this turn was found. */
  stored: boolean;
  /** Its completed reply, once there is one. */
  reply: ServerMessage | null;
  /** Stored, but no assistant row follows: not started yet, or the turn failed and was cleaned up. */
  orphaned: boolean;
}

/**
 * Find THIS turn in the stored thread. The server sends no id for the user
 * message it stores, so the turn is identified as: the newest user row with
 * the sent text that (a) is not a row this screen already knew before
 * sending and (b) was created no earlier than the moment of sending, in
 * server time. Its reply is the assistant row directly after it.
 */
function findTurn(rows: ServerMessage[], sentText: string, sentAtServer: number, known: Set<string>): TurnLookup {
  const thread = rows.filter((m) => m.role === "user" || m.role === "assistant");
  const earliest = sentAtServer - skewAllowanceMs();
  let userIdx = -1;
  for (let i = thread.length - 1; i >= 0; i--) {
    const m = thread[i];
    if (m.role !== "user") continue;
    const at = Date.parse(m.createdAt);
    // Rows are in time order: once past the send moment nothing older can match.
    if (!(at >= earliest)) break;
    if (!known.has(m.id) && (m.displayText || "").trim() === sentText) { userIdx = i; break; }
  }
  if (userIdx < 0) return { stored: false, reply: null, orphaned: false };
  const next = thread[userIdx + 1];
  if (!next || next.role !== "assistant") return { stored: true, reply: null, orphaned: !next };
  return { stored: true, reply: hasText(next) ? next : null, orphaned: false };
}

// --- SSE ----------------------------------------------------------------------

type StreamEnd =
  | { kind: "done"; finalText?: string }
  | { kind: "error"; message: string }
  /** Ended, or broke, without a `done` frame. */
  | { kind: "cut" };

async function readChatStream(
  res: Response,
  on: { bytes: () => void; text: (chunk: string) => void; tool: (n: ToolNotification) => void },
): Promise<StreamEnd> {
  const reader = res.body?.getReader();
  if (!reader) return { kind: "cut" };
  const decoder = new TextDecoder();
  let buffer = "";
  let end: StreamEnd | null = null;

  const handleLine = (line: string) => {
    if (!line.startsWith("data: ")) return; // keepalive comments, blank separators
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(line.slice(6));
    } catch {
      return; // malformed frame
    }
    if (typeof data.text === "string" && data.text) on.text(data.text);
    if (data.tool) on.tool(data.tool as ToolNotification);
    if (data.done) {
      // finalText arrives when the server corrected the status marker
      // (a [STATUS:done] on a turn that changed nothing).
      end = { kind: "done", finalText: typeof data.finalText === "string" ? data.finalText : undefined };
    } else if (typeof data.error === "string" && data.error) {
      end = { kind: "error", message: data.error };
    }
  };

  try {
    while (!end) {
      const { done, value } = await reader.read();
      if (done) break;
      on.bytes();
      // SSE frames can straddle chunk boundaries. Splitting each chunk in
      // isolation drops any frame that got cut in half — which the `done`
      // frame can be, since it carries the corrected message text.
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) handleLine(line);
    }
    if (!end && buffer) handleLine(buffer);
  } catch {
    // Connection cut or aborted mid-read — whatever arrived stays.
  } finally {
    reader.cancel().catch(() => {});
  }
  return end ?? { kind: "cut" };
}

// --- Hook ---------------------------------------------------------------------

const POLL_MS = 2500;
/** Polls made in the foreground before giving up (~2.5 min; background time is free). */
const MAX_POLLS = 60;
/** Polls without the user message showing up before concluding it never arrived. */
const MAX_POLLS_UNSTORED = 8;
/** The server sends a keepalive every 15s; this long without a byte means the stream is dead. */
const STALL_MS = 45_000;
/** Screens that show what the coach's tools can change. */
const TOOL_DOMAINS = ["plan", "activities", "calendar"];

let localId = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${++localId}`;

export function useChatStream({
  initialMessages,
  onRestoreDraft,
}: {
  initialMessages: ChatMessage[];
  /** A message that was not delivered goes back into the composer. */
  onRestoreDraft: (text: string) => void;
}) {
  const t = useT();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [streamingText, setStreamingText] = useState("");
  const [streamingNotifications, setStreamingNotifications] = useState<ToolNotification[]>([]);
  const [sending, setSending] = useState(false);
  /** Why the last send was refused, shown above the composer. */
  const [notice, setNotice] = useState<string | null>(null);

  const lockRef = useRef(false);
  const mountedRef = useRef(true);
  const hasSentRef = useRef(false);
  const firstSentAtRef = useRef<number | null>(null);
  /** Server ids of rows this screen has already been given. */
  const knownIdsRef = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const lastByteRef = useRef(0);
  const wakeRef = useRef<(() => void) | null>(null);
  const tRef = useRef(t);
  const restoreRef = useRef(onRestoreDraft);
  useEffect(() => {
    tRef.current = t;
    restoreRef.current = onRestoreDraft;
  }, [t, onRestoreDraft]);

  useEffect(() => {
    mountedRef.current = true;
    for (const m of initialMessages) knownIdsRef.current.add(m.id);

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Back in the foreground: wake a sleeping poll at once, and give a
      // stream that was frozen with the page one keepalive's time to prove
      // it survived before the stall check may cut it.
      lastByteRef.current = Math.max(lastByteRef.current, Date.now() - (STALL_MS - 20_000));
      wakeRef.current?.();
    };
    document.addEventListener("visibilitychange", onVisible);

    const stallCheck = setInterval(() => {
      if (!abortRef.current || document.visibilityState !== "visible") return;
      if (Date.now() - lastByteRef.current > STALL_MS) abortRef.current.abort();
    }, 5000);

    return () => {
      mountedRef.current = false;
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(stallCheck);
      abortRef.current?.abort();
      wakeRef.current?.();
    };
    // Mount/unmount only — initialMessages is the server-rendered seed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Wait one poll interval — in the foreground. While the app is hidden this
   * sleeps without a timer and resumes the moment it is visible again.
   * Resolves false once the screen is gone.
   */
  const nextPoll = useCallback(async (): Promise<boolean> => {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, POLL_MS);
      wakeRef.current = () => { clearTimeout(timer); resolve(); };
    });
    while (mountedRef.current && document.visibilityState !== "visible") {
      await new Promise<void>((resolve) => { wakeRef.current = resolve; });
    }
    wakeRef.current = null;
    return mountedRef.current;
  }, []);

  /** The stored thread, `null` on a transient failure, "gone" when polling is pointless. */
  const fetchThread = useCallback(async (sid: string): Promise<ServerMessage[] | null | "gone"> => {
    try {
      const res = await chatFetch(`/api/chat/sessions/${sid}`, { cache: "no-store" });
      if (res.status === 401 || res.status === 404) return "gone";
      if (!res.ok) return null;
      const data = await res.json();
      return (data.messages || []) as ServerMessage[];
    } catch {
      return null;
    }
  }, []);

  /**
   * The phone locked or the user switched apps mid-reply: the browser cut
   * the stream, but the server keeps generating and persists the reply.
   * Poll the session until that reply appears (or the request evidently
   * never arrived), instead of showing "Something went wrong".
   */
  const recoverReply = useCallback(
    async (sid: string, sentText: string, sentAtServer: number, known: Set<string>, partial: string): Promise<ServerMessage | null> => {
      setStreamingText(`${partial ? partial + "\n\n" : ""}_${tRef.current("chat.reconnecting")}_`);
      let sawUserMessage = false;
      let orphanedPolls = 0;
      for (let poll = 1; poll <= MAX_POLLS; poll++) {
        if (!(await nextPoll())) return null;
        const rows = await fetchThread(sid);
        if (rows === "gone") return null;
        if (!rows) continue; // transient — poll again
        const turn = findTurn(rows, sentText, sentAtServer, known);
        if (!turn.stored) {
          // Not stored yet: either still in flight or it never reached the
          // server. Give it a few rounds, then hand the text back.
          if (sawUserMessage || poll >= MAX_POLLS_UNSTORED) return null;
          continue;
        }
        sawUserMessage = true;
        if (turn.reply) return turn.reply;
        // Stored with no assistant row behind it, twice running: the turn
        // failed server-side and its placeholder was removed.
        if (turn.orphaned && ++orphanedPolls >= 2) return null;
        if (!turn.orphaned) orphanedPolls = 0;
      }
      return null;
    },
    [nextPoll, fetchThread],
  );

  /**
   * Send one message and see the turn through. `ensureSession` supplies the
   * session id (creating the session if need be); it may throw an ApiError.
   */
  const send = useCallback(
    async (rawText: string, ensureSession: () => Promise<string>): Promise<void> => {
      const text = rawText.trim();
      if (!text || lockRef.current) return;
      lockRef.current = true;
      setSending(true);
      setNotice(null);
      setStreamingText("");
      setStreamingNotifications([]);

      const sentAt = Date.now();
      hasSentRef.current = true;
      firstSentAtRef.current ??= sentAt;
      const known = new Set(knownIdsRef.current);
      const userMsgId = nextId("temp");
      setMessages((prev) => [...prev, { id: userMsgId, role: "user", displayText: text }]);

      let accumulated = "";
      const notifications: ToolNotification[] = [];
      const withTools = () => (notifications.length > 0 ? [...notifications] : undefined);

      /** Nothing was delivered: take the bubble back, say why, return the text. */
      const refuse = (reason: string) => {
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
        setNotice(reason);
        restoreRef.current(text);
      };
      const append = (msg: ChatMessage) => setMessages((prev) => [...prev, msg]);

      try {
        let sid: string;
        try {
          sid = await ensureSession();
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 401)) refuse(apiErrorMessage(e, tRef.current("chat.sendFailed")));
          return;
        }

        const ctrl = new AbortController();
        let end: StreamEnd = { kind: "cut" };
        // From here the stall check watches the request: the wait for the
        // response counts as silence too (a connection that died while the
        // phone slept can hang instead of failing).
        lastByteRef.current = Date.now();
        abortRef.current = ctrl;
        try {
          let res: Response | null = null;
          try {
            res = await chatFetch("/api/chat", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ message: text, sessionId: sid }),
              signal: ctrl.signal,
            });
          } catch {
            // No answer at all. Known to be offline: it never left the phone,
            // so say so now rather than "reconnecting" to nothing.
            if (typeof navigator !== "undefined" && navigator.onLine === false) {
              refuse(tRef.current("chat.offline"));
              return;
            }
            // Otherwise the connection died while the server was preparing
            // the turn — it may well have the message. Recovery finds out.
          }

          if (res) {
            if (res.status === 401) return; // apiFetch is already on its way to /login
            // Gateway errors (502/503/504) come from the proxy while the app
            // may still be working on the turn — those go to recovery. Anything
            // else that isn't a stream is the server saying no: show its words.
            const gateway = res.status >= 502 && res.status <= 504;
            if (!res.ok && !gateway) {
              const reason = errorText(await res.json().catch(() => null));
              refuse(reason || tRef.current("chat.sendFailed"));
              return;
            }
            if (res.ok) {
              lastByteRef.current = Date.now();
              end = await readChatStream(res, {
                bytes: () => { lastByteRef.current = Date.now(); },
                text: (chunk) => {
                  accumulated += chunk;
                  setStreamingText(accumulated);
                },
                tool: (n) => {
                  notifications.push(n);
                  setStreamingNotifications([...notifications]);
                },
              });
            }
          }
        } finally {
          abortRef.current = null;
        }
        if (!mountedRef.current) return;

        if (end.kind === "done") {
          const finalText = end.finalText ?? accumulated;
          append({ id: nextId("assistant"), role: "assistant", displayText: finalText || null, toolNotifications: withTools() });
        } else if (end.kind === "error") {
          // The server gave up on the turn. What it had already said stays.
          if (accumulated.trim() || notifications.length > 0) {
            append({ id: nextId("partial"), role: "assistant", displayText: accumulated || null, toolNotifications: withTools() });
          }
          append({ id: nextId("error"), role: "assistant", displayText: `${tRef.current("chat.errorPrefix")} ${end.message}` });
        } else {
          // A cut connection is the common case on a phone (screen off, app
          // switch) — the reply is usually sitting in the session already.
          const reply = await recoverReply(sid, text, toServerTime(sentAt), known, accumulated);
          if (!mountedRef.current) return;
          if (reply) {
            knownIdsRef.current.add(reply.id);
            append({ id: reply.id, role: "assistant", displayText: reply.displayText, toolNotifications: withTools() });
          } else {
            // Never blank what was already on screen.
            if (accumulated.trim() || notifications.length > 0) {
              append({ id: nextId("partial"), role: "assistant", displayText: accumulated || null, toolNotifications: withTools() });
            }
            append({ id: nextId("error"), role: "assistant", displayText: tRef.current("chat.replyLost") });
            restoreRef.current(text); // hand the message back for a one-tap resend
          }
        }
        if (notifications.length > 0) emitDataChanged(TOOL_DOMAINS);
      } finally {
        setStreamingText("");
        setStreamingNotifications([]);
        lockRef.current = false;
        setSending(false);
      }
    },
    [recoverReply],
  );

  /**
   * The thread was opened while its last message is still being answered
   * (the user left mid-reply and came back). Hold the composer's Send and
   * poll until the reply lands, the turn turns out dead, or the cap is hit.
   * Pass the rows if they were just fetched. Resolves true if a reply landed.
   */
  const resumePending = useCallback(
    async (sid: string, rows?: ServerMessage[]): Promise<boolean> => {
      if (lockRef.current || hasSentRef.current) return false;
      lockRef.current = true; // before the first await: a send can't slip in between
      try {
        let current: ServerMessage[] | null | "gone" = rows ?? (await fetchThread(sid));
        if (!mountedRef.current || !current || current === "gone") return false;
        let state = pendingState(current, toServerTime(Date.now()));
        if (state === "pending") {
          setSending(true);
          setStreamingText(`_${tRef.current("chat.stillReplying")}_`);
          for (let poll = 1; poll <= MAX_POLLS && state === "pending"; poll++) {
            if (!(await nextPoll())) return false;
            const next = await fetchThread(sid);
            if (next === "gone") return false;
            if (!next) continue;
            current = next;
            state = pendingState(next, toServerTime(Date.now()));
          }
        }
        if (state !== "answered") return false;
        // Nothing was sent from here meanwhile (the lock is held), so the
        // stored thread is the whole truth.
        const thread = toThread(current);
        for (const m of thread) knownIdsRef.current.add(m.id);
        setMessages((prev) => {
          const have = new Set(prev.map((m) => m.id));
          return thread.every((m) => have.has(m.id)) ? prev : thread;
        });
        return true;
      } finally {
        setStreamingText("");
        setSending(false);
        lockRef.current = false;
      }
    },
    [nextPoll, fetchThread],
  );

  /** Stored history that arrived after mount goes in front of anything typed since. */
  const loadHistory = useCallback((rows: ServerMessage[]) => {
    // If a message was already sent from here, its stored copy (and anything
    // after it) is represented by the local bubbles — don't show it twice.
    const cutoff = firstSentAtRef.current == null ? Infinity : toServerTime(firstSentAtRef.current) - skewAllowanceMs();
    const history = toThread(rows.filter((m) => Date.parse(m.createdAt) < cutoff));
    if (history.length === 0) return;
    for (const m of history) knownIdsRef.current.add(m.id);
    setMessages((prev) => {
      const have = new Set(prev.map((m) => m.id));
      return [...history.filter((m) => !have.has(m.id)), ...prev];
    });
  }, []);

  /**
   * The proactive opener. Generating it takes seconds; if the user has
   * started a turn in the meantime it would land out of order (after their
   * message, or in the middle of the reply), so it is dropped — it is stored
   * with the session and shows in its place the next time the thread loads.
   */
  const appendOpener = useCallback((text: string) => {
    if (hasSentRef.current || lockRef.current) return;
    setMessages((prev) => [...prev, { id: nextId("opener"), role: "assistant", displayText: text }]);
  }, []);

  return {
    messages,
    streamingText,
    streamingNotifications,
    sending,
    notice,
    clearNotice: useCallback(() => setNotice(null), []),
    /** A turn (or a resume) holds the lock right now — synchronous, for event handlers. */
    isBusy: useCallback(() => lockRef.current, []),
    send,
    resumePending,
    loadHistory,
    appendOpener,
  };
}
