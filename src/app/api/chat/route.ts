import { NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { buildCoachContext, buildKitchenContext, buildSystemPrompt } from "@/lib/coach-context";
import { consolidateCoachingNotesIfLarge } from "@/lib/coaching-notes";
import { toolsForFeatures, toolsForKitchen, handleToolCall } from "@/lib/tools";
import { resolveFeatures } from "@/lib/features";
import { ensureFreshStravaData } from "@/lib/strava-fresh";
import { COACH_MODEL } from "@/lib/models";
import { rateLimit } from "@/lib/rate-limit";
import { isUuid } from "@/lib/plan-changes";
import { userTranslator } from "@/lib/i18n-server";
import { foldIntoRunningSummary, withDeadline } from "@/lib/conversation-memory";
import { planWindow, needsFold, messageText, withSummaryHead, type ReplayMessage } from "@/lib/chat-window";

const anthropic = new Anthropic();

const MAX_MESSAGE_CHARS = 20_000;

/**
 * Enqueue that survives a gone client. When the phone locks or the user
 * switches apps, the browser cancels the response stream and every further
 * enqueue throws. The turn must still run to completion and persist —
 * the client recovers the reply from the session when it comes back.
 */
function safeEnqueue(controller: ReadableStreamDefaultController, encoder: TextEncoder, payload: unknown): boolean {
  try {
    controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
    return true;
  } catch {
    return false;
  }
}

/**
 * "total=98000 PROFILE=600 CURRENT PLAN=7400 …" — size of each section of
 * the athlete context, split at its upper-case headers. Shows what to slim
 * when the context grows; character counts, roughly 4 per token.
 */
function contextBreakdown(contextPart: string): string {
  const sections = contextPart.split(/\n\n(?=[A-Z][A-Z \-]{3,}[:(])/);
  const parts = sections.slice(1).map((s) => {
    const label = s.slice(0, s.search(/[:(]/)).trim().slice(0, 24);
    return `${label}=${s.length}`;
  });
  return [`total=${contextPart.length}`, `preamble=${sections[0].length}`, ...parts].join(" ");
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const t = await userTranslator(session.userId);

  // The costliest endpoint in the app (streaming coach model + tool loop) had no
  // limit at all. 60/hour is far above real conversational use.
  if (!rateLimit(`chat:${session.userId}`, 60, 60 * 60 * 1000)) {
    return new Response(JSON.stringify({ error: t("api.chat.tooMany") }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { message, sessionId } = await request.json().catch(() => ({}));

  if (typeof message !== "string" || !message.trim() || !isUuid(sessionId)) {
    return new Response(JSON.stringify({ error: "message and sessionId required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // A pasted novel would be paid for again on every later turn.
  if (message.length > MAX_MESSAGE_CHARS) {
    return new Response(JSON.stringify({ error: t("api.chat.tooLong") }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Verify session ownership
  const chatSession = await prisma.chatSession.findFirst({
    where: { id: sessionId, userId: session.userId },
    select: { id: true, title: true, type: true, userId: true, runningSummary: true, summarizedThroughMessageId: true },
  });

  if (!chatSession) {
    return new Response(JSON.stringify({ error: t("api.chat.sessionNotFound") }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Pull anything new from Strava before building context (no-op if synced
  // in the last 15 min) — the coach must never claim a workout didn't
  // happen just because the once-a-day sync hasn't run since it did.
  await ensureFreshStravaData(session.userId);

  // Build context and system prompt
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { name: true },
  });
  const userName = user?.name || "Athlete";

  // The kitchen chat answers "what can I cook?" — it gets a short context
  // (profile basics, the training days around today, health notes) and its
  // own short instructions, not the ~28k-token coach package. Same request
  // shape either way: static block, context block, history, clock.
  const isKitchen = chatSession.type === "kitchen";
  const context = isKitchen
    ? await buildKitchenContext(session.userId)
    : await buildCoachContext(session.userId, { currentSessionId: sessionId });
  // Oversized coaching notes get condensed in the background; this request
  // still sends the current ones, the next gets the compact version.
  void consolidateCoachingNotesIfLarge(session.userId);
  const { staticPart, contextPart, clockPart } = await buildSystemPrompt(
    session.userId,
    userName,
    context,
    isKitchen ? "kitchen" : "chat"
  );
  // Prompt caching, ordered by how often each part changes: tools + static
  // instructions, then the athlete context (~28k tokens), then the history.
  // The context used to trail the history uncached, so it was paid at full
  // price on every request and every tool round — about half the bill. It
  // changes a few times a day (a run syncs, the plan changes, the day
  // turns), and each change costs one cache rewrite of context + history.
  //
  // 5-minute TTL, not 1h: production logs showed visits hours apart, so the
  // 1h entry was rarely read again, and a 1h write costs 2x base input
  // against 1.25x for 5 minutes. Within a visit, consecutive messages and
  // tool rounds still read from the cache.
  const systemBlocks: Anthropic.TextBlockParam[] = [
    { type: "text", text: staticPart, cache_control: { type: "ephemeral" } },
    { type: "text", text: contextPart, cache_control: { type: "ephemeral" } },
  ];
  console.log(`[chat] context chars: ${contextBreakdown(contextPart)}`);

  const profileFlags = await prisma.userProfile.findUnique({
    where: { userId: session.userId },
    select: { features: true },
  });
  const features = resolveFeatures(profileFlags?.features);
  const tools = isKitchen ? toolsForKitchen(features) : toolsForFeatures(features);

  // Store user message
  await prisma.chatMessage.create({
    data: {
      sessionId,
      role: "user",
      content: [{ type: "text", text: message }],
      displayText: message,
      contextSnapshot: context as unknown as object,
    },
  });

  // Load conversation history — the LAST ~40 messages for this session
  // (so the newest are never cut off). The window grows to the next multiple
  // of ten before it slides: a window that dropped exactly one message per
  // turn changed messages[0] every turn past 40, which invalidated the whole
  // cached prefix — ~7× the input cost, silently. (replayWindowSize)
  //
  // What slides out is not forgotten: each block that leaves the window is
  // folded into the session's running summary, which rides at the head of
  // the replayed history. See lib/chat-window.ts for the bookkeeping.
  const allIds = (
    await prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    })
  ).map((m) => m.id);

  let runningSummary = chatSession.runningSummary;
  let plan = planWindow(allIds, chatSession.summarizedThroughMessageId);
  const neededIds = allIds.slice(Math.min(plan.foldFrom, plan.fallbackStart));
  const loaded = await prisma.chatMessage.findMany({
    where: { id: { in: neededIds } },
    select: { id: true, role: true, content: true },
  });
  const byId = new Map(loaded.map((m) => [m.id, m]));
  const rowsFor = (ids: string[]) =>
    ids.flatMap((id) => {
      const m = byId.get(id);
      return m ? [{ id: m.id, role: m.role as string, text: messageText(m.content) }] : [];
    });

  if (needsFold(plan)) {
    // Awaited, with a deadline: the reply needs the notes on the block that
    // just left the window. This happens once every ten messages. If the
    // summariser is slow or down, the fold keeps running in the background
    // (or is retried later) and this request replays the block verbatim —
    // a summarisation problem never blocks or fails a reply.
    const folded = await withDeadline(
      foldIntoRunningSummary(sessionId, {
        previousMarkerId: chatSession.summarizedThroughMessageId,
        previousSummary: chatSession.runningSummary,
        rows: rowsFor(allIds.slice(plan.foldFrom, plan.foldTo)),
      }),
      15_000
    );
    if (folded) {
      runningSummary = folded.summary;
      plan = planWindow(allIds, folded.markerId);
    }
  }
  // Still unfolded (failed, timed out, or another request is mid-fold):
  // start the replay at the unfolded block instead of at the window.
  const replayStart = needsFold(plan) ? plan.fallbackStart : plan.windowStart;
  const history = rowsFor(allIds.slice(replayStart));

  // Build messages array for Anthropic. The last entry is always the user
  // message stored above; it gets the conversation cache marker, and the
  // clock trails it as a system message.
  const replayed: ReplayMessage[] = history
    .filter((m) => m.role === "user" || m.role === "assistant")
    // content is stored as JSON — could be an array of blocks, a string, or
    // null; messageText flattens all three.
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.text || "" }))
    // An empty assistant row (a crashed earlier turn) used to be replayed as
    // content:"" and the API rejected every later request in the session.
    .filter((m) => m.content.trim().length > 0);

  // The running summary goes with the history — after both system cache
  // breakpoints, never in the static or context block. It changes only when
  // the window slides, which is when messages[0] changes anyway.
  const messages: Anthropic.MessageParam[] = withSummaryHead(replayed, runningSummary);

  // Cache marker on the end of the SHARED prefix (the just-sent user
  // message) — not after the volatile tail, which would pay the write
  // premium on bytes never read back. Each turn extends the previous
  // turn's cached prefix incrementally.
  const lastMsg = messages[messages.length - 1];
  if (lastMsg && typeof lastMsg.content === "string") {
    lastMsg.content = [
      { type: "text", text: lastMsg.content, cache_control: { type: "ephemeral" } },
    ];
  }
  // The clock AFTER the cached history — it changes every 15 minutes and
  // would otherwise invalidate everything behind it. The SDK's MessageParam
  // type lags the API here — mid-conversation system role is supported on
  // Sonnet 5.5 (no beta, but not on Sonnet 5), hence the cast.
  messages.push({ role: "system", content: clockPart } as unknown as Anthropic.MessageParam);

  // Stream the response with tool use support
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // Large tool calls (generate_plan can output 70+ workouts as one JSON
      // blob) make Claude go silent on the wire for a minute or more while
      // it generates the arguments — no text streams during that time. A
      // silent connection reads as dead to the reverse proxy in front of
      // this app, which then drops it (surfaces to the client as a network
      // error, not an app error). A periodic SSE comment line keeps bytes
      // flowing without the client ever seeing it — chat-ui.tsx only acts
      // on lines starting with "data: ".
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: keepalive\n\n`));
        } catch {
          // Controller already closed (client disconnected) — nothing to do
        }
      }, 15000);

      // Declared outside the try so a failure can still see what the turn
      // had done by then: which placeholder row is ours, and which tools
      // had already run.
      let placeholderId: string | null = null;
      const progress: TurnProgress = { fullText: "", toolLog: [], toolsExecuted: 0, appliedMutation: false };

      try {
        // Create placeholder assistant message before tool loop
        // so tools like generate_plan/modify_plan can link to it
        const assistantMsg = await prisma.chatMessage.create({
          data: {
            sessionId,
            role: "assistant",
            content: [{ type: "text", text: "" }],
            displayText: "",
          },
        });
        placeholderId = assistantMsg.id;

        const result = await runWithTools(
          systemBlocks,
          messages,
          session.userId,
          sessionId,
          assistantMsg.id,
          controller,
          encoder,
          COACH_MODEL,
          tools,
          progress
        );

        // Update assistant message with final text. A tool-only turn used to
        // persist "" — which then poisoned the session on replay (see above).
        const fallbackText =
          result.toolLog.length > 0
            ? t("api.chat.done") + " " + result.toolLog.filter((l) => l.includes("→ OK")).map((l) => l.replace(/^.*→ OK: /, "")).join("; ")
            : "…";
        const groundedText = groundStatusMarker(result.fullText.trim() ? result.fullText : fallbackText, result.appliedMutation);
        await prisma.chatMessage.update({
          where: { id: assistantMsg.id },
          data: {
            content: buildAssistantContent(groundedText, result.toolLog),
            displayText: groundedText,
          },
        });

        // Auto-generate title after first exchange
        // Keyed on the title alone: the opener is stored as an assistant row,
        // so "count === 2" was never true for a normal session and they all
        // stayed "New conversation" forever. Runs once — the title changes.
        if (chatSession.title === "New conversation") {
          generateTitle(sessionId, message, result.fullText).catch(() => {});
        }

        // Update session timestamp
        await prisma.chatSession.update({
          where: { id: sessionId },
          data: { updatedAt: new Date() },
        });

        // Only sent when grounding actually rewrote the status marker, so the
        // client replaces the streamed text solely in the case that needs it.
        const donePayload: Record<string, unknown> = { done: true };
        if (groundedText !== result.fullText) donePayload.finalText = groundedText;

        safeEnqueue(controller, encoder, donePayload);
        try { controller.close(); } catch { /* client already gone */ }
      } catch (err) {
        console.error("Chat stream error:", err);

        // The model or the API failed AFTER tools had run. Those changes are
        // in the database; deleting the placeholder erased the only record
        // of them, so the next turn's coach had no idea the plan had already
        // been changed (and did it again, or denied it). Keep the row: what
        // was said so far, a plain "I was interrupted" line for the athlete,
        // and the tool-activity record for the coach.
        if (placeholderId && progress.toolsExecuted > 0) {
          // "The changes above were made" only when something WAS written;
          // a turn whose tools only read, or all failed, says so instead.
          const interruptedLine = t(progress.appliedMutation ? "api.chat.interrupted" : "api.chat.interruptedNoChanges");
          const partial = [progress.fullText.trim(), interruptedLine].filter(Boolean).join("\n\n");
          const grounded = groundStatusMarker(partial, progress.appliedMutation);
          const saved = await prisma.chatMessage
            .update({
              where: { id: placeholderId },
              data: { content: buildAssistantContent(grounded, progress.toolLog), displayText: grounded },
            })
            .then(() => true)
            .catch((e) => {
              console.error("[chat] could not persist the interrupted turn:", e);
              return false;
            });
          if (saved) {
            await prisma.chatSession.update({ where: { id: sessionId }, data: { updatedAt: new Date() } }).catch(() => {});
            safeEnqueue(controller, encoder, { done: true, finalText: grounded });
            try { controller.close(); } catch { /* client already gone */ }
            return;
          }
        }

        // Never leave the empty placeholder behind — it bricked the session.
        // By id: the old "every empty assistant row in the session" delete
        // also removed the placeholder of a second request still streaming
        // (two devices, or a retry racing the original).
        if (placeholderId) {
          await prisma.chatMessage.deleteMany({ where: { id: placeholderId } }).catch(() => {});
        }
        // Internal messages (Prisma dumps, stack fragments) stay in the log.
        const errorMsg = t("api.chat.failed");
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ error: errorMsg })}\n\n`)
          );
          controller.close();
        } catch {
          // Controller already closed (client disconnected) — nothing to do
        }
      } finally {
        clearInterval(heartbeat);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}

/**
 * What a turn has done so far. Owned by the caller and filled in by
 * runWithTools as it goes, so that when the loop throws half-way the catch
 * block still knows which tools ran and what had already been said.
 */
interface TurnProgress {
  fullText: string;
  toolLog: string[];
  /** Tool calls that were actually handed to a handler (succeeded or failed) — not refused or truncated ones. */
  toolsExecuted: number;
  appliedMutation: boolean;
}

interface ToolUseResult {
  fullText: string;
  // One line per tool call with its real outcome. Persisted alongside the
  // assistant's text (see buildAssistantContent) so later turns in the same
  // conversation know which tools ran and whether they actually succeeded.
  toolLog: string[];
  // True when at least one tool actually wrote something this turn. Derived
  // from notification presence, which every mutating handler emits and no
  // read-only path does.
  appliedMutation: boolean;
}

/**
 * A [STATUS:done] marker asserts to the user that an action was carried out —
 * the UI renders it as a green "completed" strip. The model writes it itself,
 * with nothing checking it, so it happily claims "Weekend adjusted" on a turn
 * where it described changes and never called a tool. Downgrade the claim to
 * :info unless something was actually written this turn.
 *
 * `appliedMutation` is derived from whether a handler emitted a notification,
 * not from a list of tool names: every mutating handler emits one and every
 * read path (query_data, query_schedule, manage_recipe's search/get/list)
 * emits none, so this stays exact as tools are added. Read/write is a per-call
 * property — manage_recipe both reads and writes depending on its `action` —
 * which a name allow-list cannot express.
 */
export function groundStatusMarker(fullText: string, appliedMutation: boolean): string {
  if (appliedMutation) return fullText;
  return fullText.replace(/\[STATUS:done\]/gi, "[STATUS:info]");
}

// Chat history is replayed as text only, so a tool call and its result would
// otherwise vanish the moment the turn ends — leaving the coach to re-assert
// that it made a change it has no record of making (or failing to make).
// This block is stored in `content` but never in `displayText`, so the model
// sees it on replay and the user never does.
export function buildAssistantContent(fullText: string, toolLog: string[]) {
  const blocks: Array<{ type: "text"; text: string }> = [{ type: "text", text: fullText }];
  if (toolLog.length > 0) {
    blocks.push({
      type: "text",
      text:
        `\n\n[tool activity — internal record, never shown to the user]\n` +
        toolLog.join("\n") +
        `\nIf a tool FAILED, the change did not happen. Tell the user plainly instead of repeating the claim.`,
    });
  }
  return blocks;
}

async function runWithTools(
  systemBlocks: Anthropic.TextBlockParam[],
  messages: Anthropic.MessageParam[],
  userId: string,
  sessionId: string,
  chatMessageId: string,
  controller: ReadableStreamDefaultController,
  encoder: TextEncoder,
  model: string,
  tools: Anthropic.Tool[],
  progress: TurnProgress,
  maxIterations = 5
): Promise<ToolUseResult> {
  const toolLog = progress.toolLog;
  let currentMessages = [...messages];

  // High max_tokens needed because generate_plan can output 70+ workouts
  // as JSON in a single tool call (~12k+ tokens), and adaptive thinking is
  // on by default and counts against the same cap. Streaming, so a high
  // ceiling costs nothing unless generated.
  const maxTokens = 64000;

  // `maxIterations` rounds may run tools. Two more may follow, in which no
  // tool is executed: the loop used to end right after the last round's
  // tools ran, so the model never saw their results and the athlete got a
  // reply that stopped mid-thought (or the "Done ✓" fallback). Now the model
  // always gets to read the last results and write a closing message.
  //   round maxIterations     — sees the final results. If it asks for more
  //                             tools anyway, each call is answered with an
  //                             is_error result saying the budget is spent.
  //   round maxIterations + 1 — its chance to wrap up in text after that
  //                             refusal. Tool calls here are dropped.
  // The request is identical in every round (same tools, same parameters) —
  // only the tool_result content differs — so the prompt cache keeps hitting.
  const lastRound = maxIterations + 1;

  for (let i = 0; i <= lastRound; i++) {
    const stream = anthropic.messages.stream({
      model,
      max_tokens: maxTokens,
      system: systemBlocks,
      messages: currentMessages,
      tools,
    });

    // Stream text chunks to client as they arrive. Text from separate rounds
    // is separated by a blank line — "…let me check.Your long run is…" was
    // what running them together looked like — and the client gets the same
    // separator the stored text does, so both show the same thing.
    let separatorSent = false;
    stream.on("text", (text) => {
      if (!separatorSent) {
        separatorSent = true;
        if (progress.fullText.trim()) safeEnqueue(controller, encoder, { text: "\n\n" });
      }
      safeEnqueue(controller, encoder, { text });
    });

    const response = await stream.finalMessage();

    // The only ground truth that caching works. If `read` stays 0 across
    // consecutive messages, something upstream broke the prefix again.
    // user= makes per-athlete cost countable from the logs.
    console.log(
      `[chat] cache: read=${response.usage.cache_read_input_tokens ?? 0} ` +
        `wrote=${response.usage.cache_creation_input_tokens ?? 0} uncached=${response.usage.input_tokens} ` +
        `out=${response.usage.output_tokens} user=${userId.slice(0, 8)}`
    );

    // Detect truncation — if response was cut off, the tool call may be incomplete
    if (response.stop_reason === "max_tokens") {
      console.warn(`[chat] Response truncated (max_tokens=${maxTokens}, session=${sessionId})`);
    }

    // Process response content blocks
    const toolUseBlocks: Array<{ id: string; name: string; input: Record<string, unknown> }> = [];
    let textInThisTurn = "";

    for (const block of response.content) {
      if (block.type === "text") {
        textInThisTurn += block.text;
      } else if (block.type === "tool_use") {
        toolUseBlocks.push({
          id: block.id,
          name: block.name,
          input: block.input as Record<string, unknown>,
        });
      }
    }

    if (textInThisTurn) {
      progress.fullText += (progress.fullText.trim() ? "\n\n" : "") + textInThisTurn;
    }

    // The safety classifiers can decline a request (HTTP 200,
    // stop_reason "refusal") — vanishingly unlikely for coaching talk, but
    // without this the user would see a silently empty bubble.
    if (response.stop_reason === "refusal") {
      console.warn(`[chat] refusal (session=${sessionId})`);
      if (!progress.fullText.trim()) progress.fullText = "I can't help with that one — let's get back to training. 🥦";
      break;
    }

    // A max_tokens cut-off can leave a tool_use block with half its
    // arguments; executing it once archived a real plan behind a partial one.
    if (response.stop_reason === "max_tokens" && toolUseBlocks.length > 0) {
      toolLog.push("(response truncated — tool calls NOT executed)");
      if (!progress.fullText.trim()) progress.fullText = "That got cut off before I could finish — ask again, maybe in a smaller step?";
      break;
    }

    // If no tool use, we're done
    if (toolUseBlocks.length === 0) {
      break;
    }

    // Step budget spent: nothing below this point may execute a tool.
    if (i >= maxIterations) {
      for (const toolUse of toolUseBlocks) {
        toolLog.push(`${toolUse.name} → FAILED: NOT executed — step budget for this turn exhausted`);
      }
      console.warn(`[chat] step budget exhausted, ${toolUseBlocks.length} tool call(s) refused (session=${sessionId}, round=${i})`);
      if (i === lastRound) break; // already told once; stop here
      currentMessages = [
        ...currentMessages,
        { role: "assistant", content: response.content },
        {
          role: "user",
          content: toolUseBlocks.map((toolUse) => ({
            type: "tool_result" as const,
            tool_use_id: toolUse.id,
            is_error: true,
            content: JSON.stringify({
              error:
                "NOT EXECUTED. The step budget for this turn is exhausted — no further tool calls will run in this turn. " +
                "Reply now in plain text: say what has been done so far (from the earlier tool results) and what is still open, and offer to continue in the next message.",
            }),
          })),
        },
      ];
      continue;
    }

    // Execute tools and build tool results
    const toolResults: Anthropic.ToolResultBlockParam[] = [];

    for (const toolUse of toolUseBlocks) {
      // Log generate_plan input for debugging
      if (toolUse.name === "generate_plan") {
        const inp = toolUse.input;
        const workouts = (inp.workouts as unknown[]) || [];
        const phases = (inp.phases as unknown[]) || [];
        console.log(`[generate_plan] plan="${inp.plan_name}", phases=${phases.length}, workouts=${workouts.length}`);
        if (workouts.length === 0) {
          console.warn(`[generate_plan] WARNING: workouts array is empty! Full input keys: ${Object.keys(inp).join(", ")}`);
        }
      }

      let result: Awaited<ReturnType<typeof handleToolCall>>;
      try {
        result = await handleToolCall(toolUse.name, toolUse.input, userId, chatMessageId);
      } catch (err) {
        // A handler throw (bad enum, invalid date, Prisma validation) is a
        // failed tool the model can recover from — not a reason to kill
        // the stream and orphan the assistant row.
        console.error(`[chat] tool ${toolUse.name} threw (session=${sessionId}):`, err);
        result = { success: false, error: "The tool crashed on that input — check the values and try once more." };
      }
      progress.toolsExecuted++;

      toolLog.push(
        result.success
          ? `${toolUse.name} → OK: ${result.notification?.message ?? "applied"}`
          : `${toolUse.name} → FAILED: ${result.error ?? "unknown error"}`
      );

      if (!result.success) {
        console.warn(
          `[chat] tool ${toolUse.name} failed (session=${sessionId}): ${result.error}`
        );
      }

      if (result.notification) {
        progress.appliedMutation = true;
        safeEnqueue(controller, encoder, { tool: result.notification });
      }

      // is_error is what the model actually keys on; failed adjust/modify
      // calls used to return their `data` and read exactly like success.
      toolResults.push({
        type: "tool_result",
        tool_use_id: toolUse.id,
        is_error: !result.success,
        content: JSON.stringify(result.success ? (result.data ?? { ok: true }) : { error: result.error, details: result.data ?? null }),
      });
    }

    // Add assistant response + tool results to messages for next iteration
    currentMessages = [
      ...currentMessages,
      { role: "assistant", content: response.content },
      { role: "user", content: toolResults },
    ];

    // The end_turn case used to be special-cased here with a one-off extra
    // request whose content was scanned for text ONLY — any tool_use block it
    // returned was silently dropped and never executed, while the narration
    // that came with it ("I've moved your long run") was still shown. Letting
    // the normal loop run the next iteration does the same job (Claude sees
    // the tool results and replies) without discarding tool calls.
  }

  return { fullText: progress.fullText, toolLog, appliedMutation: progress.appliedMutation };
}

async function generateTitle(sessionId: string, userMessage: string, assistantResponse: string) {
  try {
    const response = await anthropic.messages
      .stream({
        model: COACH_MODEL,
        // Room for adaptive thinking (on by default, shares the cap) — at 30
        // the title was truncation bait. Low effort keeps it near-instant.
        max_tokens: 1000,
        output_config: { effort: "low" },
        messages: [
          {
            role: "user",
            content: `Summarize this conversation in 3-5 words for a sidebar title. No quotes, no punctuation. Just the title.\n\nUser: ${userMessage}\nAssistant: ${assistantResponse.slice(0, 200)}`,
          },
        ],
      })
      .finalMessage();

    // find(), not content[0]: with thinking enabled the first block can be a
    // thinking block, and on a refusal content can be empty.
    const titleBlock = response.content.find((b) => b.type === "text");
    const title = titleBlock && titleBlock.type === "text" ? titleBlock.text.trim().slice(0, 60) : "Chat";

    await prisma.chatSession.update({
      where: { id: sessionId },
      data: { title },
    });
  } catch {
    // Non-critical, ignore
  }
}
