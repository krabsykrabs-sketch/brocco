"use client";

import { useMemo, useState } from "react";
import { FEATURES_CHANGED_EVENT, useT, useLang } from "@/app/features-provider";
import { LANGUAGES, LANGUAGE_NAMES, detectLang, type Lang } from "@/lib/i18n";
import { ApiError, apiErrorMessage } from "@/lib/use-api";
import { emitToast } from "@/lib/toast";
import TimezonePicker from "@/app/timezone-picker";
import { EmailField } from "./email-field";
import { patchProfile, putProfile, resyncProfile, type ProfileData } from "./shared";

/** "" is the running default (stored as null). Anything else Brocco saved from chat shows as its own option. */
const PRIMARY_SPORTS = ["", "climbing", "cycling", "swimming", "triathlon", "hyrox"];

/** The fields behind the Save button, as the strings the inputs hold. */
interface FormValues {
  name: string;
  timezone: string;
  goalRace: string;
  goalTime: string;
  goalDate: string;
  hrMax: string;
}
type Field = keyof FormValues;
const FIELDS: Field[] = ["name", "timezone", "goalRace", "goalTime", "goalDate", "hrMax"];

function toForm(p: ProfileData): FormValues {
  return {
    name: p.name || "",
    timezone: p.timezone || "",
    goalRace: p.goalRace || "",
    goalTime: p.goalTime || "",
    goalDate: p.goalRaceDate ? p.goalRaceDate.split("T")[0] : "",
    hrMax: p.hrMaxBpm ? String(p.hrMaxBpm) : "",
  };
}

function sameForm(a: FormValues, b: FormValues): boolean {
  return FIELDS.every((f) => a[f] === b[f]);
}

/** Names PUT /api/profile uses for our fields, for a `field` hint in a 400 body. */
const SERVER_FIELD: Record<string, Field> = {
  name: "name",
  timezone: "timezone",
  goalRace: "goalRace",
  goalTime: "goalTime",
  goalRaceDate: "goalDate",
  hrMaxBpm: "hrMax",
};

/**
 * Which input a rejected save is about: the server's `field` hint if it sent
 * one, else what its message names, else the only field we sent.
 */
function fieldOfError(e: unknown, sent: Field[]): Field | null {
  if (!(e instanceof ApiError) || e.status !== 400) return null;
  const body = e.body as { field?: unknown } | null;
  const hinted = typeof body?.field === "string" ? SERVER_FIELD[body.field] : undefined;
  if (hinted) return hinted;
  const msg = e.message.toLowerCase();
  if (/time ?zone|zeitzone|zona horaria/.test(msg)) return "timezone";
  if (/heart|herzfrequenz|puls|frecuencia|bpm/.test(msg)) return "hrMax";
  if (/\bdate\b|datum|fecha/.test(msg)) return "goalDate";
  if (/\bname\b|nombre/.test(msg)) return "name";
  return sent.length === 1 ? sent[0] : null;
}

function FieldError({ text }: { text?: string }) {
  if (!text) return null;
  return <p role="alert" className="text-xs text-clay font-bold mt-1">{text}</p>;
}

/**
 * Profile card. Only rendered with a LOADED profile (page.tsx shows the error
 * state otherwise) — an editable blank form here would save blanks over the
 * real values.
 *
 * Invariants:
 *  - `base` is the loaded profile the form was seeded from; Save sends only
 *    the fields that differ from it, and nothing at all when none do.
 *  - A background revalidation re-seeds the form only while the user has no
 *    unsaved edits — it never resets a field under their fingers.
 *  - Language and primary sport are saved on change, not by the Save button.
 */
export function ProfileSection({ profile }: { profile: ProfileData }) {
  const t = useT();
  const lang = useLang();

  const loaded = useMemo(() => toForm(profile), [profile]);
  const [base, setBase] = useState(loaded);
  const [form, setForm] = useState(loaded);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field | "form", string>>>({});
  const [savingLang, setSavingLang] = useState(false);

  const dirty = !sameForm(form, base);
  // The server's copy moved on (another device, Brocco in chat, our own save
  // coming back normalised) and nothing here is unsaved → follow it.
  if (!dirty && !profileSaving && !sameForm(loaded, base)) {
    setBase(loaded);
    setForm(loaded);
  }

  function setField(field: Field, value: string) {
    setForm((f) => ({ ...f, [field]: value }));
    setProfileSaved(false);
    if (errors[field] || errors.form) setErrors((e) => ({ ...e, [field]: undefined, form: undefined }));
  }

  async function handleProfileSave() {
    const changed = FIELDS.filter((f) => form[f] !== base[f]);
    if (changed.length === 0) return;

    const problems: Partial<Record<Field, string>> = {};
    if (changed.includes("name") && !form.name.trim()) problems.name = t("settings.nameRequired");
    if (changed.includes("timezone") && !form.timezone.trim()) problems.timezone = t("settings.timezoneRequired");
    if (changed.includes("hrMax") && form.hrMax.trim()) {
      const n = Number(form.hrMax);
      if (!Number.isFinite(n) || n < 100 || n > 230) problems.hrMax = t("settings.maxHrInvalid");
    }
    if (Object.keys(problems).length > 0) {
      setErrors(problems);
      return;
    }

    // What goes to the server, what the cache should then hold, and what the
    // inputs should show once it is saved (trimmed / rounded like the server does).
    const submitted = form;
    const saved: FormValues = { ...submitted };
    const body: Record<string, unknown> = {};
    const cachePatch: Partial<ProfileData> = {};
    for (const f of changed) {
      const v = submitted[f].trim();
      if (f === "name") {
        body.name = v;
        cachePatch.name = v;
        saved.name = v;
      } else if (f === "timezone") {
        body.timezone = v;
        cachePatch.timezone = v;
        saved.timezone = v;
      } else if (f === "goalRace") {
        body.goalRace = v;
        cachePatch.goalRace = v || null;
        saved.goalRace = v;
      } else if (f === "goalTime") {
        body.goalTime = v;
        cachePatch.goalTime = v || null;
        saved.goalTime = v;
      } else if (f === "goalDate") {
        body.goalRaceDate = v || null;
        cachePatch.goalRaceDate = v ? `${v}T00:00:00.000Z` : null;
        saved.goalDate = v;
      } else {
        const n = v ? Math.round(Number(v)) : null;
        body.hrMaxBpm = n;
        cachePatch.hrMaxBpm = n;
        saved.hrMax = n ? String(n) : "";
      }
    }

    setProfileSaving(true);
    setProfileSaved(false);
    setErrors({});
    try {
      await putProfile(body);
      patchProfile(cachePatch);
      setBase(saved);
      // Keep anything typed while the request was out.
      setForm((cur) => {
        const next = { ...cur };
        for (const f of FIELDS) if (cur[f] === submitted[f]) next[f] = saved[f];
        return next;
      });
      resyncProfile();
      setProfileSaved(true);
      setTimeout(() => setProfileSaved(false), 3000);
    } catch (e) {
      const msg = apiErrorMessage(e, t("common.couldntSave"));
      const field = fieldOfError(e, changed);
      setErrors(field ? { [field]: msg } : { form: msg });
    } finally {
      setProfileSaving(false);
    }
  }

  // Same save-on-change treatment as language: it changes how Brocco talks
  // from the next message, and there is nothing else on the form it belongs to.
  async function handlePrimarySportChange(next: string) {
    const value = next || null;
    const before = patchProfile({ primarySport: value }); // optimistic
    try {
      await putProfile({ primarySport: next });
      patchProfile({ primarySport: value });
      resyncProfile();
    } catch (e) {
      patchProfile(before); // roll back
      emitToast({ text: apiErrorMessage(e, t("common.couldntSave")), kind: "error" });
    }
  }

  /**
   * Saved on change rather than behind the profile Save button: the whole UI
   * re-renders in the new language immediately, so a "did that apply?" moment
   * would be strange. The provider re-reads via FEATURES_CHANGED_EVENT.
   */
  async function handleLanguageChange(next: Lang) {
    setSavingLang(true);
    const before = patchProfile({ language: next }); // optimistic
    try {
      await putProfile({ language: next });
      patchProfile({ language: next });
      try { localStorage.setItem("brocco_lang", next); } catch { /* full/blocked */ }
      window.dispatchEvent(new Event(FEATURES_CHANGED_EVENT));
      resyncProfile();
    } catch (e) {
      patchProfile(before); // roll back
      emitToast({ text: apiErrorMessage(e, t("common.couldntSave")), kind: "error" });
    } finally {
      setSavingLang(false);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-3">{t("settings.profile")}</h2>
      <div className="sticker p-4 space-y-4">
        <div>
          <label className="label-xs block mb-1" htmlFor="profile-name">{t("settings.name")}</label>
          <input
            id="profile-name"
            value={form.name}
            onChange={(e) => setField("name", e.target.value)}
            autoComplete="name"
            aria-invalid={errors.name ? true : undefined}
            className="field"
          />
          <FieldError text={errors.name} />
        </div>
        <EmailField email={profile.email} />
        <div>
          <label className="label-xs block mb-1">{t("settings.timezone")}</label>
          <TimezonePicker label={t("settings.timezone")} value={form.timezone} onChange={(tz) => setField("timezone", tz)} invalid={!!errors.timezone} />
          <FieldError text={errors.timezone} />
        </div>
        <div>
          <label className="label-xs block mb-1" htmlFor="profile-language">{t("settings.language")}</label>
          <select
            id="profile-language"
            value={profile.language || lang}
            onChange={(e) => handleLanguageChange(e.target.value as Lang)}
            disabled={savingLang}
            className="field"
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {LANGUAGE_NAMES[l]}
                {!profile.language && l === detectLang() ? " ·" : ""}
              </option>
            ))}
          </select>
          <p className="text-xs text-moss font-semibold mt-1">{t("settings.languageHint")}</p>
        </div>
        <div>
          <label className="label-xs block mb-1" htmlFor="profile-primary-sport">{t("settings.primarySport")}</label>
          <select
            id="profile-primary-sport"
            value={PRIMARY_SPORTS.includes(profile.primarySport || "") ? profile.primarySport || "" : profile.primarySport ? "__custom" : ""}
            onChange={(e) => { if (e.target.value !== "__custom") handlePrimarySportChange(e.target.value); }}
            className="field"
          >
            {PRIMARY_SPORTS.map((sp) => (
              <option key={sp} value={sp}>{t(`sport.${sp || "running"}` as Parameters<typeof t>[0])}</option>
            ))}
            {profile.primarySport && !PRIMARY_SPORTS.includes(profile.primarySport) && (
              <option value="__custom">{profile.primarySport}</option>
            )}
          </select>
          <p className="text-xs text-moss font-semibold mt-1">{t("settings.primarySportHint")}</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label-xs block mb-1" htmlFor="profile-goal-race">{t("settings.goalRace")}</label>
            <input
              id="profile-goal-race"
              value={form.goalRace}
              onChange={(e) => setField("goalRace", e.target.value)}
              placeholder={t("settings.goalRacePlaceholder")}
              aria-invalid={errors.goalRace ? true : undefined}
              className="field"
            />
            <FieldError text={errors.goalRace} />
          </div>
          <div>
            <label className="label-xs block mb-1" htmlFor="profile-goal-time">{t("settings.goalTime")}</label>
            <input
              id="profile-goal-time"
              value={form.goalTime}
              onChange={(e) => setField("goalTime", e.target.value)}
              placeholder={t("settings.goalTimePlaceholder")}
              aria-invalid={errors.goalTime ? true : undefined}
              className="field"
            />
            <FieldError text={errors.goalTime} />
          </div>
        </div>
        <div>
          <label className="label-xs block mb-1" htmlFor="profile-race-date">{t("settings.raceDate")}</label>
          <input
            id="profile-race-date"
            type="date"
            value={form.goalDate}
            onChange={(e) => setField("goalDate", e.target.value)}
            aria-invalid={errors.goalDate ? true : undefined}
            className="field"
          />
          <FieldError text={errors.goalDate} />
        </div>
        <div>
          <label className="label-xs block mb-1" htmlFor="profile-max-hr">{t("settings.maxHr")} {t("settings.maxHrUnit")}</label>
          <input
            id="profile-max-hr"
            type="number"
            inputMode="numeric"
            min={100}
            max={230}
            value={form.hrMax}
            onChange={(e) => setField("hrMax", e.target.value)}
            placeholder={t("settings.maxHrPlaceholder")}
            aria-invalid={errors.hrMax ? true : undefined}
            className="field"
          />
          <FieldError text={errors.hrMax} />
          <p className="text-[11px] text-sage mt-1">
            {t("settings.maxHrHint")}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleProfileSave}
            disabled={profileSaving || !dirty}
            className="btn-brocco px-4 py-2 text-sm"
          >
            {profileSaving ? t("common.saving") : t("settings.saveChanges")}
          </button>
          {profileSaved && (
            <span role="status" className="text-sm text-leaf font-bold">{t("common.saved")}</span>
          )}
          {errors.form && (
            <span role="alert" className="text-sm text-clay font-bold">{errors.form}</span>
          )}
        </div>
      </div>
    </section>
  );
}
