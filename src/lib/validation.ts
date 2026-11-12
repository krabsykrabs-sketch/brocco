/**
 * Request-body validation shared by the API routes. Pure — fixture-tested in
 * scripts/dev-check-backend-validation.ts.
 *
 * The routes used to hand whatever arrived straight to Prisma, so a bad date
 * or a non-numeric number surfaced as a 500 ("Invalid Date", NaN) instead of
 * a 400 the client can act on.
 */

/** A real IANA zone name Intl can compute with ("Europe/Berlin"). */
export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const WALL_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?Z?)?$/;

/**
 * "yyyy-MM-dd" or "yyyy-MM-ddTHH:mm" (seconds tolerated and dropped) → the
 * normalized wall string parseWall() expects, or null when it is not a real
 * calendar date/time. Rejects 2026-02-30 and 25:00, which `new Date()` would
 * either roll over or turn into Invalid Date.
 */
export function normalizeWallInput(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = WALL_RE.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  const year = Number(y), month = Number(mo), day = Number(d);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;
  if (h === undefined) return `${y}-${mo}-${d}`;
  if (Number(h) > 23 || Number(mi) > 59) return null;
  return `${y}-${mo}-${d}T${h}:${mi}`;
}

/**
 * An optional integer field. `undefined` = not sent; null / "" = explicitly
 * empty; "invalid" = sent but not an integer inside [min, max].
 */
export function intField(v: unknown, min: number, max: number): number | null | undefined | "invalid" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "number" && typeof v !== "string") return "invalid";
  const n = typeof v === "number" ? v : Number(v.trim());
  if (!Number.isInteger(n) || n < min || n > max) return "invalid";
  return n;
}

/** Optional free text: undefined = not sent, null = cleared, "invalid" = wrong type / too long. */
export function textField(v: unknown, maxLen: number): string | null | undefined | "invalid" {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string" || v.length > maxLen) return "invalid";
  return v.trim() || null;
}

export const MAX_NAME_LENGTH = 80;

/**
 * A display name when one is being set: trimmed, non-empty, at most 80
 * characters. "" is rejected rather than stored — a blank form field must
 * never be able to wipe the name.
 */
export function validateName(v: unknown): { ok: true; name: string } | { ok: false } {
  if (typeof v !== "string") return { ok: false };
  const name = v.trim();
  if (!name || name.length > MAX_NAME_LENGTH) return { ok: false };
  return { ok: true, name };
}

/** A date-only or full ISO date string that really parses → Date, else null. */
export function parseDateInput(v: unknown): Date | null {
  if (typeof v !== "string" || v.length > 40) return null;
  const s = v.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  // Validate the calendar part strictly (no Feb 30 rolling into March).
  if (normalizeWallInput(s.slice(0, 10)) === null) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * A Web Push endpoint we are willing to POST to later. The server sends
 * requests to whatever URL is stored, so it must be https on a public DNS
 * name — never an IP literal, localhost or an internal-only name, which
 * would turn the reminder scheduler into a way to reach the private network.
 */
export function isPublicHttpsEndpoint(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return false;
  // IPv6 literals arrive bracketed; IPv4 (incl. the decimal/hex forms the
  // URL parser normalizes to dotted quads) is all digits and dots.
  if (host.startsWith("[") || host.includes(":")) return false;
  if (/^[0-9.]+$/.test(host)) return false;
  const labels = host.split(".");
  if (labels.length < 2 || labels.some((l) => l.length === 0)) return false;
  const tld = labels[labels.length - 1];
  if (/^\d+$/.test(tld)) return false;
  if (["localhost", "local", "internal", "lan", "home", "corp", "intranet", "test", "invalid", "example"].includes(tld)) {
    return false;
  }
  return true;
}

/**
 * Cheap pre-check before buffering a request body: true when the declared
 * Content-Length is over the cap. A missing or unparsable header returns
 * false — the caller's own post-read limit still applies.
 */
export function declaredBodyTooLarge(contentLength: string | null, maxBytes: number): boolean {
  if (!contentLength) return false;
  const n = Number(contentLength);
  return Number.isFinite(n) && n > maxBytes;
}

// --- Calendar events (POST /api/events, PUT /api/events/[id]) ---

export interface EventInput {
  title?: string;
  location?: string | null;
  notes?: string | null;
  /** Normalized wall strings — hand to parseWall(). */
  start?: string;
  end?: string | null;
  allDay?: boolean;
  recurrenceInterval?: number;
  recurrenceUntil?: string | null;
  recurrenceCount?: number | null;
  reminderMinutes?: number | null;
}

export type EventInputResult = { ok: true; input: EventInput } | { ok: false; error: string };

const bad = (error: string): EventInputResult => ({ ok: false, error });

/**
 * Validate the date/number/text fields of an event body. "create" requires
 * title and start; "update" checks only what was sent. `category` and
 * `recurrence` are enum-mapped by the routes themselves (unknown values fall
 * back, as before) and are not handled here.
 */
export function parseEventInput(body: unknown, mode: "create" | "update"): EventInputResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Invalid request body");
  const b = body as Record<string, unknown>;
  const input: EventInput = {};

  if (b.title !== undefined || mode === "create") {
    const title = typeof b.title === "string" ? b.title.trim() : "";
    if (!title) return bad(mode === "create" ? "title and start required" : "title must not be empty");
    if (title.length > 300) return bad("title is too long");
    input.title = title;
  }

  for (const [key, max] of [["location", 500], ["notes", 5000]] as const) {
    const v = textField(b[key] === "" ? null : b[key], max);
    if (v === "invalid") return bad(`${key} must be text of at most ${max} characters`);
    if (v !== undefined) input[key] = v;
  }

  if (b.start !== undefined || mode === "create") {
    if (!b.start) return bad("title and start required");
    const start = normalizeWallInput(b.start);
    if (!start) return bad("start must be a date (yyyy-MM-dd) or date-time (yyyy-MM-ddTHH:mm)");
    input.start = start;
  }

  if (b.end !== undefined) {
    if (!b.end) input.end = null;
    else {
      const end = normalizeWallInput(b.end);
      if (!end) return bad("end must be a date (yyyy-MM-dd) or date-time (yyyy-MM-ddTHH:mm)");
      input.end = end;
    }
  }

  if (b.allDay !== undefined && b.allDay !== null) input.allDay = !!b.allDay;

  if (b.recurrenceInterval !== undefined) {
    const raw = b.recurrenceInterval;
    if (raw === null || raw === "") input.recurrenceInterval = 1;
    else {
      const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return bad("recurrenceInterval must be a number");
      // Zero / negative has always meant "every 1"; keep that.
      if (n <= 0) input.recurrenceInterval = 1;
      else if (!Number.isInteger(n) || n > 1000) return bad("recurrenceInterval must be a whole number up to 1000");
      else input.recurrenceInterval = n;
    }
  }

  if (b.recurrenceUntil !== undefined) {
    if (!b.recurrenceUntil) input.recurrenceUntil = null;
    else {
      const until = normalizeWallInput(b.recurrenceUntil);
      if (!until) return bad("recurrenceUntil must be a date (yyyy-MM-dd)");
      input.recurrenceUntil = until;
    }
  }

  if (b.recurrenceCount !== undefined) {
    // 0 has always meant "no count limit".
    const count = intField(b.recurrenceCount === 0 || b.recurrenceCount === "0" ? null : b.recurrenceCount, 1, 10000);
    if (count === "invalid") return bad("recurrenceCount must be a whole number between 1 and 10000");
    if (count !== undefined) input.recurrenceCount = count;
  }

  if (b.reminderMinutes !== undefined) {
    const reminder = intField(b.reminderMinutes, 0, 525600);
    if (reminder === "invalid") return bad("reminderMinutes must be a whole number of minutes");
    if (reminder !== undefined) input.reminderMinutes = reminder;
  }

  return { ok: true, input };
}
