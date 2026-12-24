"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { flattenSegments, type WorkoutDefinition, type Segment } from "@/lib/guided-workout";
import { emitToast } from "@/lib/toast";
import { emitDataChanged } from "@/lib/capture-context";
import { guideFor } from "@/lib/exercise-guide";
import ExerciseVisual, { hasExerciseVisual } from "./exercise-visual";
import HowToSheet from "./how-to-sheet";
import { useT, useLang } from "@/app/features-provider";
import { localeFor } from "@/lib/i18n";
import FlowStage from "./flow-stage";
import RpePills from "@/app/activity/rpe-pills";
import { saveActiveWorkout, clearActiveWorkout } from "@/lib/workout-resume";
import { enterFromSheet } from "@/lib/sheet-history";
import { logWorkout, type WorkoutLog } from "@/lib/workout-log";

/**
 * Full-screen workout player. Deadline-based timing (endTime vs Date.now())
 * so a backgrounded tab doesn't drift; Web-Audio beeps at 3-2-1 and on
 * transitions; SpeechSynthesis announces each segment; screen wake-lock keeps
 * the phone on mid-plank. Rep-based segments show a big Done button instead
 * of a countdown.
 *
 * Yoga definitions (`kind: "yoga"`) run the same engine in flow mode: no
 * countdown beeps, a soft two-tone chime at each pose change, Brocco reads
 * "<pose>. <breath cue>", and the centre is a progress ring with breath
 * pacing (FlowStage) instead of the big digits. Logging on finish/quit is
 * shared unchanged.
 */

/** localStorage prefs are per mode: a quiet yoga setup shouldn't mute the gym timer. */
function readPref(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}
function savePref(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "on" : "off");
  } catch {
    /* storage unavailable */
  }
}

const EST_SEC_PER_REP = 3;

interface PlayerProps {
  title: string;
  definition: WorkoutDefinition;
  /** Saved workout id — enables "log to training" on finish; null for presets */
  workoutId: string | null;
  /** Picking up a workout that was left mid-way (see lib/workout-resume). */
  resume?: PlayerResume | null;
  onExit: () => void;
}

export interface PlayerResume {
  idx: number;
  remainingSec: number | null;
  startedAtMs: number;
  elapsedMs: number;
}

/** Marks the history entry the player pushes, so the back gesture lands on it instead of leaving. */
const HISTORY_MARK = "broccoWorkoutPlayer";

function segEstSec(s: Segment): number {
  return s.seconds ?? (s.reps ? s.reps * EST_SEC_PER_REP : 30);
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.max(0, Math.ceil(sec % 60));
  return m > 0 ? `${m}:${s.toString().padStart(2, "0")}` : `${s}`;
}

/* Page ground tint per phase — cream family, still glanceable mid-exercise */
const KIND_BG: Record<Segment["kind"], string> = {
  prep: "bg-[#faeed8]",
  warmup: "bg-[#faeed8]",
  work: "bg-cream",
  rest: "bg-[#e3eefa]",
  cooldown: "bg-ghost",
};

/* Progress fill inside the active exercise sticker */
const KIND_FILL: Record<Segment["kind"], string> = {
  prep: "bg-sun/40",
  warmup: "bg-sun/40",
  work: "bg-brocco",
  rest: "bg-sky/40",
  cooldown: "bg-ghost",
};

export default function WorkoutPlayer({ title, definition, workoutId, resume, onExit }: PlayerProps) {
  const t = useT();
  const lang = useLang();
  const yoga = definition.kind === "yoga";
  const prefPrefix = yoga ? "brocco_yoga" : "brocco_wo";
  // Segment labels ("Get ready", "Rest", "Round 2/3") come out of the
  // engine already in the app language; exercise names are the definition's.
  const segments = useMemo(() => flattenSegments(definition, lang), [definition, lang]);
  const totalEstSec = useMemo(() => segments.reduce((s, seg) => s + segEstSec(seg), 0), [segments]);

  // A resumed workout starts where it was left, paused if that was a timed
  // segment — nobody is in position the moment they come back.
  const startIdx = resume ? Math.min(Math.max(0, resume.idx), Math.max(0, segments.length - 1)) : 0;
  const startRemaining = resume?.remainingSec ?? segments[startIdx]?.seconds ?? 0;
  const [idx, setIdx] = useState(startIdx);
  const [remaining, setRemaining] = useState(startRemaining);
  const [paused, setPaused] = useState(!!resume && segments[startIdx]?.seconds != null);
  const [finished, setFinished] = useState(false);
  const [quitPrompt, setQuitPrompt] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [voiceOn, setVoiceOn] = useState(true);
  const [breathOn, setBreathOn] = useState(true); // yoga only: the in/out pacing line
  const [showPlan, setShowPlan] = useState(false);
  // Auto-log state: sessions log themselves on finish; undo removes it all.
  const [logState, setLogState] = useState<"logging" | "logged" | "failed" | "undone">("logging");
  const [sessionId, setSessionId] = useState<string | null>(null);
  // The logged Activity — the RPE / note on the finish screen PATCH it
  const [activityId, setActivityId] = useState<string | null>(null);
  const [rpe, setRpe] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [ratingState, setRatingState] = useState<"open" | "saving" | "saved" | "skipped">("open");
  const loggedRef = useRef(false);
  const logRef = useRef<WorkoutLog | null>(null);

  const endTimeRef = useRef<number>(0);
  const pausedRemainingRef = useRef<number>(0);
  const lastBeepSecRef = useRef<number>(-1);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const startedAtRef = useRef<number>(resume?.startedAtMs ?? Date.now());
  // Time spent in the player: what earlier visits clocked plus this one —
  // the minutes the workout sat in the background don't count.
  const elapsedBeforeRef = useRef<number>(resume?.elapsedMs ?? 0);
  const mountedAtRef = useRef<number>(Date.now());
  const elapsedMs = () => elapsedBeforeRef.current + (Date.now() - mountedAtRef.current);
  // Set once the workout is over (finished or quit): stop saving it for resume.
  const exitedRef = useRef(false);
  const soundOnRef = useRef(true);
  const voiceOnRef = useRef(true);
  soundOnRef.current = soundOn;
  voiceOnRef.current = voiceOn;

  const seg = segments[idx];
  const isTimed = seg?.seconds != null;
  const segLabel = seg?.label ?? "";
  // The exercise on screen: the one being done, or — during "Get ready" and
  // every rest — the one that comes NEXT. Rest is when there is time to look
  // at a picture; showing it only once the clock is running is what sent
  // people off to search for the exercise mid-workout.
  const upcoming = useMemo(() => {
    for (let j = idx + 1; j < segments.length; j++) if (segments[j].kind === "work") return segments[j];
    return null;
  }, [segments, idx]);
  // "Get ready" before a warm-up previews nothing: the next thing is the
  // warm-up, and an exercise picture there reads as "do this now".
  const previewing = !!seg && seg.kind !== "work" && !!upcoming && !(seg.kind === "prep" && segments[idx + 1]?.kind === "warmup");
  const shown = seg?.kind === "work" ? seg : previewing ? upcoming : null;
  const shownHasVisual = !!shown && hasExerciseVisual(shown.label, shown.art);
  // A bare interval timer ("Work") has neither picture nor how-to: nothing to preview.
  const shownIsExercise = !!shown && (shownHasVisual || !!guideFor(shown.label, shown.art, lang));
  // The how-to sheet (tap the picture). Opening it pauses the clock.
  const [howTo, setHowTo] = useState(false);
  const resumeAfterHowToRef = useRef(false);
  // Exercises whose cue has been spoken — once is coaching, every round is nagging.
  const cuedRef = useRef<Set<string>>(new Set());
  const reportedRef = useRef<Set<string>>(new Set());

  // Restore audio prefs
  useEffect(() => {
    setSoundOn(readPref(`${prefPrefix}_sound`));
    setVoiceOn(readPref(`${prefPrefix}_voice`));
    if (yoga) setBreathOn(readPref("brocco_yoga_breath"));
  }, [prefPrefix, yoga]);

  // --- Audio ---
  const audioCtx = useCallback((): AudioContext => {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }, []);

  const beep = useCallback((freq: number, durMs: number, volume = 0.4) => {
    if (!soundOnRef.current) return;
    try {
      const ctx = audioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = "sine";
      gain.gain.value = volume;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durMs / 1000);
      osc.stop(ctx.currentTime + durMs / 1000);
    } catch {
      /* audio unavailable */
    }
  }, [audioCtx]);

  // The flow's transition sound: two soft sine tones a fifth apart (C5, G5),
  // the second a beat behind, each fading over ~0.6 s at low volume. Marks
  // the change without the urgency of the gym beep.
  const chime = useCallback(() => {
    if (!soundOnRef.current) return;
    try {
      const ctx = audioCtx();
      const now = ctx.currentTime;
      for (const [freq, at] of [[523.25, 0], [783.99, 0.12]] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + at);
        gain.gain.linearRampToValueAtTime(0.12, now + at + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.6);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + at);
        osc.stop(now + at + 0.65);
      }
    } catch {
      /* audio unavailable */
    }
  }, [audioCtx]);

  const speak = useCallback((text: string) => {
    if (!voiceOnRef.current || typeof speechSynthesis === "undefined") return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = yoga ? 0.95 : 1.05;
      u.lang = localeFor(lang);
      speechSynthesis.speak(u);
    } catch {
      /* speech unavailable */
    }
  }, [lang, yoga]);

  const announceSegment = useCallback(
    (s: Segment, next?: Segment, prev?: Segment) => {
      if (yoga) {
        // The pose is named while you move into it; the hold then starts in
        // silence. (A pose with no change before it is named as it starts.)
        const pose = s.change ? next : s.kind === "work" && !prev?.change ? s : null;
        if (pose) speak(pose.note ? `${pose.label}. ${pose.note}` : pose.label);
        return;
      }
      if (s.change) {
        if (s.nextUp) speak(`${t("player.next")}: ${s.nextUp}`);
        return;
      }
      if (s.kind === "work") {
        const amount = s.reps != null ? `${s.label}, ${s.reps} ${t("common.reps")}` : `${s.label}, ${s.seconds}`;
        // First time an exercise comes up, say how to do it: the workout's
        // own note if it has one, otherwise the exercise's standing cue.
        const cue = cuedRef.current.has(s.label) ? "" : s.note || guideFor(s.label, s.art, lang)?.cue || "";
        cuedRef.current.add(s.label);
        speak(cue ? `${amount}. ${cue}` : amount);
      } else if (s.kind === "rest") {
        speak(s.nextUp ? `${t("player.rest")}. ${t("player.next")}: ${s.nextUp}` : t("player.rest"));
      } else if (s.kind === "warmup") {
        speak(t("workout.warmUp"));
      } else if (s.kind === "cooldown") {
        speak(t("workout.coolDown"));
      }
    },
    [speak, t, yoga, lang]
  );

  // An exercise we have no picture for is a gap in the library — tell the
  // server (once per exercise per session) so it shows up on the to-draw list.
  useEffect(() => {
    if (!seg || seg.kind !== "work" || hasExerciseVisual(seg.label, seg.art)) return;
    // Bare interval timers ("Work") aren't exercises.
    if (seg.label === t("workout.workLabel") || reportedRef.current.has(seg.label)) return;
    reportedRef.current.add(seg.label);
    fetch("/api/exercise-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "missing", name: seg.label, art: seg.art ?? null }),
    }).catch(() => {});
  }, [seg, t]);

  // --- Wake lock ---
  useEffect(() => {
    let released = false;
    async function acquire() {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } };
        if (nav.wakeLock && !released) {
          wakeLockRef.current = await nav.wakeLock.request("screen");
        }
      } catch {
        /* not supported / denied — non-fatal */
      }
    }
    acquire();
    const onVis = () => {
      if (document.visibilityState === "visible") acquire();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVis);
      wakeLockRef.current?.release().catch(() => {});
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  // Gyms are loud and phones are muted — a buzz survives both.
  const buzz = useCallback((pattern: number | number[]) => {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* unsupported */
    }
  }, []);

  // --- Segment transitions ---
  const goTo = useCallback(
    (newIdx: number, announce = true) => {
      if (newIdx >= segments.length) {
        exitedRef.current = true; // no resume snapshot for a finished workout
        setFinished(true);
        if (yoga) {
          chime();
          speak(t("player.flowComplete"));
        } else {
          beep(1320, 600);
          buzz([120, 60, 120]);
          speak(t("player.complete"));
        }
        return;
      }
      const s = segments[newIdx];
      setIdx(newIdx);
      lastBeepSecRef.current = -1;
      if (s.seconds != null) {
        endTimeRef.current = Date.now() + s.seconds * 1000;
        // Skipping while paused: play then starts this segment's full time.
        pausedRemainingRef.current = s.seconds * 1000;
        setRemaining(s.seconds);
      }
      if (announce) {
        const prev = segments[newIdx - 1];
        if (yoga) {
          // The chime ends a hold and starts the move; the hold itself opens with one quiet tone.
          if (s.kind === "work" && prev?.change) beep(660, 220, 0.14);
          else chime();
        } else {
          beep(1320, 250);
          buzz(60);
        }
        announceSegment(s, segments[newIdx + 1], prev);
      }
    },
    [segments, beep, chime, buzz, speak, announceSegment, t, yoga]
  );

  // Kick off the first segment's clock + announcement
  useEffect(() => {
    endTimeRef.current = Date.now() + startRemaining * 1000;
    pausedRemainingRef.current = startRemaining * 1000;
    if (!resume) speak(`${title}. ${t(yoga ? "player.settleIn" : "player.getReady")}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Keep the workout resumable ---
  // Saved on every segment change and pause, every few seconds, when the
  // app goes to the background, and when the player unmounts without the
  // workout ending — the back gesture or a link elsewhere.
  const idxRef = useRef(idx);
  const pausedRef = useRef(paused);
  idxRef.current = idx;
  pausedRef.current = paused;
  const persist = useCallback(() => {
    if (exitedRef.current) return;
    const i = idxRef.current;
    const s = segments[i];
    if (!s) return;
    const remainingSec =
      s.seconds == null
        ? null
        : Math.max(0, (pausedRef.current ? pausedRemainingRef.current : endTimeRef.current - Date.now()) / 1000);
    saveActiveWorkout({
      title,
      definition,
      workoutId,
      idx: i,
      remainingSec,
      workDone: segments.slice(0, i).filter((x) => x.kind === "work").length,
      workTotal: segments.filter((x) => x.kind === "work").length,
      startedAtMs: startedAtRef.current,
      elapsedMs: elapsedBeforeRef.current + (Date.now() - mountedAtRef.current),
    });
  }, [segments, title, definition, workoutId]);

  useEffect(() => {
    if (!finished) persist();
  }, [idx, paused, finished, persist]);

  useEffect(() => {
    const iv = setInterval(persist, 5000);
    const onHide = () => {
      if (document.visibilityState === "hidden") persist();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", persist);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", persist);
      persist();
    };
  }, [persist]);

  // The phone's back gesture asks before it ends anything: the player sits
  // on an extra history entry, and popping it brings up the quit prompt.
  const onBackRef = useRef<() => void>(() => {});
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const finishedRef = useRef(finished);
  finishedRef.current = finished;
  const leftRef = useRef(false);
  useEffect(() => {
    const push = () => enterFromSheet(HISTORY_MARK);
    if (!window.history.state?.[HISTORY_MARK]) push();
    const onPop = () => {
      if (leftRef.current) return; // our own history.back() from exitPlayer
      if (finishedRef.current) {
        // Back on the finish screen: the entry is already popped, just leave.
        leftRef.current = true;
        onExitRef.current();
        return;
      }
      push();
      onBackRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** Leave the player for good — the workout is done or quit. */
  function exitPlayer() {
    if (leftRef.current) return;
    leftRef.current = true;
    exitedRef.current = true;
    clearActiveWorkout();
    // Drop the extra history entry so the next back press isn't a dud.
    if (window.history.state?.[HISTORY_MARK]) window.history.back();
    onExit();
  }

  // --- Ticker (timed segments only) ---
  useEffect(() => {
    if (paused || finished || !isTimed) return;
    const t = setInterval(() => {
      const rem = (endTimeRef.current - Date.now()) / 1000;
      if (rem <= 0) {
        goTo(idx + 1);
        return;
      }
      setRemaining(rem);
      const whole = Math.ceil(rem);
      // No 3-2-1 in a flow — the chime at the change is the only sound.
      if (!yoga && whole <= 3 && whole >= 1 && lastBeepSecRef.current !== whole) {
        lastBeepSecRef.current = whole;
        beep(880, 120, 0.3);
      }
    }, 200);
    return () => clearInterval(t);
  }, [paused, finished, isTimed, idx, goTo, beep, yoga]);

  function togglePause() {
    if (finished) return;
    if (!paused) {
      pausedRemainingRef.current = endTimeRef.current - Date.now();
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
      setPaused(true);
    } else {
      endTimeRef.current = Date.now() + Math.max(pausedRemainingRef.current, 0);
      setPaused(false);
    }
  }

  function openHowTo() {
    if (!shown) return;
    resumeAfterHowToRef.current = !paused && isTimed;
    if (!paused && isTimed) togglePause();
    setHowTo(true);
  }

  function closeHowTo() {
    setHowTo(false);
    if (resumeAfterHowToRef.current && paused) togglePause();
    resumeAfterHowToRef.current = false;
  }

  // Stored on the phone first (lib/workout-log): a failure here is "later", never "lost".
  const sendLog = useCallback(() => {
    if (!logRef.current) return;
    setLogState("logging");
    logWorkout(logRef.current)
      .then((d) => {
        setSessionId(d.sessionId);
        setActivityId(d.activityId);
        setLogState("logged");
        emitDataChanged(["activities", "plan"]);
      })
      .catch(() => setLogState("failed"));
  }, []);

  // Auto-log the finished session (activity + history row). The philosophy
  // matches capture: it just happens, and Undo is right there.
  useEffect(() => {
    if (!finished || loggedRef.current) return;
    loggedRef.current = true;
    // Finished: nothing left to resume.
    exitedRef.current = true;
    clearActiveWorkout();
    logRef.current = {
      workoutId,
      title,
      kind: yoga ? "yoga" : "sc",
      durationMin: Math.max(1, Math.round(elapsedMs() / 60000)),
      completed: true,
      startedAtMs: startedAtRef.current,
      finishedAtMs: Date.now(),
    };
    sendLog();
  }, [finished, workoutId, title, yoga, sendLog]);

  // No signal in the gym: try again by itself the moment there is one.
  useEffect(() => {
    if (logState !== "failed") return;
    window.addEventListener("online", sendLog);
    return () => window.removeEventListener("online", sendLog);
  }, [logState, sendLog]);

  async function undoLog() {
    if (!sessionId) return;
    const res = await fetch(`/api/guided-workouts/sessions/${sessionId}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) {
      setLogState("undone");
      setActivityId(null);
      emitDataChanged(["activities", "plan"]);
    } else {
      emitToast({ text: t("player.undoFailed"), kind: "error" });
    }
  }

  // "How hard was that?" — writes RPE (and the optional note) onto the
  // activity the auto-log just created. Tapping a pill saves straight away;
  // the note goes with it, or on its own via the Save-note button.
  async function saveRating(next: { perceivedEffort?: number | null; notes?: string | null }) {
    if (!activityId) return;
    setRatingState("saving");
    const res = await fetch(`/api/activities/${activityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => null);
    if (res?.ok) {
      setRatingState("saved");
      emitDataChanged(["activities"]);
    } else {
      setRatingState("open");
      emitToast({ text: t("player.effortFailed"), kind: "error" });
    }
  }

  function pickRpe(n: number) {
    setRpe(n);
    void saveRating({ perceivedEffort: n, ...(note.trim() ? { notes: note.trim() } : {}) });
  }

  function saveNote() {
    void saveRating({ notes: note.trim() || null, ...(rpe != null ? { perceivedEffort: rpe } : {}) });
  }

  // Quitting mid-workout records the bail for history (no activity is
  // logged) — but only once something was actually done.
  function handleQuit() {
    const done = segments.slice(0, idx).filter((s) => s.kind === "work").length;
    if (done > 0 && !loggedRef.current) {
      loggedRef.current = true;
      logWorkout({
        workoutId,
        title,
        kind: yoga ? "yoga" : "sc",
        durationMin: Math.max(1, Math.round(elapsedMs() / 60000)),
        completed: false,
        bailedAtExercise: done,
        startedAtMs: startedAtRef.current,
        finishedAtMs: Date.now(),
      }).catch(() => {});
    }
    exitPlayer();
  }

  function askQuit() {
    setQuitPrompt(true);
    if (!paused) togglePause();
  }
  // Back closes an open sheet first; mid-workout it asks before quitting.
  // (On the finish screen the popstate handler leaves directly.)
  onBackRef.current = showPlan
      ? () => setShowPlan(false)
      : howTo
        ? closeHowTo
        : askQuit;

  // Overall progress by estimated time
  const elapsedEst = segments.slice(0, idx).reduce((s, sg) => s + segEstSec(sg), 0) + (isTimed && seg ? seg.seconds! - remaining : 0);
  const progressPct = Math.min(100, (elapsedEst / Math.max(totalEstSec, 1)) * 100);
  // Fill of the active exercise sticker (timed segments only)
  const segPct = isTimed && seg?.seconds ? Math.min(100, ((seg.seconds - remaining) / seg.seconds) * 100) : 0;
  const workSegs = segments.filter((s) => s.kind === "work").length;
  const workDone = segments.slice(0, idx).filter((s) => s.kind === "work").length;

  if (finished) {
    const totalMin = Math.max(1, Math.round(elapsedMs() / 60000));
    return (
      <div className="fixed inset-0 z-[90] bg-cream flex flex-col items-center justify-center px-6 text-center">
        <p className="text-6xl mb-4">{yoga ? "🧘" : "🥦"}</p>
        <h2 className="text-2xl font-extrabold text-ink mb-1">{t(yoga ? "player.flowComplete" : "player.complete")}</h2>
        <p className="text-sm text-moss font-semibold mb-6">
          {title} · {totalMin} {t("common.min")} · {workSegs} {t(yoga ? "workout.posesPlural" : "workout.exercisesPlural")}
        </p>
        <div className="mb-8 min-h-[1.5rem]">
          {logState === "logging" && <p className="text-xs text-sage font-bold">{t("player.logging")}</p>}
          {logState === "logged" && (
            <p className="text-xs font-bold">
              <span className="text-leaf">{t("player.logged")}</span>
              <button onClick={undoLog} className="text-sage underline ml-2">{t("common.undo")}</button>
            </p>
          )}
          {logState === "failed" && (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs text-clay font-bold max-w-xs">{t("player.logFailed")}</p>
              <button type="button" onClick={sendLog} className="btn-quiet px-4 py-2 text-sm">{t("common.retry")}</button>
            </div>
          )}
          {logState === "undone" && <p className="text-xs text-sage font-bold">{t("player.notLogged")}</p>}
        </div>

        {/* RPE + note, once the activity exists to hang them on */}
        {logState === "logged" && activityId && ratingState !== "skipped" && (
          <div className="w-full max-w-xs mb-6 text-left">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-extrabold text-ink">{t("player.howHard")}</p>
              <button
                type="button"
                onClick={() => setRatingState("skipped")}
                className="text-xs text-sage font-bold underline"
              >
                {t("player.skipRating")}
              </button>
            </div>
            <RpePills value={rpe} onChange={pickRpe} disabled={ratingState === "saving"} compact />
            <div className="flex gap-2 mt-3">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") saveNote(); }}
                maxLength={1000}
                placeholder={t("player.notePlaceholder")}
                aria-label={t("activity.notesLabel")}
                className="field text-xs"
              />
              <button
                type="button"
                onClick={saveNote}
                disabled={ratingState === "saving" || !note.trim()}
                className="btn-quiet px-3 text-xs flex-shrink-0 disabled:opacity-40"
                aria-label={t("player.saveNote")}
              >
                {t("common.save")}
              </button>
            </div>
            <p className="text-[11px] font-bold mt-2 min-h-[1rem]">
              {ratingState === "saving" && <span className="text-sage">{t("common.saving")}</span>}
              {ratingState === "saved" && <span className="text-leaf">{t("player.effortSaved")}</span>}
            </p>
          </div>
        )}

        <div className="w-full max-w-xs">
          <button onClick={exitPlayer} className="btn-brocco w-full py-3">
            {t("common.done")}
          </button>
        </div>
      </div>
    );
  }

  if (!seg) return null;

  return (
    <div className={`fixed inset-0 z-[90] ${KIND_BG[seg.kind]} flex flex-col transition-colors duration-500`} data-testid="workout-player">
      {/* Top bar: progress + exit */}
      <div className="safe-top px-4 pt-3">
        <div className="flex items-center gap-3">
          <div className="flex-1 h-2.5 bg-ghost border-2 border-ink rounded-full overflow-hidden">
            <div className="h-full bg-brocco rounded-full transition-all" style={{ width: `${progressPct}%` }} />
          </div>
          <button
            onClick={() => setShowPlan(true)}
            className="text-moss hover:text-ink text-lg leading-none px-1"
            aria-label={t("player.showPlan")}
          >
            &#9776;
          </button>
          <button
            onClick={askQuit}
            className="text-moss hover:text-ink text-2xl leading-none px-1"
            aria-label={t("player.exitWorkout")}
          >
            &times;
          </button>
        </div>
        <div className="flex items-center justify-between mt-1.5">
          <p className="text-[11px] text-sage font-bold truncate">{title}</p>
          <p className="text-[11px] text-sage font-bold flex-shrink-0 tabular-nums">
            {seg.kind === "work" ? `${t(yoga ? "player.poseOf" : "player.exerciseOf")} ${workDone + 1}/${workSegs}` : `${workDone}/${workSegs}`}
          </p>
        </div>
      </div>

      {/* Center: the big display — a progress ring for a flow, the exercise sticker with progress fill otherwise */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center min-h-0">
        {yoga ? (
          <FlowStage
            seg={seg}
            pct={segPct / 100}
            elapsedSec={seg.seconds != null ? seg.seconds - remaining : 0}
            showBreath={breathOn}
            shown={shown}
            onOpenGuide={openHowTo}
            t={t}
          />
        ) : (
        <div className="sticker-lg relative overflow-hidden w-full max-w-sm px-6 py-5">
          <div
            className={`absolute inset-y-0 left-0 ${KIND_FILL[seg.kind]} transition-all`}
            style={{ width: `${segPct}%` }}
          />
          <div className="relative flex flex-col items-center">
            {seg.context && <p className="label-xs mb-2">{seg.context}</p>}
            <h1 className="text-3xl md:text-4xl font-extrabold text-ink mb-1">
              {segLabel}
            </h1>
            {/* Only the exercise being done NOW is drawn in the card. What comes
                next is a small, dashed, static strip under it — different place,
                size and style, so a glance never mistakes a preview for an instruction. */}
            {seg.kind === "work" && shown && shownIsExercise && (
              <button
                type="button"
                onClick={openHowTo}
                className="mt-1 rounded-2xl focus-visible:outline-2 focus-visible:outline-ink"
                aria-label={`${t("guide.open")}: ${shown.label}`}
              >
                {shownHasVisual ? (
                  <ExerciseVisual
                    name={shown.label}
                    art={shown.art}
                    // Its own panel: the progress fill passes behind the card and would tint the picture.
                    className="w-60 h-52 md:w-72 md:h-60 rounded-2xl bg-card isolate"
                  />
                ) : (
                  <span className="btn-quiet inline-block px-4 py-2 text-xs">{t("guide.howTo")}</span>
                )}
              </button>
            )}
            {/* The workout's own note, else the exercise's standing cue — always one line of "how". */}
            {(() => {
              const line = seg.kind === "work" ? seg.note || guideFor(seg.label, seg.art, lang)?.cue : seg.note;
              return line ? <p className="text-sm text-moss font-semibold mb-2 max-w-xs">{line}</p> : null;
            })()}

            {isTimed ? (
              <>
                <p className="font-mono font-extrabold tabular-nums leading-none my-3 text-ink" style={{ fontSize: "clamp(3.25rem, 17vw, 6rem)" }}>
                  {fmt(remaining)}
                </p>
                {seg.kind === "rest" && !seg.change && (
                  <button
                    onClick={() => { endTimeRef.current += 15000; setRemaining((r) => r + 15); }}
                    className="btn-quiet px-4 py-1.5 text-xs mb-1"
                  >
                    {t("player.addRest")}
                  </button>
                )}
              </>
            ) : (
              <div className="my-3 flex flex-col items-center gap-4">
                <p className="font-extrabold leading-none text-ink" style={{ fontSize: "clamp(3.25rem, 16vw, 5.5rem)" }}>
                  {seg.reps} <span className="text-3xl text-moss">{t("common.reps")}</span>
                </p>
                <button
                  onClick={() => goTo(idx + 1)}
                  className="btn-brocco px-10 py-4 text-lg"
                >
                  {t("common.done")} ✓
                </button>
              </div>
            )}
          </div>
        </div>
        )}

        {seg.kind === "work" && seg.nextUp && seg.nextUp !== seg.label && (
          <p className="text-sm text-sage font-bold mt-4">
            {t("player.next")}: <span className="text-ink">{seg.nextUp}</span>
          </p>
        )}
        {!yoga && previewing && shown && shownIsExercise && (
          <button
            type="button"
            onClick={openHowTo}
            data-testid="up-next"
            className="mt-4 w-full max-w-sm flex items-center gap-3 rounded-2xl border-2 border-dashed border-moss bg-paper/70 px-3 py-2 text-left"
            aria-label={`${t("player.upNext")}: ${shown.label}. ${t("guide.open")}`}
          >
            {shownHasVisual && (
              <ExerciseVisual name={shown.label} art={shown.art} animate={false} className="w-16 h-16 flex-shrink-0 rounded-lg bg-card opacity-70" />
            )}
            <span className="min-w-0 flex-1">
              <span className="label-xs block">{t("player.upNext")}</span>
              <span className="block text-base font-extrabold text-ink leading-tight">{shown.label}</span>
              {(shown.note || guideFor(shown.label, shown.art, lang)?.cue) && (
                <span className="block text-xs text-moss font-semibold leading-snug truncate">{shown.note || guideFor(shown.label, shown.art, lang)?.cue}</span>
              )}
            </span>
          </button>
        )}
      </div>

      {/* Bottom controls */}
      <div className="safe-bottom px-6 pb-6">
        <div className="flex items-center justify-center gap-4">
          <button
            onClick={() => goTo(Math.max(0, idx - 1))}
            className="sticker-press w-12 h-12 flex items-center justify-center bg-card border-2 border-ink text-ink rounded-full shadow-[2px_2px_0_var(--color-shade)]"
            aria-label={t("player.previous")}
          >
            ⏮
          </button>
          {isTimed && (
            <button
              onClick={togglePause}
              className="sticker-press w-16 h-16 flex items-center justify-center bg-brocco border-2 border-ink text-ink text-2xl rounded-full shadow-[3px_3px_0_var(--color-shade)]"
              aria-label={paused ? t("player.resume") : t("player.pause")}
            >
              {paused ? "▶" : "⏸"}
            </button>
          )}
          <button
            onClick={() => goTo(idx + 1)}
            className="sticker-press w-12 h-12 flex items-center justify-center bg-card border-2 border-ink text-ink rounded-full shadow-[2px_2px_0_var(--color-shade)]"
            aria-label={t("player.skip")}
          >
            ⏭
          </button>
        </div>
        <div className="flex items-center justify-center gap-5 mt-4">
          <button
            onClick={() => { const v = !soundOn; setSoundOn(v); savePref(`${prefPrefix}_sound`, v); }}
            className={`text-xs font-bold ${soundOn ? "text-ink" : "text-ghost-ink line-through"}`}
          >
            {t(yoga ? "player.chime" : "player.beeps")}
          </button>
          <button
            onClick={() => { const v = !voiceOn; setVoiceOn(v); savePref(`${prefPrefix}_voice`, v); if (!v && typeof speechSynthesis !== "undefined") speechSynthesis.cancel(); }}
            className={`text-xs font-bold ${voiceOn ? "text-ink" : "text-ghost-ink line-through"}`}
          >
            {t("player.voice")}
          </button>
          {yoga && (
            <button
              onClick={() => { const v = !breathOn; setBreathOn(v); savePref("brocco_yoga_breath", v); }}
              className={`text-xs font-bold ${breathOn ? "text-ink" : "text-ghost-ink line-through"}`}
            >
              {t("player.breath")}
            </button>
          )}
        </div>
      </div>

      {/* Session plan drawer — what's done, what's live, what's coming */}
      {showPlan && (
        <div className="absolute inset-0 z-10 bg-ink/40" onClick={() => setShowPlan(false)}>
          <div
            className="absolute inset-x-0 bottom-0 max-h-[70vh] overflow-y-auto bg-paper border-t-2 border-ink rounded-t-2xl px-4 pt-4 pb-6 safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="max-w-2xl mx-auto">
              <div className="flex items-center justify-between mb-2">
                <p className="label-xs">{t("player.sessionPlan")}</p>
                <button onClick={() => setShowPlan(false)} className="text-moss hover:text-ink text-xl leading-none" aria-label={t("common.close")}>
                  &times;
                </button>
              </div>
              <div className="space-y-0.5">
                {segments.map((s, i) => {
                  if (s.kind === "prep" || s.kind === "rest") return null;
                  return (
                    <button
                      key={i}
                      onClick={() => { setShowPlan(false); goTo(i); }}
                      className={`w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg ${
                        i === idx ? "bg-sprout border-2 border-ink" : i < idx ? "opacity-40" : "hover:bg-ghost"
                      }`}
                    >
                      <span className="text-xs font-bold text-ink flex-1 min-w-0 truncate">
                        {i < idx ? "✓ " : ""}{s.label}
                        {s.context ? <span className="text-sage font-semibold"> · {s.context}</span> : null}
                      </span>
                      <span className="text-[10px] text-sage font-bold tabular-nums flex-shrink-0">
                        {s.seconds != null ? fmt(s.seconds) : `${s.reps} ${t("common.reps")}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {howTo && shown && (
        <HowToSheet name={shown.label} art={shown.art} note={shown.note} onClose={closeHowTo} ownHistory={false} />
      )}

      {/* Quit confirmation */}
      {quitPrompt && (
        <div className="absolute inset-0 z-10 bg-ink/40 flex items-center justify-center px-6">
          <div className="bg-paper border-2 border-ink rounded-2xl shadow-[4px_4px_0_var(--color-shade)] p-5 w-full max-w-xs text-center">
            <p className="text-ink font-bold mb-4">{t("player.quitTitle")}</p>
            <div className="space-y-2">
              <button
                onClick={() => { setQuitPrompt(false); if (paused) togglePause(); }}
                className="btn-brocco w-full py-2.5 text-sm"
              >
                {t("player.keepGoing")}
              </button>
              <button
                onClick={handleQuit}
                className="btn-quiet w-full py-2.5 text-sm"
              >
                {t("player.quit")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
