"use client";

import { useT, useLang } from "@/app/features-provider";
import { fmtDate, SPEECH_LOCALE, type Lang } from "@/lib/i18n";

import { useState, useEffect, useRef, useCallback, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { DesktopNavLinks, HEADER_WIDE } from "@/app/nav";
import { LoadError } from "@/app/components/load-state";
import { ChatMarkdown } from "./markdown";
import { useLiveSpeech } from "@/lib/live-speech";
import { useApi, apiFetch, ApiError, jsonInit } from "@/lib/use-api";
import { emitToast } from "@/lib/toast";
import {
  useChatStream,
  chatJson,
  isReplyPending,
  tailAwaitsReply,
  type ChatMessage as Message,
  type ServerMessage,
  type ToolNotification,
} from "./use-chat-stream";

interface SessionItem {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
}

const noopSubscribe = () => () => {};

function formatTime(iso: string, lang: Lang): string {
  return fmtDate(iso, lang, { day: "numeric", month: "short" });
}

function ToolNotificationBadge({ notification }: { notification: ToolNotification }) {
  const icons: Record<string, string> = {
    health_logged: "\u2764\ufe0f",
    activity_logged: "\ud83c\udfc3",
    plan_adjusted: "\ud83d\udd27",
    plan_created: "\ud83d\udcdd",
    plan_modified: "\ud83d\udd27",
    plan_adjusted_partial: "\u26a0\ufe0f",
    plan_modified_partial: "\u26a0\ufe0f",
  };

  // Partial applications must not read as a clean success \u2014 a green tick on a
  // change that only half landed is what made silent failures invisible.
  const partial = notification.type.endsWith("_partial");

  return (
    <div
      className={`flex items-center gap-2 border-2 rounded-lg px-3 py-1.5 text-xs font-bold mb-1 ${
        partial
          ? "bg-clay-soft border-clay text-clay"
          : "bg-sprout border-ink text-ink"
      }`}
    >
      <span>{icons[notification.type] || "\u2705"}</span>
      <span>{notification.message}</span>
    </div>
  );
}

function parseStatus(text: string): { cleanText: string; statusType: string | null; statusText: string | null } {
  const match = text.match(/\[STATUS:(question|done|info)\](.*?)\[\/STATUS\]/);
  if (!match) return { cleanText: text, statusType: null, statusText: null };
  return {
    cleanText: text.replace(match[0], "").trim(),
    statusType: match[1],
    statusText: match[2],
  };
}

const statusStyles: Record<string, { bg: string; icon: string }> = {
  question: { bg: "bg-sun-soft border-2 border-sun text-ink", icon: "\uD83D\uDFE1" },
  done: { bg: "bg-sprout border-2 border-ink text-ink", icon: "\uD83D\uDFE2" },
  info: { bg: "bg-sky-soft border-2 border-ink text-ink", icon: "\uD83D\uDD35" },
};

function StatusStrip({ type, text }: { type: string; text: string }) {
  const style = statusStyles[type] || statusStyles.info;
  return (
    <div className={`${style.bg} rounded-lg px-3 py-1.5 mt-2 flex items-center gap-2`}>
      <span className="text-xs flex-shrink-0">{style.icon}</span>
      <span className="text-xs font-bold">{text}</span>
    </div>
  );
}

function MessageBubble({ msg }: { msg: Message }) {
  if (msg.role === "user") {
    return (
      <div className="flex justify-end mb-3">
        <div className="max-w-[85%] bg-sprout border-2 border-ink rounded-2xl rounded-br-md px-4 py-2.5">
          <p className="text-sm text-ink whitespace-pre-wrap">{msg.displayText}</p>
        </div>
      </div>
    );
  }

  const { cleanText, statusType, statusText } = msg.displayText
    ? parseStatus(msg.displayText)
    : { cleanText: null, statusType: null, statusText: null };

  // Placeholder assistant rows with no content (left behind when a stream
  // died mid-request) render as bare avatars — hide them entirely.
  if (!cleanText && (!msg.toolNotifications || msg.toolNotifications.length === 0)) {
    return null;
  }

  return (
    <div className="flex gap-2 mb-3 items-start">
      <div className="w-7 h-7 rounded-full border-2 border-ink flex-shrink-0 mt-0.5 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-64.png" alt="" className="w-full h-full" />
      </div>
      <div className="max-w-[85%] space-y-1">
        {msg.toolNotifications?.map((n, i) => (
          <ToolNotificationBadge key={i} notification={n} />
        ))}
        {cleanText && (
          <div className="bg-card border-2 border-ink rounded-2xl rounded-bl-md shadow-[2px_2px_0_var(--color-shade)] px-4 py-2.5">
            <ChatMarkdown text={cleanText} />
            {statusType && statusText && (
              <StatusStrip type={statusType} text={statusText} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SessionSidebar({
  sessions,
  error,
  onRetry,
  currentId,
  open,
  onClose,
  basePath,
  title,
}: {
  /** null until the list has loaded once. */
  sessions: SessionItem[] | null;
  error: ApiError | null;
  onRetry: () => void;
  currentId: string | null;
  open: boolean;
  onClose: () => void;
  basePath: string;
  title: string;
}) {
  const t = useT();
  const lang = useLang();
  const router = useRouter();

  return (
    <>
      {/* Overlay */}
      {open && (
        <div className="fixed inset-0 bg-ink/40 z-40" onClick={onClose} />
      )}
      {/* Panel */}
      <div
        inert={!open}
        className={`fixed top-0 left-0 h-full w-72 bg-paper border-r-2 border-ink z-50 flex flex-col transform transition-transform ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="safe-top px-4 pb-3 border-b-2 border-shade flex items-center justify-between flex-shrink-0">
          <h2 className="font-extrabold text-sm text-ink">{title}</h2>
          <button type="button" onClick={onClose} className="tap-target text-moss hover:text-ink text-lg leading-none px-1" aria-label={t("common.close")}>
            &times;
          </button>
        </div>
        <div className="p-2 border-b-2 border-shade flex-shrink-0">
          <button
            type="button"
            onClick={() => { router.push(`${basePath}?new=${Date.now()}`); onClose(); }}
            className="btn-brocco w-full text-left px-3 py-2.5 text-sm"
          >
            {t("chat.newConversation")}
          </button>
        </div>
        <div className="overflow-y-auto flex-1 min-h-0">
          {/* A failed load is not "no conversations". */}
          {!sessions && error && (
            <div className="p-3">
              <LoadError error={error} onRetry={onRetry} compact />
            </div>
          )}
          {!sessions && !error && (
            <div className="py-8 text-center" role="status" aria-label={t("common.loading")}>
              <span className="inline-block w-5 h-5 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
            </div>
          )}
          {sessions?.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => { router.push(`${basePath}/${s.id}`); onClose(); }}
              className={`w-full text-left px-4 py-3 border-b border-shade hover:bg-ghost transition-colors ${
                s.id === currentId ? "bg-ghost" : ""
              }`}
            >
              <p className="text-sm font-bold text-ink truncate">
                {s.title === "New conversation" ? t("chat.untitled") : s.title === "Kitchen chat" ? t("chat.kitchenUntitled") : s.title}
              </p>
              <p className="text-xs text-sage mt-0.5">{formatTime(s.updatedAt, lang)}</p>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export default function ChatUI({
  sessionId: initialSessionId,
  initialMessages,
  autoMessage,
  draftMessage,
  forceNewSession = false,
  mode = "coach",
}: {
  sessionId: string | null;
  initialMessages: Message[];
  autoMessage?: string;
  /** Pre-fills the composer WITHOUT sending — the user finishes the sentence. */
  draftMessage?: string;
  /** Start a fresh thread instead of continuing the live one. */
  forceNewSession?: boolean;
  mode?: "coach" | "kitchen";
}) {
  const kitchen = mode === "kitchen";
  const t = useT();
  const lang = useLang();
  const basePath = kitchen ? "/kitchen/chat" : "/chat";
  const sessionsUrl = `/api/chat/sessions${kitchen ? "?type=kitchen" : ""}`;
  const sessionBody = kitchen ? { type: "kitchen" } : {};
  // No session and nothing to show yet: this mount has to find (or create)
  // the thread itself.
  const fresh = !initialSessionId && initialMessages.length === 0;

  const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
  const [input, setInput] = useState(draftMessage || "");
  // A message that didn't get through comes back to the composer. The
  // textarea stays editable during a turn, so keep whatever was typed since.
  const restoreDraft = useCallback((text: string) => {
    setInput((cur) => (cur.trim() ? `${text}\n${cur}` : text));
  }, []);
  // The whole turn — lock, SSE, errors, recovery — lives in useChatStream;
  // the composer, the check-in chip and ?msg= auto-send all go through it.
  const stream = useChatStream({ initialMessages, onRestoreDraft: restoreDraft });
  const { messages, streamingText, streamingNotifications, sending, notice } = stream;

  // Finding the thread: "loading" until the session (and, for a continued
  // thread, its history) is here. A failure is an error with a retry — never
  // drawn as an empty conversation.
  const [boot, setBoot] = useState<{ state: "loading" | "ready" | "error"; error: ApiError | null }>({
    state: fresh && !autoMessage ? "loading" : "ready",
    error: null,
  });
  const [bootAttempt, setBootAttempt] = useState(0);
  // The opener takes a few seconds to generate; until the server has
  // answered (with one, or with "none due") the thread isn't known to be empty.
  const [openerPending, setOpenerPending] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const micSupported = useSyncExternalStore(noopSubscribe, () => !!window.MediaRecorder, () => false);
  const shellRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollBoxRef = useRef<HTMLDivElement>(null);
  // Follow the live stream only while the user is at the bottom. Scrolling up
  // to read detaches the auto-follow; scrolling back down re-attaches it.
  const pinnedRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micStartingRef = useRef(false);
  // Set when the recording is being thrown away (message sent mid-dictation).
  const discardRecordingRef = useRef(false);
  const goneRef = useRef(false);
  const audioChunksRef = useRef<Blob[]>([]);
  // Text in the composer before dictation started — live words append to it.
  const baseInputRef = useRef("");
  const autoSentRef = useRef(false);

  // Live word-by-word feedback while recording (Whisper still does the
  // real transcription on stop; this is what makes dictation feel alive).
  const onLiveText = useCallback((text: string) => {
    setInput(baseInputRef.current ? `${baseInputRef.current} ${text}` : text);
  }, []);
  const liveSpeech = useLiveSpeech(onLiveText, { locale: SPEECH_LOCALE[lang] });

  // Sidebar list: cached, revalidated on focus, a failure is an error.
  const sessionList = useApi<{ sessions: SessionItem[] }>(sessionsUrl);
  const refreshSessions = sessionList.refresh;
  useEffect(() => {
    // A thread was just created here — the cached list doesn't have it yet.
    if (sessionId && sessionId !== initialSessionId) void refreshSessions();
  }, [sessionId, initialSessionId, refreshSessions]);

  // Auto-grow the composer whenever its value changes — after the DOM has
  // the new value, so scrollHeight is measured on the real content. (The
  // old inline resize measured before React re-rendered: a dictated
  // message stayed one line tall.)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
    // While dictating, keep the newest words in view once the cap is hit
    if (recording) el.scrollTop = el.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input]);

  // Leaving the screen mid-dictation must not leave the microphone open (the
  // OS keeps showing its recording indicator until every track is stopped).
  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null; // nothing to transcribe into any more
        recorder.onerror = null;
        try { if (recorder.state !== "inactive") recorder.stop(); } catch { /* already stopped */ }
      }
      micStreamRef.current?.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    };
  }, []);

  async function toggleRecording() {
    if (recording) {
      // Stop recording — MediaRecorder.onstop will handle transcription
      mediaRecorderRef.current?.stop();
      return;
    }
    if (micStartingRef.current) return; // permission prompt still open
    micStartingRef.current = true;

    let mic: MediaStream | null = null;
    // Every way out of a recording goes through here: the tracks are what
    // holds the microphone, not the recorder.
    const releaseMic = () => {
      mic?.getTracks().forEach((track) => track.stop());
      if (micStreamRef.current === mic) micStreamRef.current = null;
    };

    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (goneRef.current) {
        // The screen was left while the permission prompt was up.
        releaseMic();
        return;
      }
      micStreamRef.current = mic;
      const recorder = new MediaRecorder(mic, {
        mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4",
      });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onerror = () => {
        // The recorder died (device unplugged, OS took the mic). `stop` may
        // or may not follow, so finish here and keep the live words.
        recorder.onstop = null;
        releaseMic();
        mediaRecorderRef.current = null;
        setRecording(false);
        liveSpeech.stop();
        emitToast({ text: t("chat.micUnavailable"), kind: "error" });
      };

      recorder.onstop = async () => {
        // Stop all tracks to release mic
        releaseMic();
        mediaRecorderRef.current = null;
        setRecording(false);
        const liveText = liveSpeech.stop();

        if (discardRecordingRef.current) {
          // Sent mid-dictation: those words are already on their way.
          discardRecordingRef.current = false;
          return;
        }

        const chunks = audioChunksRef.current;
        if (chunks.length === 0) return;

        const blob = new Blob(chunks, { type: recorder.mimeType });
        setTranscribing(true);

        // The live transcript covers for Whisper when it comes back empty or
        // the request fails; with neither, say so instead of doing nothing.
        const fallBackToLive = (failure: string | null) => {
          const base = baseInputRef.current;
          if (liveText) setInput(base ? `${base} ${liveText}` : liveText);
          else if (failure) emitToast({ text: failure, kind: "error" });
        };

        try {
          const form = new FormData();
          form.append("audio", blob, `recording.${recorder.mimeType.includes("webm") ? "webm" : "mp4"}`);

          const res = await apiFetch("/api/voice/transcribe", { method: "POST", body: form });
          const data: { text?: string; error?: string } | null = await res.json().catch(() => null);
          if (res.ok) {
            // Whisper is the source of truth.
            const finalText = (data?.text || "").trim() || liveText;
            const base = baseInputRef.current;
            if (finalText) setInput(base ? `${base} ${finalText}` : finalText);
          } else if (res.status !== 401) {
            fallBackToLive(data?.error || t("chat.transcribeFailed"));
          }
        } catch {
          fallBackToLive(t("chat.transcribeFailed"));
        } finally {
          setTranscribing(false);
          inputRef.current?.focus();
        }
      };

      baseInputRef.current = input.trim();
      recorder.start();
      liveSpeech.start();
      setRecording(true);
    } catch (e) {
      // Permission refused, no microphone, or no usable recording format.
      releaseMic();
      mediaRecorderRef.current = null;
      const name = e instanceof DOMException ? e.name : "";
      const denied = name === "NotAllowedError" || name === "SecurityError";
      emitToast({ text: t(denied ? "chat.micDenied" : "chat.micUnavailable"), kind: "error" });
    } finally {
      micStartingRef.current = false;
    }
  }

  // Instant, not smooth: a smooth animation is still mid-flight when the next
  // streaming chunk lands, so the scroll handler reads an away-from-bottom
  // position and would wrongly unpin the auto-follow.
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView();
  }, []);

  useEffect(() => {
    if (pinnedRef.current) scrollToBottom();
  }, [messages, streamingText, scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = scrollBoxRef.current;
    if (!el) return;
    // Small threshold so being a hair off the bottom still counts as pinned.
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, []);

  // On-screen keyboard. iOS (and current Android Chrome) lay the keyboard
  // OVER the page: the layout viewport — and with it 100dvh — keeps its
  // size, only the visual viewport shrinks, and the composer ends up
  // underneath. While the keyboard is up, size the chat to the visual
  // viewport and move it to where that viewport sits; hand control back to
  // CSS the moment it closes.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = shellRef.current;
    if (!vv || !el) return;
    let applied = false;
    const apply = () => {
      // Pinch-zoom shrinks the visual viewport too — that is not a keyboard.
      const keyboardUp = vv.scale <= 1.01 && window.innerHeight - vv.height > 120;
      if (keyboardUp) {
        el.style.height = `${vv.height}px`;
        el.style.top = `${Math.max(0, vv.pageTop - el.offsetTop)}px`;
        applied = true;
        if (pinnedRef.current) messagesEndRef.current?.scrollIntoView({ block: "nearest" });
      } else if (applied) {
        el.style.height = "";
        el.style.top = "";
        applied = false;
      }
    };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => {
      vv.removeEventListener("resize", apply);
      vv.removeEventListener("scroll", apply);
      el.style.height = "";
      el.style.top = "";
    };
  }, []);

  // One session request per mount, shared by the boot effect and a send
  // that beats it: two parallel POSTs could each create a thread.
  const sessionPromiseRef = useRef<Promise<{ id: string; reused?: boolean }> | null>(null);
  function openSession(): Promise<{ id: string; reused?: boolean }> {
    if (!sessionPromiseRef.current) {
      // ?msg= hand-offs and the sidebar's "New conversation" start a fresh
      // thread; otherwise the live one is continued.
      const forceNew = fresh && (forceNewSession || !!autoMessage);
      const request = chatJson<{ id: string; reused?: boolean }>(
        "/api/chat/sessions",
        jsonInit("POST", forceNew ? { forceNew: true, ...sessionBody } : sessionBody),
      ).then((data) => {
        setSessionId(data.id);
        window.history.replaceState(null, "", `${basePath}/${data.id}`);
        return data;
      });
      // A failed attempt must not be remembered — the next send or retry asks again.
      request.catch(() => {
        if (sessionPromiseRef.current === request) sessionPromiseRef.current = null;
      });
      sessionPromiseRef.current = request;
    }
    return sessionPromiseRef.current;
  }

  async function ensureSession(): Promise<string> {
    if (sessionId) return sessionId;
    return (await openSession()).id;
  }

  // Find the thread on arrival: auto-send a handed-over message, or continue
  // the live conversation (history, a reply still in flight, the opener) —
  // or, for a thread opened by id, pick up a reply that is still being written.
  useEffect(() => {
    if (!fresh) {
      // Left mid-reply and came back: the thread ends on the user's message.
      if (initialSessionId && tailAwaitsReply(initialMessages)) void stream.resumePending(initialSessionId);
      return;
    }

    if (autoMessage) {
      // Once per mount, whatever re-runs the effect: sending is not idempotent.
      if (autoSentRef.current) return;
      autoSentRef.current = true;
      void stream.send(autoMessage, ensureSession);
      return;
    }

    let cancelled = false;
    async function initSession() {
      let sid: string;
      try {
        // Continue the live thread — or, from the sidebar button, start a new one
        const data = await openSession();
        if (cancelled) return;
        sid = data.id;

        let replyPending = false;
        if (data.reused) {
          // Load the existing messages of the continued thread
          const sess = await chatJson<{ messages?: ServerMessage[] }>(`/api/chat/sessions/${sid}`, { cache: "no-store" });
          if (cancelled) return;
          const rows = sess.messages || [];
          stream.loadHistory(rows);
          // Returned while the last message is still being answered: wait
          // for that reply rather than asking for an opener on top of it.
          replyPending = isReplyPending(rows);
          if (replyPending) void stream.resumePending(sid, rows);
        }
        setBoot({ state: "ready", error: null });

        // The training-analysis opener belongs to the coach chat only.
        if (kitchen || replyPending) return;
      } catch (e) {
        // 401: apiFetch is already redirecting to /login.
        if (!cancelled && !(e instanceof ApiError && e.status === 401)) {
          setBoot({ state: "error", error: e instanceof ApiError ? e : new ApiError("", 0) });
        }
        return;
      }

      // Ask the server for an opener. The server holds the gate (one
      // analysis per day, plus a fresh one when a new workout has landed
      // since the last) and answers { skipped: true } otherwise — no
      // client-side/localStorage trigger tracking, so phone and desktop
      // stay in sync.
      setOpenerPending(true);
      try {
        const d = await chatJson<{ opener?: string }>("/api/chat/opener", jsonInit("POST", { sessionId: sid }));
        // appendOpener drops it if the user has started a turn meanwhile.
        if (!cancelled && d.opener) stream.appendOpener(d.opener);
      } catch {
        // Non-critical, user can still type
      } finally {
        if (!cancelled) setOpenerPending(false);
      }
    }
    void initSession();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootAttempt]);

  function retryBoot() {
    setBoot({ state: "loading", error: null });
    setBootAttempt((n) => n + 1);
  }

  function handleSend(preset?: unknown) {
    // Called from onClick (event) or with a preset string (check-in chip).
    const fromComposer = typeof preset !== "string";
    const text = (fromComposer ? input : (preset as string)).trim();
    // isBusy is the synchronous lock — `sending` only catches up on the next
    // render, which a fast double tap can beat.
    if (!text || stream.isBusy()) return;

    // Stop recording if active. What was dictated is in the composer already
    // (live words); transcribing it again would put it back after sending.
    if (recording) {
      discardRecordingRef.current = fromComposer && liveSpeech.supported;
      mediaRecorderRef.current?.stop();
    }

    // The chip sends its own text — a half-written draft stays put.
    if (fromComposer) setInput("");

    // Sending always re-pins: your own message (and the reply) should come
    // into view even if you had scrolled up beforehand.
    pinnedRef.current = true;
    void stream.send(text, ensureSession);
  }

  // Enter inserts a newline (default textarea behavior).
  // Send only via the green send button.

  const threadEmpty = messages.length === 0 && !streamingText && streamingNotifications.length === 0;

  return (
    <div
      ref={shellRef}
      className="relative flex flex-col h-[calc(100vh-3.5rem)] max-md:supports-[height:100dvh]:h-[calc(100dvh-3.5rem)] md:h-screen max-w-2xl mx-auto"
    >
      {/* Header */}
      <header className={`safe-top flex items-center justify-between gap-4 px-4 pb-2 ${HEADER_WIDE} border-b-2 border-ink/10 flex-shrink-0 bg-cream/95 backdrop-blur-sm`}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => { setSidebarOpen(true); void refreshSessions(); }}
            className="tap-target text-moss hover:text-ink text-lg leading-none px-1"
            title={t("chat.conversations")}
            aria-label={t("chat.conversations")}
          >
            &#9776;
          </button>
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-64.png" alt="Brocco" className="w-6 h-6 rounded-full border-2 border-ink" />
            <span className="font-bold text-sm text-ink md:text-lg md:font-extrabold">{kitchen ? t("chat.kitchenTitle") : "brocco.run"}</span>
          </div>
        </div>
        {/* Desktop nav only */}
        <DesktopNavLinks />
      </header>

      {/* Sidebar */}
      <SessionSidebar
        sessions={sessionList.data?.sessions ?? null}
        error={sessionList.error}
        onRetry={() => void refreshSessions()}
        currentId={sessionId}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        basePath={basePath}
        title={kitchen ? t("chat.kitchenChats") : t("chat.conversations")}
      />

      {/* Messages */}
      <div ref={scrollBoxRef} onScroll={handleScroll} className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
        {/* Couldn't reach the thread — say so, never show it as empty. */}
        {boot.state === "error" && threadEmpty && <LoadError error={boot.error} onRetry={retryBoot} />}

        {boot.state !== "error" && threadEmpty && (
          boot.state === "loading" || openerPending ? (
            <div className="text-center py-16" role="status" aria-label={t("common.loading")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-192.png" alt="" className="w-16 h-16 mx-auto mb-4 rounded-full border-2 border-ink" />
              <span className="inline-block w-6 h-6 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
            </div>
          ) : !sending && (
            <div className="sticker max-w-xs mx-auto mt-10 px-5 py-6 text-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-192.png" alt="" className="w-16 h-16 mx-auto mb-3 rounded-full border-2 border-ink" />
              <p className="text-sm font-extrabold text-ink">{kitchen ? t("chat.cooking") : t("chat.emptyTitle")}</p>
              <p className="text-xs text-moss font-semibold mt-1">
                {kitchen ? t("chat.cookingSub") : t("chat.emptySub")}
              </p>
            </div>
          )
        )}

        {messages.map((msg) => (
          <MessageBubble key={msg.id} msg={msg} />
        ))}

        {/* Streaming indicator */}
        {(streamingText || streamingNotifications.length > 0) && (
          <div className="flex gap-2 mb-3 items-start">
            <div className="w-7 h-7 rounded-full border-2 border-ink flex-shrink-0 mt-0.5 overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-64.png" alt="" className="w-full h-full" />
            </div>
            <div className="max-w-[85%] space-y-1">
              {streamingNotifications.map((n, i) => (
                <ToolNotificationBadge key={i} notification={n} />
              ))}
              {streamingText && (() => {
                const { cleanText, statusType, statusText } = parseStatus(streamingText);
                // Mirror the server's grounding while streaming: a green "done"
                // strip is only honest if a tool actually wrote something, and
                // a tool notification is exactly that signal. Without this the
                // raw [STATUS:done] shows green for the tail of the stream and
                // only flips to blue once the corrected text arrives.
                const shown =
                  statusType === "done" && streamingNotifications.length === 0
                    ? "info"
                    : statusType;
                return (
                  <div className="bg-card border-2 border-ink rounded-2xl rounded-bl-md shadow-[2px_2px_0_var(--color-shade)] px-4 py-2.5">
                    <ChatMarkdown text={cleanText} />
                    {shown && statusText && (
                      <StatusStrip type={shown} text={statusText} />
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="safe-bottom px-4 pt-3 border-t-2 border-ink bg-paper flex-shrink-0">
        {/* Why the last message wasn't accepted (rate limit, offline, …) —
            the server's own words; the text itself is back in the box. */}
        {notice && (
          <div role="alert" className="flex items-start gap-2 bg-clay-soft border-2 border-clay rounded-xl px-3 py-2 mb-2">
            <p className="text-xs font-bold text-clay flex-1 min-w-0">{notice}</p>
            <button
              type="button"
              onClick={stream.clearNotice}
              aria-label={t("common.close")}
              className="tap-target text-clay font-extrabold text-sm leading-none px-1 flex-shrink-0"
            >
              &times;
            </button>
          </div>
        )}
        {!kitchen && (
          <div className="flex gap-2 mb-2">
            {/* The daily numbers used to arrive unasked as the opener; now
                they are one tap away, so the opener can simply continue. */}
            <button
              type="button"
              onClick={() => handleSend(t("chat.weekCheckinMsg"))}
              disabled={sending}
              className="tap-target text-xs font-extrabold px-3 py-1.5 rounded-full border-2 border-ink bg-sprout disabled:opacity-40"
            >
              {t("chat.weekCheckin")}
            </button>
          </div>
        )}
        <div className="flex gap-2 items-end">
          {/* Never disabled while a reply streams: disabling blurs it, which
              drops the iOS keyboard mid-conversation. Only Send is locked. */}
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={recording ? (liveSpeech.supported ? t("chat.listening") : t("chat.listeningNoLive")) : kitchen ? t("chat.kitchenPlaceholder") : t("chat.placeholder")}
            aria-label={kitchen ? t("chat.kitchenPlaceholder") : t("chat.placeholder")}
            rows={1}
            readOnly={recording}
            className={`field flex-1 resize-none ${recording ? "border-clay!" : ""}`}
            style={{ height: "auto", maxHeight: "200px", overflow: "auto" }}
          />
          {micSupported && (
            <button
              type="button"
              onClick={toggleRecording}
              disabled={transcribing}
              className={`p-2.5 flex-shrink-0 ${
                recording
                  ? "btn-danger animate-pulse"
                  : transcribing
                  ? "bg-sun-soft border-2 border-sun rounded-xl text-ink"
                  : "btn-brocco"
              } disabled:opacity-40 disabled:cursor-not-allowed`}
              title={recording ? t("chat.stopRecording") : transcribing ? t("chat.transcribing") : t("chat.voiceInput")}
              aria-label={recording ? t("chat.stopRecording") : transcribing ? t("chat.transcribing") : t("chat.voiceInput")}
            >
              {transcribing ? (
                <span className="inline-block w-5 h-5 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
              ) : (
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m-4 0h8M12 3a3 3 0 00-3 3v4a3 3 0 006 0V6a3 3 0 00-3-3z" />
                </svg>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleSend}
            disabled={sending || !input.trim()}
            aria-label={t("chat.send")}
            className="btn-brocco px-4 py-2.5 disabled:cursor-not-allowed flex-shrink-0"
          >
            {sending ? (
              <span className="inline-block w-5 h-5 border-2 border-ink/20 border-t-ink rounded-full animate-spin" />
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M12 5l7 7-7 7" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
