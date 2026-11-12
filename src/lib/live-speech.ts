"use client";

import { useRef, useCallback, useEffect, useSyncExternalStore } from "react";

/**
 * Live speech feedback for dictation, Claude-app style: while the mic
 * records, the Web Speech API streams interim words so the user sees
 * text appear as they talk. It is display-only feedback — Whisper still
 * transcribes the recorded audio as the source of truth on stop — but
 * doubles as a fallback transcript when Whisper returns nothing.
 *
 * Chrome + Safari (incl. iOS) expose webkitSpeechRecognition; Firefox
 * has nothing, in which case `supported` is false and callers show a
 * "Listening…" hint instead.
 */

// Minimal typings — lib.dom has no SpeechRecognition yet.
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort?(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface SpeechRecognitionErrorEventLike {
  /** "no-speech" | "aborted" | "network" | "not-allowed" | "audio-capture" | … */
  error: string;
}

function getRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition) as (new () => SpeechRecognitionLike) | null;
}

/**
 * Errors after which restarting can only fail again — and, for the
 * permission ones, re-prompt or flash the mic indicator in a loop.
 */
const FATAL_ERRORS = new Set(["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported"]);

/** Restarts in a row that produced no words before live feedback gives up. */
const MAX_RESTARTS = 8;
const RESTART_BASE_MS = 250;
const RESTART_MAX_MS = 4000;

const noopSubscribe = () => () => {};

export interface LiveSpeechOptions {
  /** BCP-47 tag to recognise in (the app language); falls back to the browser's. */
  locale?: string;
}

export function useLiveSpeech(onText: (text: string) => void, options: LiveSpeechOptions = {}) {
  const { locale } = options;
  // Feature detection without an effect: false on the server and during
  // hydration, the real answer right after.
  const supported = useSyncExternalStore(noopSubscribe, () => !!getRecognitionCtor(), () => false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeRef = useRef(false);
  const finalRef = useRef("");
  const restartsRef = useRef(0);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onTextRef = useRef(onText);
  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  /** Tear everything down: no restart can fire after this. */
  const halt = useCallback(() => {
    activeRef.current = false;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onend = null;
      rec.onerror = null;
      try { rec.stop(); } catch { /* not started */ }
    }
  }, []);

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor || activeRef.current) return;
    activeRef.current = true;
    finalRef.current = "";
    restartsRef.current = 0;

    const rec = new Ctor();
    recognitionRef.current = rec;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = locale || navigator.language || "en-US";

    // Each recognition run reports its results from index 0 again, so what
    // earlier runs finalised is kept apart from the current run's finals.
    let committed = "";
    let runFinal = "";
    let fatal = false;

    rec.onresult = (event) => {
      restartsRef.current = 0; // words are arriving — the service is healthy
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) runFinal += r[0].transcript;
        else interim += r[0].transcript;
      }
      finalRef.current = `${committed} ${runFinal}`.trim();
      onTextRef.current(`${finalRef.current} ${interim}`.trim());
    };

    rec.onerror = (event) => {
      // Permission refused, no microphone, unsupported language: trying
      // again cannot help. The benign ones (no-speech, aborted, network)
      // fall through to onend, which retries with a growing delay.
      if (FATAL_ERRORS.has(event.error)) fatal = true;
    };

    // Recognition self-terminates on pauses — restart while still active,
    // but never after a fatal error and never in a tight loop.
    rec.onend = () => {
      if (!activeRef.current || recognitionRef.current !== rec) return;
      if (fatal || restartsRef.current >= MAX_RESTARTS) {
        halt();
        return;
      }
      committed = `${committed} ${runFinal}`.trim();
      runFinal = "";
      const delay = Math.min(RESTART_BASE_MS * 2 ** restartsRef.current, RESTART_MAX_MS);
      restartsRef.current += 1;
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;
        if (!activeRef.current || recognitionRef.current !== rec) return;
        try { rec.start(); } catch { halt(); }
      }, delay);
    };

    try { rec.start(); } catch { halt(); }
  }, [locale, halt]);

  /** Stops listening and returns the accumulated live transcript. */
  const stop = useCallback((): string => {
    halt();
    return finalRef.current.trim();
  }, [halt]);

  useEffect(() => halt, [halt]);

  return { supported, start, stop };
}
