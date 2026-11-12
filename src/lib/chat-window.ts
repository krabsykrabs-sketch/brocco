/**
 * Bookkeeping for the chat replay window and the per-session running summary.
 * Pure — no database, no model — so the "which messages are folded when"
 * rule is tested directly (scripts/dev-check-llm-layer.ts).
 *
 * The chat route replays only the last 40–49 messages of a thread. Before
 * this existed, everything older simply vanished mid-conversation: by message
 * 60 the coach no longer knew what was agreed at message 5. Now every block
 * that slides out of the window is folded into ChatSession.runningSummary,
 * and the summary rides at the head of the replayed history.
 *
 * Invariant: every message of the session is either covered by the running
 * summary (index <= marker) or replayed verbatim. When a fold fails, the
 * unfolded block is replayed verbatim instead (bounded), so nothing is lost
 * while the summariser is unavailable.
 */

export const BASE_WINDOW = 40;
export const WINDOW_BLOCK = 10;
/** How many not-yet-summarised messages may be replayed on top of the window when folding fails. */
export const MAX_UNFOLDED_REPLAY = 40;

/**
 * The window grows to the next multiple of ten before it slides: a window
 * that dropped exactly one message per turn changed messages[0] every turn
 * past 40, which invalidated the whole cached prefix — ~7× the input cost.
 */
export function replayWindowSize(total: number): number {
  return total <= BASE_WINDOW ? BASE_WINDOW : BASE_WINDOW + (total % WINDOW_BLOCK);
}

export interface WindowPlan {
  /** Index of the first message of the normal replay window. */
  windowStart: number;
  /** Messages [foldFrom, foldTo) have left the window and are not summarised yet. Empty when foldFrom >= foldTo. */
  foldFrom: number;
  foldTo: number;
  /** Where replay starts if the fold does NOT happen: the unfolded block stays verbatim, capped. */
  fallbackStart: number;
}

/**
 * @param ids      every message id of the session, oldest first
 * @param markerId id of the last message already covered by the running summary (null = none)
 */
export function planWindow(ids: string[], markerId: string | null): WindowPlan {
  const total = ids.length;
  const windowStart = Math.max(0, total - replayWindowSize(total));
  let markerIdx = markerId ? ids.indexOf(markerId) : -1;
  // A marker that no longer exists can only mean the row it pointed at was
  // deleted. Summarised messages are never deleted individually, so treat
  // everything before the window as covered rather than re-summarising the
  // whole thread on top of the existing summary.
  if (markerId && markerIdx === -1) markerIdx = windowStart - 1;
  const foldFrom = markerIdx + 1;
  const foldTo = windowStart;
  const fallbackStart = foldFrom < foldTo ? Math.max(foldFrom, windowStart - MAX_UNFOLDED_REPLAY) : windowStart;
  return { windowStart, foldFrom, foldTo, fallbackStart };
}

export function needsFold(plan: WindowPlan): boolean {
  return plan.foldFrom < plan.foldTo;
}

/** Text of a stored ChatMessage.content value (array of blocks, string, or null). */
export function messageText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw)) {
    return (raw as Array<Record<string, unknown>>)
      .filter((b) => b && b.type === "text" && typeof b.text === "string")
      .map((b) => b.text as string)
      .join("");
  }
  return "";
}

/** "Athlete: … / Brocco: …" lines; empty messages are dropped. */
export function renderTranscript(rows: Array<{ role: string; text: string }>): string {
  return rows
    .filter((r) => r.role === "user" || r.role === "assistant")
    .map((r) => ({ who: r.role === "user" ? "Athlete" : "Brocco", text: r.text.trim() }))
    .filter((r) => r.text.length > 0)
    .map((r) => `${r.who}: ${r.text}`)
    .join("\n");
}

export interface ReplayMessage {
  role: "user" | "assistant";
  content: string;
}

export function summaryBlock(summary: string): string {
  return (
    `[Earlier in this conversation — your own running notes on the part that is no longer shown verbatim. ` +
    `Treat them as things you already know and never re-ask what they answer. The athlete does not see this block.]\n` +
    `${summary.trim()}\n` +
    `[End of notes — the conversation continues below.]`
  );
}

/**
 * Puts the running summary at the head of the replayed history. It changes
 * only when the window slides — the same moment messages[0] changes and the
 * history cache is rewritten anyway — so it costs no extra cache writes, and
 * it sits behind the static and athlete-context breakpoints.
 *
 * Merged into the first message when that is a user turn, otherwise added as
 * a user turn in front of the assistant one — either way the history still
 * starts with a single user message and roles keep alternating at the head.
 */
export function withSummaryHead(messages: ReplayMessage[], summary: string | null | undefined): ReplayMessage[] {
  const text = (summary || "").trim();
  if (!text) return messages;
  const block = summaryBlock(text);
  const [first, ...rest] = messages;
  if (first && first.role === "user") {
    return [{ role: "user", content: `${block}\n\n${first.content}` }, ...rest];
  }
  return [{ role: "user", content: block }, ...messages];
}
