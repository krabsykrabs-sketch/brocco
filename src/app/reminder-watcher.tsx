"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { emitToast } from "@/lib/toast";
import { apiFetch } from "@/lib/use-api";
import { useDataChanged } from "@/lib/capture-context";
import { reminderDue, reminderKey, reminderPhrase } from "@/lib/reminder-window";
import { fmtDate } from "@/lib/i18n";
import { useFeatures, useLang, useT } from "./features-provider";

/**
 * In-app reminder surfacing: while the app is open, events with a reminder
 * offset fire a toast when their reminder window starts. This is the
 * spec-scoped "in-app reminder surfacing" — PWA push (reminders while the
 * app is closed) is a separate future feature.
 *
 * Times: event.start is the user's wall-clock time and the device clock IS
 * the user's clock, so plain string comparison against the local
 * "yyyy-MM-ddTHH:mm" is correct with no timezone math.
 */

interface Occurrence {
  occurrenceKey: string;
  date: string;
  start: string;
  title: string;
  allDay: boolean;
  continuation: boolean;
  reminderMinutes: number | null;
}

const HIDDEN_ON = ["/login", "/signup", "/legal", "/forgot-password", "/reset-password"];
const STORAGE_KEY = "brocco_fired_reminders";
const REFETCH_MS = 5 * 60 * 1000;
const CHECK_MS = 30 * 1000;
const LOOKAHEAD_DAYS = 8;

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function localNowString(): string {
  const d = new Date();
  return `${localDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Today plus a week: a reminder can come well before its event. */
function eventsUrl(): string {
  const d = new Date();
  const from = localDay(d);
  d.setDate(d.getDate() + LOOKAHEAD_DAYS);
  return `/api/events?from=${from}&to=${localDay(d)}`;
}

function loadFired(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function markFired(key: string, date: string) {
  const fired = loadFired();
  fired[key] = date;
  // Prune entries older than yesterday so the map doesn't grow forever
  const today = localNowString().slice(0, 10);
  for (const [k, v] of Object.entries(fired)) {
    if (v < today) delete fired[k];
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(fired));
}

export function ReminderWatcher() {
  const pathname = usePathname();
  const features = useFeatures();
  const eventsRef = useRef<Occurrence[]>([]);
  // The interval below outlives language changes; it reads the translator from here.
  const t = useT();
  const tRef = useRef(t);
  const lang = useLang();
  const langRef = useRef(lang);
  useEffect(() => {
    tRef.current = t;
    langRef.current = lang;
  }, [t, lang]);
  // Reminders come from calendar events — off when the calendar feature is off
  const enabled = features.calendar && !HIDDEN_ON.some((p) => pathname.startsWith(p));

  // Fetch today's events periodically (and when a capture changes the calendar)
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function fetchToday() {
      try {
        const res = await apiFetch(eventsUrl());
        if (!res.ok || cancelled) return;
        const data = await res.json();
        eventsRef.current = (data.events || []) as Occurrence[];
      } catch {
        // Silent — reminders are best-effort while the app is open
      }
    }

    fetchToday();
    const interval = setInterval(fetchToday, REFETCH_MS);
    return () => { cancelled = true; clearInterval(interval); };
  }, [enabled]);

  useDataChanged(["calendar"], () => {
    if (!enabled) return;
    apiFetch(eventsUrl())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) eventsRef.current = d.events || []; })
      .catch(() => {});
  });

  // Check the reminder windows every 30s
  useEffect(() => {
    if (!enabled) return;
    const interval = setInterval(() => {
      const now = localNowString();
      const fired = loadFired();
      for (const e of eventsRef.current) {
        const due = reminderDue(e, now);
        if (!due) continue;
        const key = reminderKey(e);
        if (fired[key]) continue;
        const p = reminderPhrase(e, now, due.minutesLeft);
        const date = fmtDate(p.date, langRef.current, { weekday: "short", day: "numeric", month: "short" });
        const tr = tRef.current;
        const template = {
          now: tr("reminder.toastNow"),
          soon: tr("reminder.toast"),
          today: tr("reminder.toastToday"),
          tomorrow: tr("reminder.toastTomorrow"),
          later: e.allDay ? "⏰ {title} — {date}" : tr("reminder.toastLater"),
          allDayToday: tr("reminder.toastAllDayToday"),
          allDayTomorrow: tr("reminder.toastAllDayTomorrow"),
        }[p.key];
        emitToast({
          text: template
            .replace("{title}", () => e.title)
            .replace("{time}", p.time)
            .replace("{date}", date)
            .replace("{n}", String(p.min)),
          kind: "info",
        });
        markFired(key, e.date);
      }
    }, CHECK_MS);
    return () => clearInterval(interval);
  }, [enabled]);

  return null;
}
