"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ALL_FEATURES, resolveFeatures, type Features } from "@/lib/features";
import {
  DEFAULT_LANG, detectLang, resolveLang, isLang, fmtDate, fmtTime, fmtWallDate, fmtWallTime, fmtNumber, plural,
  type Lang, type DateInput,
} from "@/lib/i18n";
import { translator, type DictKey } from "@/lib/dict";
import { apiFetch } from "@/lib/use-api";

/**
 * Client-side source of truth for the feature toggles. Cached in
 * localStorage so navigation doesn't flicker between the default and the
 * user's actual configuration on each load; refreshed from the server on
 * mount and whenever Settings saves a change (FEATURES_CHANGED_EVENT).
 */

const STORAGE_KEY = "brocco_features";
export const FEATURES_CHANGED_EVENT = "brocco:features-changed";

const FeaturesContext = createContext<Features>(ALL_FEATURES);
const LangContext = createContext<Lang>(DEFAULT_LANG);

const LANG_KEY = "brocco_lang";
let persistedDetected = false;

function loadCachedLang(): Lang {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    // No stored choice yet: guess from the browser, which is what a German
    // speaker expects on first open. The server value overrides on arrival.
    return raw ? resolveLang(raw) : detectLang();
  } catch {
    return DEFAULT_LANG;
  }
}

function loadCached(): Features {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? resolveFeatures(JSON.parse(raw)) : { ...ALL_FEATURES };
  } catch {
    return { ...ALL_FEATURES };
  }
}

// The cached values, read once per page load. useSyncExternalStore needs the
// same object back on every call, hence the module-level memo.
let cachedFeatures: Features | null = null;
const getCachedFeatures = () => (cachedFeatures ??= loadCached());
let cachedLang: Lang | null = null;
const getCachedLang = () => (cachedLang ??= loadCachedLang());
const subscribeNever = () => () => {};

export function FeaturesProvider({ children }: { children: React.ReactNode }) {
  // Server render (and hydration) use the defaults, which keeps the markup
  // deterministic; the cached values apply right after hydration, and the
  // server's answer replaces them when it arrives.
  const cachedF = useSyncExternalStore(subscribeNever, getCachedFeatures, () => ALL_FEATURES);
  const cachedL = useSyncExternalStore<Lang>(subscribeNever, getCachedLang, () => DEFAULT_LANG);
  const [fresh, setFresh] = useState<{ features?: Features; lang?: Lang }>({});
  const features = fresh.features ?? cachedF;
  const lang = fresh.lang ?? cachedL;

  useEffect(() => {
    const setFeatures = (f: Features) => setFresh((s) => ({ ...s, features: f }));
    const setLang = (l: Lang) => setFresh((s) => ({ ...s, lang: l }));

    let cancelled = false;
    function refresh() {
      apiFetch("/api/features")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d?.features) return;
          const resolved = resolveFeatures(d.features);
          setFeatures(resolved);
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(resolved)); } catch { /* full/blocked */ }
          // A stored choice wins; null means the user never picked one, so the
          // browser guess stands and nothing is cached over it.
          if (isLang(d.language)) {
            setLang(d.language);
            try { localStorage.setItem(LANG_KEY, d.language); } catch { /* full/blocked */ }
          } else if (d.language === null && !persistedDetected) {
            // Nobody picked a language yet: the UI is following the browser
            // guess, but the SERVER (prompts, briefings, push texts) only
            // knows profile.language — write the guess there once so Brocco
            // speaks the same language as the buttons. Settings still wins.
            persistedDetected = true;
            const guess = loadCachedLang();
            if (guess !== "en") {
              apiFetch("/api/profile", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ language: guess }),
              }).catch(() => {});
            }
          }
        })
        .catch(() => {});
    }

    refresh();
    window.addEventListener(FEATURES_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener(FEATURES_CHANGED_EVENT, refresh);
    };
  }, []);

  return (
    <FeaturesContext.Provider value={features}>
      <LangContext.Provider value={lang}>{children}</LangContext.Provider>
    </FeaturesContext.Provider>
  );
}

export function useFeatures(): Features {
  return useContext(FeaturesContext);
}

export function useLang(): Lang {
  return useContext(LangContext);
}

/** UI string lookup in the active language. `const t = useT()` then `t("nav.today")`. */
export function useT(): (key: DictKey) => string {
  const lang = useContext(LangContext);
  return translator(lang);
}

export interface Fmt {
  /** Defaults to "2 Sep" style; pass Intl options for anything else. */
  date: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  time: (d: DateInput) => string;
  /**
   * For wall-clock-in-UTC fields (an activity's `startDateLocal`): shows the
   * time on the athlete's watch, not that instant in the device timezone.
   */
  wallDate: (d: DateInput, opts?: Intl.DateTimeFormatOptions) => string;
  wallTime: (d: DateInput) => string;
  /** `digits` decimals like toFixed; a smaller `minDigits` drops trailing zeros. */
  number: (n: number, digits?: number, minDigits?: number) => string;
  plural: (n: number, one: string, many: string) => string;
}

/**
 * Locale-aware formatting bound to the active language, so dates get the
 * German/Spanish month names and numbers the decimal comma alongside the
 * translated strings. `const fmt = useFmt()` then `fmt.number(km, 1)`.
 */
export function useFmt(): Fmt {
  const lang = useContext(LangContext);
  return useMemo(
    () => ({
      date: (d, opts) => fmtDate(d, lang, opts),
      time: (d) => fmtTime(d, lang),
      wallDate: (d, opts) => fmtWallDate(d, lang, opts),
      wallTime: (d) => fmtWallTime(d, lang),
      number: (n, digits, minDigits) => fmtNumber(n, lang, digits, minDigits),
      plural: (n, one, many) => plural(lang, n, one, many),
    }),
    [lang],
  );
}
