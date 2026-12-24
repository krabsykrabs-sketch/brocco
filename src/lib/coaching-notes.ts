import Anthropic from "@anthropic-ai/sdk";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UTILITY_MODEL } from "@/lib/models";

const anthropic = new Anthropic();

/**
 * Coaching notes are deep-merged forever (save_profile coaching_notes_update)
 * and the coach invents a new key for most things it learns, so they only
 * grow. In production they reached ~32k characters — over half of the
 * context sent with every chat message. Past this size they get condensed.
 */
const CONSOLIDATE_ABOVE_CHARS = 6000;
const TARGET_CHARS = 3500;

/**
 * Keys starting with "_" are bookkeeping (the pre-consolidation backups) and
 * never reach the prompt.
 *
 * Two backups are kept. ARCHIVE_KEY is the version just before the LATEST
 * consolidation. ORIGINAL_KEY is the version before the FIRST one — what the
 * coach and the athlete actually wrote, before any model rewrote it. Only
 * the previous version used to be kept, so the second consolidation replaced
 * the original with an already-condensed copy and the source text was gone.
 */
export const ARCHIVE_KEY = "_before_consolidation";
export const ORIGINAL_KEY = "_original_before_consolidation";
/** Per-backup size cap (characters of JSON). Two backups ≈ 100 kB worst case in a jsonb column. */
export const ARCHIVE_MAX_CHARS = 50000;

/** A backup that fits is stored as-is; an oversized one as its truncated JSON text, flagged. */
function capArchive(value: unknown): unknown {
  const json = JSON.stringify(value) ?? "null";
  if (json.length <= ARCHIVE_MAX_CHARS) return value;
  return { _truncated: true, json: json.slice(0, ARCHIVE_MAX_CHARS) };
}

/**
 * The notes object to store after a consolidation: the condensed notes plus
 * both backups. Pure — tested in scripts/dev-check-llm-layer.ts.
 *
 * @param current   the notes as stored now (may already hold backups)
 * @param condensed the model's compact rewrite
 */
export function buildConsolidatedNotes(
  current: Record<string, unknown>,
  condensed: Record<string, unknown>
): Record<string, unknown> {
  const visible = Object.fromEntries(Object.entries(current).filter(([k]) => !k.startsWith("_")));
  // The model has no business writing bookkeeping keys.
  const clean = Object.fromEntries(Object.entries(condensed).filter(([k]) => !k.startsWith("_")));
  // Never overwrite an existing first backup. Profiles consolidated before
  // ORIGINAL_KEY existed only have ARCHIVE_KEY — the oldest text still
  // available, so it is promoted rather than lost.
  const original = current[ORIGINAL_KEY] ?? current[ARCHIVE_KEY] ?? visible;
  return {
    ...clean,
    [ORIGINAL_KEY]: capArchive(original),
    [ARCHIVE_KEY]: capArchive(visible),
  };
}

export function renderCoachingNotes(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  const lines: string[] = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key.startsWith("_") || value == null) continue;
    lines.push(`- ${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  }
  return lines.length > 0 ? `COACHING NOTES:\n${lines.join("\n")}\n` : "";
}

function renderedSize(raw: unknown): number {
  return renderCoachingNotes(raw).length;
}

/**
 * Rewrites oversized coaching notes into a compact object: durable facts
 * kept, duplicates merged, one-off and dated items that have passed dropped.
 * The previous version is kept under ARCHIVE_KEY and the original,
 * pre-consolidation text under ORIGINAL_KEY (both unrendered) so nothing is
 * lost for good. Fire-and-forget: the request that triggers it still sends
 * the old notes; the next one gets the compact version.
 *
 * Only writes if the notes haven't changed while the model was working — a
 * save_profile in the same moment must not be overwritten.
 */
export async function consolidateCoachingNotesIfLarge(userId: string): Promise<void> {
  try {
    const profile = await prisma.userProfile.findUnique({
      where: { userId },
      select: { coachingNotes: true, timezone: true },
    });
    const notes = profile?.coachingNotes;
    if (!notes || typeof notes !== "object" || Array.isArray(notes)) return;
    if (renderedSize(notes) <= CONSOLIDATE_ABOVE_CHARS) return;

    const visible = Object.fromEntries(
      Object.entries(notes as Record<string, unknown>).filter(([k]) => !k.startsWith("_"))
    );
    const today = new Date().toISOString().slice(0, 10);

    const response = await anthropic.messages.create({
      model: UTILITY_MODEL,
      max_tokens: 8000,
      output_config: { effort: "low" },
      system:
        `You maintain an endurance coach's notes about one athlete. Today is ${today}. Rewrite the notes below into a compact JSON object of at most ${TARGET_CHARS} characters. ` +
        `KEEP every durable fact: injuries and medical history, physical limitations, preferences (days, times, sports, terrain, food), goals and race history, life constraints, how the athlete likes to be coached, and agreements still in force. ` +
        `MERGE duplicates and near-duplicates into one statement; when two notes conflict, keep the newer one. ` +
        `DROP one-off items whose date has passed (a session missed weeks ago, "test the knee Thursday" long after Thursday), small talk, and anything that is just training data (distances run, sessions completed). ` +
        `Everything about food — allergies, intolerances, diets, dislikes, what works before training — goes under the key "nutrition", never inside another key, and an allergy or intolerance is never dropped or shortened. ` +
        `Use a handful of descriptive snake_case keys (e.g. nutrition, injury_history, preferences, goals, race_history, life_constraints, coaching_style, open_followups); values are short strings, one fact per sentence. Keep the language the notes are written in. ` +
        `Return ONLY the JSON object.`,
      messages: [{ role: "user", content: JSON.stringify(visible) }],
    });

    const block = response.content.find((b) => b.type === "text");
    const text = block && block.type === "text" ? block.text : "";
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
    let condensed: Record<string, unknown>;
    try {
      condensed = JSON.parse(json);
    } catch {
      console.warn(`[coaching-notes] consolidation returned no parseable JSON (user=${userId.slice(0, 8)})`);
      return;
    }
    if (!condensed || typeof condensed !== "object" || Array.isArray(condensed) || Object.keys(condensed).length === 0) return;
    // A "condensed" version that isn't smaller is a failed run, not progress.
    if (renderedSize(condensed) >= renderedSize(notes)) return;

    const updated = await prisma.userProfile.updateMany({
      where: { userId, coachingNotes: { equals: notes as Prisma.InputJsonValue } },
      data: { coachingNotes: buildConsolidatedNotes(notes as Record<string, unknown>, condensed) as Prisma.InputJsonValue },
    });
    console.log(
      `[coaching-notes] consolidated ${renderedSize(notes)} → ${renderedSize(condensed)} chars ` +
        `(user=${userId.slice(0, 8)}${updated.count === 0 ? ", skipped: notes changed meanwhile" : ""})`
    );
  } catch (err) {
    console.error(`[coaching-notes] consolidation failed (user=${userId.slice(0, 8)}):`, err);
  }
}
