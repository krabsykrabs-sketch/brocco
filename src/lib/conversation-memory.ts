import Anthropic from "@anthropic-ai/sdk";
import { format } from "date-fns";
import { prisma } from "@/lib/db";
import { nowInTimezone } from "@/lib/schedule";
import { UTILITY_MODEL } from "@/lib/models";
import { renderTranscript } from "@/lib/chat-window";

const anthropic = new Anthropic();

/**
 * Cross-day conversation memory.
 *
 * Chat sessions are one-per-day, and history is loaded strictly per-session —
 * so before this existed, everything discussed yesterday (why a session was
 * missed, an injury update, a decision) was invisible today, and the coach
 * re-litigated settled topics. Finished sessions get condensed into a few
 * stored lines; the last few summaries are injected into the coach context
 * and the daily opener.
 *
 * Mid-thread memory (foldIntoRunningSummary, below) is the other half: a
 * thread now lives for days, the chat replays only its last ~40 messages,
 * and the part that slides out of that window is folded into
 * ChatSession.runningSummary instead of being forgotten while the thread is
 * still open. When the thread finally closes, its stored summary is built
 * from that running summary plus the not-yet-folded tail.
 */

/** The instant of the user's local midnight (start of their today). */
async function localDayStart(userId: string): Promise<Date> {
  const profile = await prisma.userProfile.findUnique({
    where: { userId },
    select: { timezone: true },
  });
  const localNow = nowInTimezone(profile?.timezone || "Europe/Berlin");
  const [hh, mm] = localNow.slice(11, 16).split(":").map(Number);
  return new Date(Date.now() - (hh * 60 + mm) * 60 * 1000);
}

/**
 * Summarize up to 3 finished (pre-today) general sessions that don't have a
 * summary yet. Fire-and-forget from session-creation and opener paths —
 * never awaited on a user-facing request.
 */
export async function summarizeStaleSessions(userId: string): Promise<void> {
  const dayStart = await localDayStart(userId);
  // Sessions that never received a message carry nothing worth keeping and
  // only clutter the sidebar — sweep the ones from earlier days.
  await prisma.chatSession
    .deleteMany({ where: { userId, createdAt: { lt: dayStart }, messages: { none: {} } } })
    .catch(() => {});
  // "Finished" = not the live thread. The live thread is the most recently
  // used one, unless it has been idle for three days (the rollover rule in
  // /api/chat/sessions) — summarising a thread that will continue tomorrow
  // would freeze its notes at the halfway point.
  const live = await prisma.chatSession.findFirst({
    where: { userId, type: "general", updatedAt: { gte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  const stale = await prisma.chatSession.findMany({
    where: {
      userId,
      type: "general",
      summary: null,
      createdAt: { lt: dayStart },
      ...(live ? { id: { not: live.id } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: { id: true, updatedAt: true, runningSummary: true, summarizedThroughMessageId: true },
  });

  for (const s of stale) {
    try {
      const messages = await prisma.chatMessage.findMany({
        where: { sessionId: s.id, role: { in: ["user", "assistant"] } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, role: true, displayText: true },
      });
      const userTurns = messages.filter((m) => m.role === "user" && (m.displayText || "").trim());
      if (userTurns.length < 2) {
        // Not a real conversation (opener only, or a single drive-by message)
        // — mark summarized-empty so it isn't re-examined every day.
        // Pin updatedAt: a memory write is not activity. Letting Prisma bump it
        // re-dated months-old sessions to today in the sidebar, three per open.
        await prisma.chatSession.update({ where: { id: s.id }, data: { summary: "", updatedAt: s.updatedAt } });
        continue;
      }

      // A long thread has already had its older part folded into
      // runningSummary while it was live. The closed-thread memory is built
      // from those notes plus the messages after the fold marker — it used
      // to be the last 24k characters only, so a week-long thread kept
      // nothing of its first days.
      const earlierNotes = (s.runningSummary || "").trim();
      const markerIdx = s.summarizedThroughMessageId
        ? messages.findIndex((m) => m.id === s.summarizedThroughMessageId)
        : -1;
      const unfolded = earlierNotes && markerIdx >= 0 ? messages.slice(markerIdx + 1) : messages;

      // Newest turns win if the (remaining) transcript is huge.
      const transcript = unfolded
        .map((m) => `${m.role === "user" ? "Athlete" : "Brocco"}: ${(m.displayText || "").trim()}`)
        .filter((l) => l.length > (l.startsWith("Athlete") ? 9 : 8))
        .join("\n")
        .slice(-24000);
      const long = transcript.length > 6000 || !!earlierNotes;
      const input = earlierNotes
        ? `NOTES ALREADY TAKEN ON THE EARLIER PART OF THIS CONVERSATION:\n${earlierNotes}\n\nTHE REST OF THE CONVERSATION:\n${transcript || "(nothing further)"}`
        : transcript;

      const response = await anthropic.messages.create({
        model: UTILITY_MODEL,
        max_tokens: 2000,
        output_config: { effort: "low" },
        system:
          `You condense a coaching conversation into memory notes for the coach's future self. Return ${long ? (earlierNotes ? "up to 18" : "up to 12") : "1-5"} short lines, one fact per line, no bullets or headers${long ? ', grouped under the plain-text headings DECISIONS, PLAN CHANGES, HEALTH, OPEN QUESTIONS (skip empty ones)' : ""}: decisions made, plan changes and the reasoning, reasons the athlete gave (e.g. why a session was missed), injuries, medical history or niggles mentioned, preferences expressed, follow-ups agreed and their dates. Concrete and specific; include dates/names when said. OMIT pleasantries, generic advice, and anything already obvious from training data (distances run, sessions completed).${earlierNotes ? " The input starts with notes already taken on the earlier part of the same conversation: carry over everything in them that still holds, merged with what the rest adds; where the rest supersedes a note, keep the newer state." : ""} If the conversation contains nothing durable, return exactly: NOTHING`,
        messages: [{ role: "user", content: input }],
      });
      const block = response.content.find((b) => b.type === "text");
      const text = block && block.type === "text" ? block.text.trim() : "";
      const summary = !text || text === "NOTHING" ? "" : text.slice(0, long ? (earlierNotes ? 4500 : 3500) : 1500);
      await prisma.chatSession.update({ where: { id: s.id }, data: { summary, updatedAt: s.updatedAt } });
    } catch (err) {
      // Leave summary null — retried on the next trigger.
      console.error(`[conversation-memory] failed to summarize session ${s.id}:`, err);
    }
  }
}

/**
 * The last few days' conversation notes, ready to inject into a prompt.
 * Empty string when there's nothing (new users, quiet weeks).
 */
export async function recentConversationSummaries(
  userId: string,
  limit = 3,
  opts: { excludeSessionId?: string } = {}
): Promise<string> {
  const [sessions, ongoing] = await Promise.all([
    prisma.chatSession.findMany({
      // Empty summaries ("summarised, nothing worth keeping") are filtered in
      // the query. They used to be fetched and dropped afterwards, so a run
      // of drive-by sessions used up the `limit + 2` rows and pushed the
      // real notes out of the result.
      where: { userId, type: "general", AND: [{ summary: { not: null } }, { summary: { not: "" } }] },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { summary: true, createdAt: true },
    }),
    // Threads still open whose older part has been folded into a running
    // summary. The chat request for such a thread carries its own summary
    // with the history (pass excludeSessionId there); every other reader —
    // the opener, a second thread — would otherwise know nothing of it.
    prisma.chatSession.findMany({
      where: {
        userId,
        type: "general",
        summary: null,
        runningSummary: { not: null },
        ...(opts.excludeSessionId ? { id: { not: opts.excludeSessionId } } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: 2,
      select: { runningSummary: true, updatedAt: true },
    }),
  ]);
  const withContent = sessions.filter((s) => (s.summary || "").trim().length > 0);
  const live = ongoing.filter((s) => (s.runningSummary || "").trim().length > 0);
  if (withContent.length === 0 && live.length === 0) return "";
  return [
    ...live.map((s) => `[ongoing conversation, earlier part — last active ${format(s.updatedAt, "MMM d")}]\n${s.runningSummary}`),
    ...withContent.map((s) => `[${format(s.createdAt, "MMM d")}]\n${s.summary}`),
  ].join("\n");
}

// --- Mid-thread memory -----------------------------------------------------

const RUNNING_SUMMARY_MAX_CHARS = 5000;
/** Room for a backlog (a long thread on first deploy); the newest part wins beyond it. */
const FOLD_INPUT_MAX_CHARS = 60000;
/** After a failed fold, don't pay for another attempt on this session for a while. */
const FOLD_RETRY_AFTER_MS = 5 * 60 * 1000;

// Single server process: these keep one session from running two folds at
// once and from retrying a failing summariser on every message. Correctness
// does not depend on them — the database write below is a compare-and-swap.
const foldsInFlight = new Map<string, Promise<RunningSummaryState | null>>();
const foldFailedAt = new Map<string, number>();

export interface RunningSummaryState {
  summary: string | null;
  markerId: string | null;
}

/**
 * Folds a block of messages that has slid out of the chat replay window into
 * the session's running summary and advances the marker to the block's last
 * message.
 *
 * Never throws — a summarisation error must never block a reply. Returns the
 * session's summary state after the attempt, or null when nothing could be
 * folded (the caller then replays the block verbatim instead).
 *
 * Idempotent under concurrency: the write only lands if the marker is still
 * the one this fold started from. A request that loses the race discards its
 * result and returns whatever the winner stored.
 */
export function foldIntoRunningSummary(
  sessionId: string,
  args: {
    previousMarkerId: string | null;
    previousSummary: string | null;
    /** The block to fold, oldest first. `text` is the stored content, tool-activity record included. */
    rows: Array<{ id: string; role: string; text: string }>;
  }
): Promise<RunningSummaryState | null> {
  if (args.rows.length === 0) return Promise.resolve(null);
  const failedAt = foldFailedAt.get(sessionId);
  if (failedAt && Date.now() - failedAt < FOLD_RETRY_AFTER_MS) return Promise.resolve(null);
  const running = foldsInFlight.get(sessionId);
  if (running) return running;

  const job = runFold(sessionId, args)
    .catch((err) => {
      foldFailedAt.set(sessionId, Date.now());
      console.error(`[conversation-memory] running-summary fold failed (session=${sessionId}):`, err);
      return null;
    })
    .finally(() => foldsInFlight.delete(sessionId));
  foldsInFlight.set(sessionId, job);
  return job;
}

async function runFold(
  sessionId: string,
  args: { previousMarkerId: string | null; previousSummary: string | null; rows: Array<{ id: string; role: string; text: string }> }
): Promise<RunningSummaryState | null> {
  const newMarkerId = args.rows[args.rows.length - 1].id;
  const previous = (args.previousSummary || "").trim();
  let transcript = renderTranscript(args.rows);
  if (transcript.length > FOLD_INPUT_MAX_CHARS) {
    transcript = "[…older part omitted for length…]\n" + transcript.slice(-FOLD_INPUT_MAX_CHARS);
  }

  let summary = previous;
  if (transcript.trim()) {
    // Same call shape as the closed-session summary above.
    const response = await anthropic.messages.create({
      model: UTILITY_MODEL,
      max_tokens: 3000,
      output_config: { effort: "low" },
      system:
        `You keep the running memory notes of ONE ongoing conversation between an athlete and Brocco, their coach. The conversation is long, and its older part is about to drop out of what the coach can see — these notes are all that will remain of it, so the coach must be able to carry on from them without re-asking anything. ` +
        `You get the EXISTING NOTES (possibly empty) and the NEXT PART of the transcript. Return the UPDATED notes: everything in the existing notes that still holds, merged with what the next part adds; where the next part supersedes a note, keep only the newer state. ` +
        `Up to 25 short lines, one fact per line, no bullets, grouped under the plain-text headings DECISIONS, PLAN CHANGES, HEALTH, PREFERENCES, OPEN QUESTIONS (skip empty ones). Record: decisions and their reasoning, plan changes that were actually applied — the transcript's "[tool activity …]" records say which tool calls succeeded and which FAILED; note a failed change as not done — reasons the athlete gave, injuries and niggles and how they developed, preferences, follow-ups agreed with their dates, and questions still open. Concrete and specific; keep dates and names. ` +
        `OMIT pleasantries, generic advice, and anything already obvious from training data (distances run, sessions completed). Keep the language the conversation is in. If there is nothing durable in either the notes or the transcript, return exactly: NOTHING`,
      messages: [
        {
          role: "user",
          content: `EXISTING NOTES:\n${previous || "(none yet)"}\n\nNEXT PART OF THE CONVERSATION:\n${transcript}`,
        },
      ],
    });
    const block = response.content.find((b) => b.type === "text");
    const text = block && block.type === "text" ? block.text.trim() : "";
    // An empty answer is a failed call, not "nothing to keep" — keep what we had.
    if (!text) throw new Error("empty running-summary response");
    summary = text === "NOTHING" ? previous : text.slice(0, RUNNING_SUMMARY_MAX_CHARS);
  }

  // Compare-and-swap on the marker: only the request that folds from the
  // state it read may write. (`null` matches IS NULL.)
  const written = await prisma.chatSession.updateMany({
    where: { id: sessionId, summarizedThroughMessageId: args.previousMarkerId },
    data: { runningSummary: summary || null, summarizedThroughMessageId: newMarkerId },
  });
  foldFailedAt.delete(sessionId);
  if (written.count > 0) return { summary: summary || null, markerId: newMarkerId };

  // Lost the race — another request folded first. Use what it stored.
  const current = await prisma.chatSession.findUnique({
    where: { id: sessionId },
    select: { runningSummary: true, summarizedThroughMessageId: true },
  });
  return current ? { summary: current.runningSummary, markerId: current.summarizedThroughMessageId } : null;
}


/**
 * The tail of the most recent finished conversation, verbatim, when it ended
 * less than `maxAgeHours` ago. A summary is right for last week; for last
 * night the athlete's own words are cheap and far better — the opener that
 * greeted a long medical/plan discussion with an uninformed week check-in
 * had only a five-line digest of it, written seconds too late.
 */
export async function recentConversationTail(
  userId: string,
  opts: { excludeSessionId?: string; maxAgeHours?: number; maxMessages?: number; maxChars?: number } = {}
): Promise<{ text: string; endedAt: Date } | null> {
  const { excludeSessionId, maxAgeHours = 24, maxMessages = 14, maxChars = 4000 } = opts;
  const since = new Date(Date.now() - maxAgeHours * 3600 * 1000);
  const last = await prisma.chatMessage.findFirst({
    where: {
      role: "user",
      createdAt: { gte: since },
      session: { userId, type: "general", ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}) },
    },
    orderBy: { createdAt: "desc" },
    select: { sessionId: true, createdAt: true },
  });
  if (!last) return null;
  const rows = await prisma.chatMessage.findMany({
    where: { sessionId: last.sessionId, role: { in: ["user", "assistant"] } },
    orderBy: { createdAt: "desc" },
    take: maxMessages,
    select: { role: true, displayText: true },
  });
  const lines = rows
    .reverse()
    .map((m) => `${m.role === "user" ? "Athlete" : "Brocco"}: ${(m.displayText || "").replace(/\s+/g, " ").trim()}`)
    .filter((l) => l.length > 9);
  let text = lines.join("\n");
  if (text.length > maxChars) text = "…" + text.slice(-maxChars);
  return text ? { text, endedAt: last.createdAt } : null;
}

let sweeperStarted = false;
/** Hourly in-process sweep, started from instrumentation.ts. Independent of
 * push: the reminder scheduler goes idle without VAPID keys, this must not. */
export function startConversationSweeper(): void {
  if (sweeperStarted) return;
  sweeperStarted = true;
  const run = () => sweepAllConversations().catch((err) => console.error("[conversation-memory] sweep failed:", err));
  setTimeout(run, 2 * 60 * 1000); // shortly after boot, then hourly
  setInterval(run, 60 * 60 * 1000);
}

/** Nightly/hourly sweep for every user with something to condense. */
export async function sweepAllConversations(): Promise<void> {
  const users = await prisma.chatSession.findMany({
    where: { type: "general", summary: null },
    distinct: ["userId"],
    select: { userId: true },
    take: 50,
  });
  for (const u of users) {
    await summarizeStaleSessions(u.userId).catch(() => {});
  }
}

/** Race a promise against a deadline; resolves undefined on timeout. */
export async function withDeadline<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), ms); });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
