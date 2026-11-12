import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { parseWall, wallString } from "@/lib/schedule";
import { parseEventInput } from "@/lib/validation";
import type { EventCategory, RecurrenceFreq } from "@prisma/client";

const CATEGORIES = ["work", "family", "training", "social", "health", "birthday", "other"];
const FREQS = ["none", "daily", "weekly", "monthly", "yearly"];

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const event = await prisma.event.findFirst({ where: { id, userId: session.userId } });
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({
    event: {
      id: event.id,
      title: event.title,
      location: event.location,
      notes: event.notes,
      category: event.category,
      start: wallString(event.startAt),
      end: event.endAt ? wallString(event.endAt) : null,
      allDay: event.allDay,
      recurrence: event.recurrence,
      recurrenceInterval: event.recurrenceInterval,
      recurrenceUntil: event.recurrenceUntil ? wallString(event.recurrenceUntil).slice(0, 10) : null,
      recurrenceCount: event.recurrenceCount,
      reminderMinutes: event.reminderMinutes,
    },
  });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const event = await prisma.event.findFirst({ where: { id, userId: session.userId } });
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Validated up front: an unparsable date or non-numeric number is a 400,
  // not the 500 Prisma used to answer with.
  const body = await request.json().catch(() => null);
  const parsed = parseEventInput(body, "update");
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const input = parsed.input;

  const data: Record<string, unknown> = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.location !== undefined) data.location = input.location;
  if (input.notes !== undefined) data.notes = input.notes;
  if (body.category !== undefined && CATEGORIES.includes(body.category)) data.category = body.category as EventCategory;
  if (input.start !== undefined) data.startAt = parseWall(input.start);
  if (input.end !== undefined) data.endAt = input.end ? parseWall(input.end) : null;
  if (input.allDay !== undefined) data.allDay = input.allDay;
  if (body.recurrence !== undefined) {
    data.recurrence = (FREQS.includes(body.recurrence) ? body.recurrence : "none") as RecurrenceFreq;
  }
  // until/count/interval only change when explicitly sent — the edit form
  // always includes `recurrence`, and blanket-resetting these would silently
  // turn a voice-created "next 10 Mondays" into an infinite series on any edit.
  if (input.recurrenceInterval !== undefined) data.recurrenceInterval = input.recurrenceInterval;
  if (input.recurrenceUntil !== undefined) {
    data.recurrenceUntil = input.recurrenceUntil ? parseWall(input.recurrenceUntil) : null;
  }
  if (input.recurrenceCount !== undefined) data.recurrenceCount = input.recurrenceCount;
  // Clearing recurrence entirely does drop the rule's parameters
  if (body.recurrence === "none") {
    data.recurrenceInterval = 1;
    data.recurrenceUntil = null;
    data.recurrenceCount = null;
  }
  if (input.reminderMinutes !== undefined) data.reminderMinutes = input.reminderMinutes;

  await prisma.event.update({ where: { id: event.id }, data });
  return NextResponse.json({ ok: true });
}

/** DELETE /api/events/[id]?scope=occurrence&date=yyyy-MM-dd — or whole series by default */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const event = await prisma.event.findFirst({ where: { id, userId: session.userId } });
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { searchParams } = new URL(request.url);
  if (searchParams.get("scope") === "occurrence" && event.recurrence !== "none") {
    const date = searchParams.get("date")?.slice(0, 10);
    if (!date) return NextResponse.json({ error: "date required for occurrence delete" }, { status: 400 });
    const exdates = Array.isArray(event.exdates) ? (event.exdates as string[]) : [];
    if (!exdates.includes(date)) exdates.push(date);
    await prisma.event.update({ where: { id: event.id }, data: { exdates } });
    return NextResponse.json({ ok: true, removedOccurrence: date });
  }

  await prisma.event.delete({ where: { id: event.id } });
  return NextResponse.json({ ok: true });
}
