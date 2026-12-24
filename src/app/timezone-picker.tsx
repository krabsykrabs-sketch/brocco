"use client";

import { useSyncExternalStore } from "react";
import { useT } from "@/app/features-provider";

/*
 * Both lists come from the browser's Intl, which the server render doesn't
 * share — read through useSyncExternalStore so the server (and hydration)
 * see "unknown" and the client switches to the real values right after.
 * The zone list is cached: getSnapshot must hand back the same array.
 */
const subscribeNever = () => () => {};
const serverNull = () => null;

let zonesCache: string[] | null | undefined;
function getZones(): string[] | null {
  if (zonesCache === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const supported = (Intl as any).supportedValuesOf?.("timeZone") as string[] | undefined;
      zonesCache = supported && supported.length > 0 ? supported : null;
    } catch {
      zonesCache = null;
    }
  }
  return zonesCache;
}

function getDeviceTz(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/**
 * IANA timezone picker — a select instead of a free-text input, because one
 * typo ("Europe/berlin") silently breaks every "today" computation for the
 * user. Falls back to a text input on browsers without supportedValuesOf.
 */
export default function TimezonePicker({
  value,
  onChange,
  invalid = false,
  label,
}: {
  value: string;
  onChange: (tz: string) => void;
  /** Marks the control for assistive tech; the caller draws the message. */
  invalid?: boolean;
  label?: string;
}) {
  const t = useT();
  const zones = useSyncExternalStore(subscribeNever, getZones, serverNull);
  const deviceTz = useSyncExternalStore(subscribeNever, getDeviceTz, serverNull);

  const inputCls = "field";

  return (
    <div className="space-y-1">
      {zones ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} aria-invalid={invalid || undefined} className={inputCls}>
          {/* Keep a stored-but-unknown value selectable rather than silently jumping */}
          {value && !zones.includes(value) && <option value={value}>{value}</option>}
          {zones.map((z) => (
            <option key={z} value={z}>{z.replace(/_/g, " ")}</option>
          ))}
        </select>
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("settings.timezonePlaceholder")}
          aria-label={label} aria-invalid={invalid || undefined}
          className={inputCls}
        />
      )}
      {deviceTz && deviceTz !== value && (
        <button
          type="button"
          onClick={() => onChange(deviceTz)}
          className="tap-target text-xs text-leaf font-bold underline underline-offset-2 hover:opacity-70"
        >
          {t("settings.useDeviceTimezone").replace("{tz}", deviceTz)}
        </button>
      )}
    </div>
  );
}
