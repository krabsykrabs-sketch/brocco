"use client";

import { useState } from "react";
import { COMMON_EQUIPMENT, equipmentLabel } from "@/lib/equipment";
import { useT } from "@/app/features-provider";
import { apiErrorMessage, apiJson, jsonInit, useApi } from "@/lib/use-api";
import { LoadError, StaleStrip } from "@/app/components/load-state";

const EQUIPMENT_URL = "/api/profile/equipment";

/**
 * Kit the athlete owns, so Brocco prescribes around it.
 *
 * Deliberately the same shape as the kitchen's "always in stock" list — chips
 * you add and remove, free text rather than a fixed menu — because it is the
 * same problem: telling the coach what you have so it stops guessing. The
 * suggestions are a shortcut, not a whitelist.
 *
 * Every save REPLACES the stored list with what is on screen, so the list is
 * only editable once it has actually been loaded: a failed load is an error
 * with a retry, never an empty list (saving from that would wipe the real one).
 */
export function EquipmentSection() {
  const t = useT();
  const { data, error: loadError, fetchedAt, refresh, mutate } = useApi<{ equipment?: string[] }>(EQUIPMENT_URL);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loaded = data != null;
  const equipment = data?.equipment || [];

  async function save(next: string[]) {
    if (!loaded) return;
    const prev = mutate({ equipment: next }); // optimistic — the list is the control
    setError(null);
    try {
      const d = await apiJson<{ equipment?: string[] }>(EQUIPMENT_URL, jsonInit("PUT", { equipment: next }));
      mutate({ equipment: d.equipment || next });
      // Also cancels a GET that was in flight before the save — its (older)
      // answer must not land on top of the list we just stored.
      void refresh();
    } catch (e) {
      mutate(prev);
      setError(apiErrorMessage(e, t("equipment.saveFailed")));
    }
  }

  function addFromInput() {
    // Comma-separated entry: "bands, 16kg kettlebell, balance board"
    const items = input.split(",").map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) return;
    setInput("");
    save([...equipment, ...items]);
  }

  const has = (item: string) => equipment.some((e) => e.toLowerCase() === item.toLowerCase());
  const suggestions = COMMON_EQUIPMENT.filter((s) => !has(s));

  return (
    <section className="sticker px-4 py-3">
      <p className="text-sm font-bold text-ink">🏋️ {t("equipment.title")}</p>
      <p className="text-[11px] text-moss font-semibold mt-0.5 mb-2">
        {t("equipment.blurb")}
      </p>

      {!loaded && loadError && <LoadError error={loadError} onRetry={refresh} compact />}
      {loaded && <StaleStrip error={loadError} fetchedAt={fetchedAt} onRetry={refresh} className="mb-2" />}

      {loaded && equipment.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {equipment.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 bg-ghost border-2 border-ink rounded-full pl-2.5 pr-1 py-0.5 text-xs text-ink font-bold"
            >
              {equipmentLabel(item, t)}
              <button
                onClick={() => save(equipment.filter((x) => x !== item))}
                aria-label={t("equipment.remove").replace("{item}", item)}
                className="tap-target w-4 h-4 flex items-center justify-center rounded-full text-moss hover:text-clay"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {loaded && (
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") addFromInput(); }}
          placeholder={t("equipment.placeholder")}
          className="field flex-1"
          aria-label={t("equipment.addAria")}
        />
        <button
          onClick={addFromInput}
          disabled={!input.trim()}
          className="btn-quiet px-3 text-xs disabled:opacity-40"
        >
          {t("equipment.add")}
        </button>
      </div>
      )}

      {error && <p role="alert" className="text-[11px] text-clay font-bold mt-1.5">{error}</p>}

      {loaded && suggestions.length > 0 && (
        <div className="mt-2.5">
          <p className="label-xs mb-1.5">{t("equipment.commonKit")}</p>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.slice(0, 8).map((s) => (
              <button
                key={s}
                onClick={() => save([...equipment, s])}
                className="bg-card border-2 border-shade rounded-full px-2.5 py-0.5 text-xs text-moss font-bold hover:border-ink hover:text-ink"
              >
                + {equipmentLabel(s, t)}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
