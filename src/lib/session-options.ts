import type { SessionOptions } from "iron-session";

/**
 * Cookie settings and the sliding-expiry rule, shared by the route-side
 * session (lib/session.ts) and the middleware. Lives apart from session.ts
 * because that module imports Prisma, which the middleware must not pull in.
 */

export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days

export interface SessionData {
  userId: string;
  email: string;
  /** Mirrors User.sessionEpoch; a mismatch means the password or email
   * changed since this cookie was issued and it is no longer valid. */
  epoch?: number;
  /** When the cookie was last (re)issued, ms since epoch. The middleware
   * re-seals the cookie once this is older than half the max age, so an
   * active user is never logged out mid-use. Absent on cookies issued before
   * sliding sessions existed — those are refreshed once, not invalidated. */
  refreshedAt?: number;
}

export const sessionOptions: SessionOptions = {
  password: process.env.SESSION_SECRET!,
  cookieName: "brocco_session",
  // The seal carries its own expiry, independent of the cookie's, and
  // iron-session defaults it to 14 days — shorter than the cookie now lives.
  // Without this a 30-day cookie would silently stop unsealing after two weeks.
  ttl: SESSION_MAX_AGE_S + 60,
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "lax" as const,
    maxAge: SESSION_MAX_AGE_S,
  },
};

/**
 * True when the cookie should be re-issued: it has no timestamp yet, it is
 * past half-life, or its timestamp is nonsense (in the future / not a number).
 */
export function sessionNeedsRefresh(refreshedAt: unknown, nowMs: number = Date.now()): boolean {
  if (typeof refreshedAt !== "number" || !Number.isFinite(refreshedAt)) return true;
  if (refreshedAt > nowMs + 60_000) return true;
  return nowMs - refreshedAt > (SESSION_MAX_AGE_S * 1000) / 2;
}
