import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { resolveFeatures } from "@/lib/features";
import { isLang } from "@/lib/i18n";
import { isValidTimezone, validateName, parseDateInput, textField } from "@/lib/validation";

export async function GET() {
  try {
    const session = await getSession();
    if (!session.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { name: true, email: true },
    });

    const profile = await prisma.userProfile.findUnique({
      where: { userId: session.userId },
    });

    if (!user || !profile) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({
      name: user.name,
      email: user.email,
      timezone: profile.timezone,
      goalRace: profile.goalRace,
      goalTime: profile.goalTime,
      goalRaceDate: profile.goalRaceDate,
      yearsRunning: profile.yearsRunning,
      weeklyKmBaseline: profile.weeklyKmBaseline ? Number(profile.weeklyKmBaseline) : null,
      hrMaxBpm: profile.hrMaxBpm,
      features: resolveFeatures(profile.features),
      language: profile.language,
      primarySport: profile.primarySport,
      icsFeedUrl: profile.icsToken ? `${process.env.BASE_URL}/api/calendar/ics?token=${profile.icsToken}` : null,
      stravaConnected: !!profile.stravaAccessToken,
      stravaAthleteId: profile.stravaAthleteId,
      stravaLastSyncAt: profile.stravaLastSyncAt?.toISOString() || null,
      stravaLastSyncError: profile.stravaLastSyncError,
      stravaNeedsReconnect: profile.stravaNeedsReconnect,
      intervalsConnected: !!profile.intervalsApiKey,
      intervalsAthleteId: profile.intervalsAthleteId,
      onboardingCompleted: profile.onboardingCompleted,
    });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session.userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { name, timezone, goalRace, goalTime, goalRaceDate, hrMaxBpm, features, language, primarySport, onboardingCompleted } = body;

    // Everything is validated BEFORE the first write, so a rejected field
    // can't leave the name saved and the rest not. Fields that were not sent
    // (undefined) are left alone.
    let newName: string | undefined;
    if (name !== undefined) {
      // "" is refused, not stored: the settings form sends the whole
      // profile, and a blanked field used to wipe the name.
      const v = validateName(name);
      if (!v.ok) {
        return NextResponse.json({ error: "Name must be between 1 and 80 characters" }, { status: 400 });
      }
      newName = v.name;
    }

    const profileUpdate: Record<string, unknown> = {};
    if (timezone !== undefined) {
      // Stored verbatim and fed to Intl on every request afterwards — an
      // unknown zone made each of those fall back or throw.
      if (!isValidTimezone(timezone)) {
        return NextResponse.json({ error: "Unknown timezone" }, { status: 400 });
      }
      profileUpdate.timezone = timezone;
    }
    for (const [key, value] of [["goalRace", goalRace], ["goalTime", goalTime]] as const) {
      const v = textField(value === "" ? null : value, 200);
      if (v === "invalid") {
        return NextResponse.json({ error: `${key} must be text of at most 200 characters` }, { status: 400 });
      }
      if (v !== undefined) profileUpdate[key] = v;
    }
    if (goalRaceDate !== undefined) {
      if (!goalRaceDate) {
        profileUpdate.goalRaceDate = null;
      } else {
        const d = parseDateInput(goalRaceDate);
        if (!d) return NextResponse.json({ error: "Goal date is not a valid date" }, { status: 400 });
        profileUpdate.goalRaceDate = d;
      }
    }
    if (hrMaxBpm !== undefined) {
      const n = Number(hrMaxBpm);
      profileUpdate.hrMaxBpm = hrMaxBpm && n > 0 && n < 250 ? Math.round(n) : null;
    }
    // Unknown codes are ignored rather than stored, so a bad value can never
    // leave the app in a language that has no dictionary.
    if (language !== undefined) profileUpdate.language = isLang(language) ? language : null;
    // Free text (the coach saves whatever the athlete said); "" / "running"
    // mean the running default and are stored as null.
    if (primarySport !== undefined) {
      const v = String(primarySport || "").trim().toLowerCase().slice(0, 40);
      profileUpdate.primarySport = v && v !== "running" && v !== "run" ? v : null;
    }
    // One-way: the first-run sheet marks itself done; nothing un-does it.
    if (onboardingCompleted === true) profileUpdate.onboardingCompleted = true;
    if (features !== undefined) {
      // Normalize through resolveFeatures so only known keys with boolean
      // values are ever stored
      profileUpdate.features = resolveFeatures(features) as unknown as object;
    }

    if (newName !== undefined) {
      await prisma.user.update({
        where: { id: session.userId },
        data: { name: newName },
      });
    }

    if (Object.keys(profileUpdate).length > 0) {
      await prisma.userProfile.update({
        where: { userId: session.userId },
        data: profileUpdate,
      });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
