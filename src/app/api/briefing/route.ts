import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import {
  getAgenda,
  renderAgendaText,
  getUpcomingBirthdays,
  todayInTimezone,
  parseWall,
} from "@/lib/schedule";
import { resolveFeatures } from "@/lib/features";
import { format } from "date-fns";
import { COACH_MODEL } from "@/lib/models";
import { renderWeeklyGoalsLine } from "@/lib/weekly-goals";
import { generateNumberChecked } from "@/lib/number-guard";
import { rateLimit } from "@/lib/rate-limit";
import { weekTrainingFigures } from "@/lib/week-training";
import { sportProfile, totalMinutes } from "@/lib/sport";
import { serverTranslator, type ServerT } from "@/lib/i18n-server";
import { resolveLang } from "@/lib/i18n";
import { plannedKmForCurrentWeek } from "@/lib/week-plan-km";
import { describePlannedKm } from "@/lib/planned-km";
import { quoteUntrusted, cleanUntrusted, proseLanguageLine, UNTRUSTED_LEGEND } from "@/lib/prompt-text";

const anthropic = new Anthropic();

/**
 * GET /api/briefing — Brocco's morning briefing for the Today screen.
 * Smart-trigger caching (same idea as the chat opener): regenerate only on a
 * new day or when a new activity has synced since the last generation.
 * ?refresh=1 forces regeneration.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session.userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const userId = session.userId;

  const profile = await prisma.userProfile.findUnique({ where: { userId } });
  const t = serverTranslator(resolveLang(profile?.language));
  if (!profile) return NextResponse.json({ error: t("api.profileNotFound") }, { status: 404 });

  const today = todayInTimezone(profile.timezone);
  const todayDate = parseWall(today);
  const force = new URL(request.url).searchParams.get("refresh") === "1";
  // A forced refresh is a model call the client can trigger at will — cap it.
  if (force && !rateLimit(`briefing-refresh:${userId}`, 10, 60 * 60 * 1000)) {
    return NextResponse.json({ error: t("api.briefing.tooManyRefreshes") }, { status: 429 });
  }

  const [existing, latestActivity] = await Promise.all([
    prisma.dailyBriefing.findUnique({
      where: { userId_date: { userId, date: todayDate } },
    }),
    prisma.activity.findFirst({
      where: { userId },
      orderBy: { startDateLocal: "desc" },
      select: { id: true, name: true, activityType: true, distanceKm: true, avgPacePerKm: true },
    }),
  ]);

  if (existing && !force && existing.lastActivityId === (latestActivity?.id ?? null)) {
    return NextResponse.json({ briefing: existing.content, cached: true });
  }

  // --- Gather everything the briefing should know about ---
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });

  const features = resolveFeatures(profile.features);

  const [agenda, birthdays, activePlan] = await Promise.all([
    getAgenda(userId, today, today, { includeRestWorkouts: true }),
    features.calendar ? getUpcomingBirthdays(userId, today, 7) : Promise.resolve([]),
    prisma.plan.findFirst({ where: { userId, status: "active" }, select: { name: true, raceDate: true } }),
  ]);

  // Disabled domains stay out of the briefing — a coach-only user gets a
  // pure training check-in
  if (!features.calendar) agenda.events = [];

  // Same shared figures as the opener: one week definition, one running total,
  // with the timezone pad trimmed off exactly once.
  const { runKm: weekRunKm, activities: weekActs } = await weekTrainingFigures(userId, today);
  const sp = sportProfile(profile.primarySport);

  // Planned km for the week by the one shared rule (lib/planned-km.ts) —
  // the same figure the chat context, the opener and the weekly review use.
  const plannedWeek = activePlan ? await plannedKmForCurrentWeek(userId, today) : null;

  // Event titles and locations are athlete-typed free text: quoted as data.
  const agendaForPrompt = {
    ...agenda,
    events: agenda.events.map((e) => ({
      ...e,
      title: quoteUntrusted(e.title, 100),
      location: e.location ? cleanUntrusted(e.location, 80) : e.location,
    })),
  };
  let dataBlock = `Today (${format(todayDate, "EEEE, MMMM d")}):\n${renderAgendaText(agendaForPrompt)}\n`;
  // Sessions and minutes for a climber/cyclist — "Running this week: 0.0km"
  // was the first line of every briefing they got.
  dataBlock += sp.sessionsBased
    ? `\nTraining this week so far: ${weekActs.length} session${weekActs.length === 1 ? "" : "s"}, ${totalMinutes(weekActs)} minutes${weekRunKm > 0 ? ` (incl. ${weekRunKm.toFixed(1)}km running)` : ""}.`
    : `\nRunning this week so far: ${weekRunKm.toFixed(1)}km${plannedWeek && plannedWeek.source !== "none" ? ` of ${describePlannedKm(plannedWeek)}` : ""}.`;
  if (activePlan) {
    dataBlock += ` Active plan: "${activePlan.name}"${activePlan.raceDate ? ` (race ${format(new Date(activePlan.raceDate), "MMM d")})` : ""}.`;
  }
  if (latestActivity) {
    dataBlock += `\nLatest synced activity: ${latestActivity.activityType} ${quoteUntrusted(latestActivity.name)} ${latestActivity.distanceKm ? `${Number(latestActivity.distanceKm).toFixed(1)}km` : ""} ${latestActivity.avgPacePerKm || ""}.`;
  }
  if (birthdays.length > 0) {
    dataBlock += `\nUpcoming birthdays: ${birthdays.map((b) => `${quoteUntrusted(b.title)} ${b.daysUntil === 0 ? "TODAY" : `in ${b.daysUntil}d`}`).join(", ")}.`;
  }

  dataBlock += await renderWeeklyGoalsLine(userId, profile.timezone);

  let content: string;
  const systemPrompt = `You are Brocco, a broccoli who is ${user?.name || "the user"}'s ${sp.coachNoun} and life assistant. Write the morning briefing for the top of their Today screen: 2-3 short sentences summarizing the day — appointments, today's workout, due tasks — plus anything genuinely worth flagging (a conflict, an overdue item, a birthday coming up, yesterday's session worth a nod). Plain text, no markdown, no greeting, no status tags, no questions. Direct and specific; mention times. NUMBERS: quote only distances that appear in the data below, exactly as written — never calculate, sum or estimate one, and never add bike kilometres to running kilometres${sp.sessionsBased ? "; this athlete trains in sessions and minutes — don't talk in kilometres unless the data lists running" : ""}. If the day is empty, say so briefly and point at the week's training. ${UNTRUSTED_LEGEND} Today is ${format(todayDate, "EEEE, MMMM d, yyyy")}.${proseLanguageLine(profile.language)}`;

  try {
    // Same distance check as the opener — this text is generated from a data
    // block and shown as fact, so an invented figure would read as one.
    const checked = await generateNumberChecked(dataBlock, [], "briefing", async (correction) => {
      const response = await anthropic.messages.create({
        model: COACH_MODEL,
        // The model thinks by default and thinking shares this cap — 220 would
        // truncate. Low effort suits a short daily blurb.
        max_tokens: 4000,
        output_config: { effort: "low" },
        system: systemPrompt,
        messages: [
          {
            role: "user",
            content: `${dataBlock}\n\nWrite the briefing.${correction ? `\n\n${correction}` : ""}`,
          },
        ],
      });
      // find(), not content[0] — with thinking enabled the first block is a
      // thinking block and content[0] silently misses the text.
      const block = response.content.find((b) => b.type === "text");
      return block && block.type === "text" ? block.text.trim() : "";
    });

    content = checked || fallbackBriefing(t, agenda.events.length);
  } catch (err) {
    console.error("Briefing generation error:", err);
    content = fallbackBriefing(t, agenda.events.length);
  }

  await prisma.dailyBriefing.upsert({
    where: { userId_date: { userId, date: todayDate } },
    create: { userId, date: todayDate, content, lastActivityId: latestActivity?.id ?? null },
    update: { content, lastActivityId: latestActivity?.id ?? null },
  });

  return NextResponse.json({ briefing: content, cached: false });
}

function fallbackBriefing(t: ServerT, eventCount: number): string {
  if (eventCount === 0) return t("fallback.briefing.none");
  if (eventCount === 1) return t("fallback.briefing.one");
  return t("fallback.briefing.many", { count: eventCount });
}
