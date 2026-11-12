"use client";

import { useState } from "react";
import { FEATURES_CHANGED_EVENT, useT } from "@/app/features-provider";
import type { Features } from "@/lib/features";
import { apiErrorMessage, apiFetch } from "@/lib/use-api";
import { emitToast } from "@/lib/toast";
import { patchProfile, putProfile, resyncProfile } from "./shared";

/** Feature switches. The flags live in the cached profile; a flip is optimistic and rolls back if the save fails. */
export function FeaturesSection({ features }: { features: Features }) {
  const t = useT();
  // One save at a time: the request carries the whole flag set, so two
  // overlapping flips could each undo the other on the server.
  const [saving, setSaving] = useState(false);

  async function handleToggleFeature(key: keyof Features) {
    if (saving) return;
    const next = { ...features, [key]: !features[key] };
    setSaving(true);
    const before = patchProfile({ features: next }); // optimistic — the switch flips immediately
    try {
      await putProfile({ features: next });
      patchProfile({ features: next });
      // Navigation & global components re-read the flags; the cached
      // briefing predates the toggle, so force a regeneration in background
      window.dispatchEvent(new Event(FEATURES_CHANGED_EVENT));
      apiFetch("/api/briefing?refresh=1").catch(() => {});
      resyncProfile();
    } catch (e) {
      patchProfile(before); // roll back
      emitToast({ text: apiErrorMessage(e, t("common.couldntSave")), kind: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-1">{t("settings.features")}</h2>
      <p className="text-xs text-moss mb-3">
        {t("settings.featuresBlurb")}
      </p>
      <div className="sticker divide-y-2 divide-shade/40">
        {([
          ["calendar", t("nav.calendar"), t("settings.calendarFeatureDesc")],
          ["kitchen", t("nav.kitchen"), t("more.kitchenDesc")],
        ] as Array<[keyof Features, string, string]>).map(([key, label, desc]) => (
          <div key={key} className="flex items-center gap-3 px-4 py-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-ink">{label}</p>
              <p className="text-xs text-moss">{desc}</p>
            </div>
            <button
              role="switch"
              aria-checked={features[key]}
              aria-label={`${label} ${features[key] ? t("settings.enabled") : t("settings.disabled")}`}
              aria-busy={saving || undefined}
              onClick={() => handleToggleFeature(key)}
              className={`tap-target relative w-11 h-6 rounded-full border-2 border-ink transition-colors flex-shrink-0 ${
                features[key] ? "bg-brocco" : "bg-ghost"
              }`}
            >
              <span
                className={`absolute left-0 top-0 w-5 h-5 bg-card border-2 border-ink rounded-full transition-transform ${
                  features[key] ? "translate-x-[20px]" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
