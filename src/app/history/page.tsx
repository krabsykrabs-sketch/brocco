"use client";

import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/app/nav";
import { useT, useFmt } from "@/app/features-provider";
import { useApi } from "@/lib/use-api";
import { LoadError, StaleStrip } from "@/app/components/load-state";
import { formatDuration, formatClock as fmtSecs, activityTypeLabel } from "@/lib/format";
import { ZONE_COLORS, KIND_COLORS } from "@/lib/chart-colors";
import { RUN_TYPES, CYCLE_TYPES, CLIMB_TYPES, STRENGTH_TYPES } from "@/lib/activity-types";
import { localToday } from "@/lib/local-date";

interface Activity {
  id: string;
  source: string;
  stravaId: string | null;
  name: string;
  activityType: string;
  distanceKm: string | null;
  durationMin: string;
  movingTimeMin: string | null;
  avgPacePerKm: string | null;
  avgHeartRate: number | null;
  elevationGainM: string | null;
  perceivedEffort: number | null;
  startDate: string;
  startDateLocal: string;
}

const KIND_OF: [string[], keyof typeof KIND_COLORS][] = [
  [RUN_TYPES, "run"], [CYCLE_TYPES, "ride"], [CLIMB_TYPES, "climb"], [STRENGTH_TYPES, "strength"],
];
const kindColor = (type: string) => KIND_COLORS[KIND_OF.find(([types]) => types.includes(type))?.[1] ?? "other"];

/** Monday of the week a wall-clock timestamp falls in, yyyy-MM-dd. */
function weekOf(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** One activity in two lines; everything else is one tap away. */
function ActivityRow({ activity }: { activity: Activity }) {
  const t = useT();
  const fmt = useFmt();
  // startDateLocal is the athlete's wall clock stored in a UTC field — read it
  // back verbatim, or an evening session slips onto the next day east of UTC.
  const day = fmt.wallDate(activity.startDateLocal, { weekday: "short", day: "numeric", month: "short" });
  const duration = formatDuration(parseFloat(activity.durationMin), t);
  const details = [
    activity.distanceKm ? duration : null,
    activity.avgPacePerKm,
    // Heart rate only where there is no pace: three numbers squeeze the name out.
    activity.avgHeartRate && !activity.avgPacePerKm ? `${activity.avgHeartRate} ${t("history.bpm")}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <Link href={`/activity/${activity.id}`} className="flex items-center gap-3 px-3.5 py-2.5 min-h-14 hover:bg-ghost">
      <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full border border-ink/60 flex-shrink-0" style={{ backgroundColor: kindColor(activity.activityType) }} />
      <div className="flex-1 min-w-0">
        <h3 className="text-sm font-bold text-ink truncate">{activity.name}</h3>
        <p className="text-xs text-moss font-semibold truncate">{day} · {activityTypeLabel(activity.activityType, t)}</p>
      </div>
      <div className="text-right flex-shrink-0 tabular-nums">
        <p className="text-sm font-extrabold text-ink">
          {activity.distanceKm ? `${fmt.number(parseFloat(activity.distanceKm), 1)} ${t("common.km")}` : duration}
        </p>
        {details && <p className="text-[11px] text-moss font-semibold">{details}</p>}
      </div>
    </Link>
  );
}

/** The page of activities under one heading per week. */
function ActivityWeeks({ activities }: { activities: Activity[] }) {
  const t = useT();
  const fmt = useFmt();
  const weeks: { monday: string; rows: Activity[] }[] = [];
  for (const a of activities) {
    const monday = weekOf(a.startDateLocal);
    if (weeks[weeks.length - 1]?.monday === monday) weeks[weeks.length - 1].rows.push(a);
    else weeks.push({ monday, rows: [a] });
  }
  const thisWeek = weekOf(localToday());
  return (
    <div className="space-y-4">
      {weeks.map((w) => (
        <section key={w.monday}>
          <h2 className="label-xs mb-1.5">
            {w.monday === thisWeek ? t("today.thisWeek") : t("history.weekOf").replace("{d}", fmt.date(w.monday, { day: "numeric", month: "short", year: "numeric" }))}
          </h2>
          <div className="sticker overflow-hidden divide-y-2 divide-shade/40">
            {w.rows.map((a) => <ActivityRow key={a.id} activity={a} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

interface WeekSessionMix {
  weekStart: string;
  label: string;
  sessions: number;
  minutes: number;
  byKind: { climb: number; strength: number; run: number; ride: number; other: number };
}

interface PaceCurveEntry {
  distanceM: number; label: string; bestTimeSec: number; paceSecPerKm: number;
  activityName: string; date: string; prevBestTimeSec: number | null;
}
interface WeekZoneMix {
  weekStart: string; label: string; runKm: number; analyzedMin: number;
  zoneMin: [number, number, number, number, number]; hardPct: number | null;
}

/**
 * 90-day best efforts + 8-week zone mix, computed from stored per-run
 * analyses. Collapsed into a compact card at the top of History.
 */
function TrendsSection() {
  const t = useT();
  const fmt = useFmt();
  // Supplementary card: with no data (still loading, or the load failed and
  // nothing is cached) it simply isn't drawn — the activity list below carries
  // the screen's own error state.
  const { data } = useApi<{ paceCurve?: PaceCurveEntry[]; weeklyZones?: WeekZoneMix[]; weeklySessions?: WeekSessionMix[] }>(
    "/api/trends",
    { domains: ["activities"] },
  );
  const paceCurve = data?.paceCurve || [];
  const weeks = data?.weeklyZones || [];
  const sessionWeeks = data?.weeklySessions || [];
  const loaded = !!data;

  const hasZones = weeks.some((w) => w.analyzedMin > 0);
  // Sessions-per-week is the trend every athlete has. Shown whenever there
  // is non-running training in the window, or nothing running-specific to
  // show — a climber's History used to have no trends card at all.
  const nonRunMinutes = sessionWeeks.reduce((s, w) => s + w.minutes - w.byKind.run, 0);
  const hasSessions = sessionWeeks.some((w) => w.sessions > 0) && (nonRunMinutes > 0 || (paceCurve.length === 0 && !hasZones));
  if (!loaded || (paceCurve.length === 0 && !hasZones && !hasSessions)) return null;

  const maxMin = Math.max(...weeks.map((w) => w.zoneMin.reduce((a, b) => a + b, 0)), 1);
  const maxSessionMin = Math.max(...sessionWeeks.map((w) => w.minutes), 1);
  const KIND_LABELS: Record<string, string> = {
    climb: t("history.kindClimb"), strength: t("history.kindStrength"), run: t("history.kindRun"), ride: t("history.kindRide"), other: t("history.kindOther"),
  };
  // Week labels come from the API in English ("Jul 14"); weekStart is a plain
  // yyyy-MM-dd so the label is rebuilt here in the app language.
  const weekLabel = (weekStart: string) => fmt.date(weekStart, { day: "numeric", month: "short" });
  const weekDay = (weekStart: string) => fmt.date(weekStart, { day: "numeric" });
  const EFFORT_LABELS: Record<number, string> = { 1000: "1k", 1609: t("history.oneMile"), 5000: "5k", 10000: "10k" };
  const kindsPresent = (["climb", "strength", "run", "ride", "other"] as const).filter((k) => sessionWeeks.some((w) => w.byKind[k] > 0));

  return (
    <div className="mb-6 space-y-4">
      {hasSessions && (
        <div className="sticker p-4">
          <p className="label-xs mb-3">{t("history.sessionsPerWeek")}</p>
          <div className="flex items-end gap-1.5 h-20">
            {sessionWeeks.map((w) => (
              <div key={w.weekStart} className="flex-1 flex flex-col justify-end h-full" title={`${weekLabel(w.weekStart)}: ${w.sessions} ${fmt.plural(w.sessions, t("history.sessionOne"), t("history.sessionMany"))}, ${w.minutes} ${t("common.min")}`}>
                <div className="w-full flex flex-col-reverse rounded-[4px] overflow-hidden" style={{ height: `${(w.minutes / maxSessionMin) * 100}%` }}>
                  {kindsPresent.map((k) =>
                    w.byKind[k] > 0 ? (
                      <div key={k} style={{ height: `${(w.byKind[k] / Math.max(w.minutes, 1)) * 100}%`, backgroundColor: KIND_COLORS[k] }} className="w-full" />
                    ) : null
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-1.5 mt-1">
            {sessionWeeks.map((w) => (
              <p key={w.weekStart} className="flex-1 text-center text-[9px] text-sage font-bold">{w.sessions || ""}</p>
            ))}
          </div>
          <p className="text-[10px] text-sage font-semibold mt-1.5">
            {kindsPresent.map((k) => (
              <span key={k} className="mr-2"><span className="inline-block w-2 h-2 rounded-sm mr-1 align-middle" style={{ backgroundColor: KIND_COLORS[k] }} />{KIND_LABELS[k]}</span>
            ))}
            · {t("history.numberIsSessions")}
          </p>
        </div>
      )}
      {paceCurve.length > 0 && (
        <div className="sticker p-4">
          <p className="label-xs mb-3">{t("history.bestEfforts90")}</p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {paceCurve.map((e) => {
              const improved = e.prevBestTimeSec != null && e.bestTimeSec < e.prevBestTimeSec;
              return (
                <div key={e.distanceM}>
                  <p className="label-xs">{EFFORT_LABELS[e.distanceM] || e.label}</p>
                  <p className="text-base font-extrabold text-ink font-mono">{fmtSecs(e.bestTimeSec)}</p>
                  <p className="text-[10px] text-moss font-semibold">
                    {fmtSecs(e.paceSecPerKm)}/km
                    {e.prevBestTimeSec != null && (
                      <span className={improved ? "text-leaf font-bold ml-1" : "text-sage ml-1"}>
                        {improved ? "▼" : "▲"} {fmtSecs(Math.abs(e.bestTimeSec - e.prevBestTimeSec))}
                      </span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-sage font-semibold mt-2">{t("history.vsPrev90")}</p>
        </div>
      )}

      {hasZones && (
        <div className="sticker p-4">
          <p className="label-xs mb-3">{t("history.weeklyIntensity")}</p>
          <div className="flex items-end gap-1.5 h-20">
            {weeks.map((w) => {
              const total = w.zoneMin.reduce((a, b) => a + b, 0);
              return (
                <div key={w.weekStart} className="flex-1 flex flex-col justify-end h-full" title={`${weekLabel(w.weekStart)}: ${fmt.number(w.runKm, 1, 0)}${t("common.km")}${w.hardPct != null ? `, ${w.hardPct}% ${t("history.hard")}` : ""}`}>
                  <div className="w-full flex flex-col-reverse rounded-[4px] overflow-hidden" style={{ height: `${(total / maxMin) * 100}%` }}>
                    {w.zoneMin.map((min, zi) =>
                      min > 0 ? (
                        <div key={zi} style={{ height: `${(min / Math.max(total, 1)) * 100}%`, backgroundColor: ZONE_COLORS[zi] }} className="w-full" />
                      ) : null
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex gap-1.5 mt-1">
            {weeks.map((w) => (
              <p key={w.weekStart} className="flex-1 text-center text-[9px] text-sage font-bold">{weekDay(w.weekStart)}</p>
            ))}
          </div>
          <p className="text-[10px] text-sage font-semibold mt-1.5">
            {t("history.hardShare")}: {weeks.filter((w) => w.hardPct != null).map((w) => `${w.hardPct}%`).join(" · ") || "–"}
          </p>
        </div>
      )}
    </div>
  );
}

export default function HistoryPage() {
  const t = useT();
  const fmt = useFmt();
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState("");

  const params = new URLSearchParams({ page: String(page), limit: "20" });
  if (typeFilter) params.set("type", typeFilter);
  const { data, error, loading, fetchedAt, isPrevious, refresh } = useApi<{
    activities: Activity[]; totalPages: number; total: number;
  }>(`/api/strava/activities?${params}`, { domains: ["activities"], keepPrevious: true });
  const activities = data?.activities || [];
  const totalPages = data?.totalPages ?? 1;
  const total = data?.total ?? 0;

  return (
    <main className="min-h-screen max-w-2xl mx-auto px-4 pb-24">
      <PageHeader
        title={t("history.title")}
        right={data && <span className="text-xs text-sage font-bold">{total} {fmt.plural(total, t("history.activityOne"), t("history.activityMany"))}</span>}
      />
      <div className="h-4" />

      <TrendsSection />

      <div className="mb-4">
        <select
          value={typeFilter}
          onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
          className="field w-auto"
          aria-label={t("history.filterLabel")}
        >
          <option value="">{t("history.all")}</option>
          <option value="Run">{t("history.runs")}</option>
          <option value="Ride">{t("history.rides")}</option>
          <option value="Hike">{t("history.hikeWalk")}</option>
          <option value="Swim">{t("history.swim")}</option>
          <option value="RockClimbing">{t("history.climbs")}</option>
          <option value="WeightTraining">{t("history.strength")}</option>
          <option value="Yoga">{t("workout.tabYoga")}</option>
        </select>
      </div>

      {/* "No activities yet" is only ever said about a load that SUCCEEDED. */}
      {!data ? (
        error && !loading ? (
          <LoadError error={error} onRetry={refresh} />
        ) : (
          <div className="text-moss text-center py-12 font-semibold">{t("common.loading")}</div>
        )
      ) : activities.length === 0 ? (
        <div className="text-center py-12">
          <StaleStrip error={error} fetchedAt={fetchedAt} onRetry={refresh} className="mb-4 text-left" />
          <p className="text-moss font-semibold mb-2">{t("history.noActivities")}</p>
          <p className="text-sage text-sm font-semibold">
            {t("history.connectStravaPrefix")}{" "}
            <Link href="/settings" className="text-leaf font-bold underline">
              {t("nav.settings")}
            </Link>{" "}
            {t("history.connectStravaSuffix")}
          </p>
        </div>
      ) : (
        <>
          <StaleStrip error={error} fetchedAt={fetchedAt} onRetry={refresh} className="mb-3" />
          <div className={isPrevious ? "opacity-60" : ""} aria-busy={isPrevious}>
            <ActivityWeeks activities={activities} />
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 mt-6">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="btn-quiet px-4 py-2.5 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {t("calendar.previous")}
              </button>
              <span className="text-sm text-moss font-semibold">
                {page} / {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="btn-quiet px-4 py-2.5 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {t("calendar.next")}
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
