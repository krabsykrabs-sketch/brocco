import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { artEntryFor } from "@/lib/exercise-art";

/**
 * POST /api/exercise-feedback — the player reports an exercise the athlete
 * couldn't follow: `unclear` (they said the picture isn't clear) or `missing`
 * (the workout named an exercise we have no figure for). Fire-and-forget
 * from the client; read the tally with scripts/exercise-feedback.ts.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!rateLimit(`exercise-feedback:${session.userId}`, 60, 60 * 60 * 1000)) {
    return NextResponse.json({ ok: true });
  }

  const body = await request.json().catch(() => null);
  const kind = body?.kind;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";
  if ((kind !== "unclear" && kind !== "missing") || !name) {
    return NextResponse.json({ error: "kind and name are required" }, { status: 400 });
  }
  const art = typeof body?.art === "string" ? body.art : null;
  const slug = artEntryFor(name, art)?.slug ?? null;

  await prisma.exerciseFeedback.upsert({
    where: { userId_kind_name: { userId: session.userId, kind, name } },
    create: { userId: session.userId, kind, name, slug },
    update: { count: { increment: 1 }, slug },
  });
  return NextResponse.json({ ok: true });
}
