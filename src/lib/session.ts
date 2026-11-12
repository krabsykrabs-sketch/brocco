import { getIronSession, IronSession } from "iron-session";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { sessionOptions, type SessionData } from "@/lib/session-options";

// Cookie settings live in session-options.ts (shared with the middleware,
// which slides the 30-day expiry forward while the user stays active).
export { sessionOptions };
export type { SessionData };

export async function getSession(): Promise<IronSession<SessionData>> {
  const cookieStore = await cookies();
  const session = await getIronSession<SessionData>(cookieStore, sessionOptions);
  // iron-session cookies are stateless, so a stolen cookie used to survive a
  // password reset for its whole life. One primary-key lookup per
  // request closes that: any epoch bump on the user invalidates every
  // cookie issued before it.
  if (session.userId) {
    const u = await prisma.user.findUnique({ where: { id: session.userId }, select: { sessionEpoch: true } });
    if (!u || u.sessionEpoch !== (session.epoch ?? 0)) session.destroy();
  }
  return session;
}
