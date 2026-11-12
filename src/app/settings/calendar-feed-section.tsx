"use client";

import { useState } from "react";
import { useT } from "@/app/features-provider";
import { apiErrorMessage, apiJson, jsonInit } from "@/lib/use-api";
import { emitToast } from "@/lib/toast";
import { patchProfile } from "./shared";

/** ICS subscribe link for Google / Apple Calendar. The link itself is part of the cached profile. */
export function CalendarFeedSection({ icsUrl }: { icsUrl: string | null }) {
  const t = useT();
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsCopied, setIcsCopied] = useState(false);

  async function handleIcsToken(rotate: boolean) {
    setIcsBusy(true);
    try {
      const data = await apiJson<{ url: string }>("/api/calendar/token", jsonInit("POST", { rotate }));
      patchProfile({ icsFeedUrl: data.url });
    } catch (e) {
      emitToast({ text: apiErrorMessage(e, t("settings.feedLinkFailed")), kind: "error" });
    } finally {
      setIcsBusy(false);
    }
  }

  async function handleIcsCopy() {
    if (!icsUrl) return;
    try {
      await navigator.clipboard.writeText(icsUrl);
      setIcsCopied(true);
      setTimeout(() => setIcsCopied(false), 2000);
    } catch {
      // clipboard unavailable — the URL is selectable in the input
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-1">{t("settings.calendarFeed")}</h2>
      <p className="text-xs text-moss mb-3">
        {t("settings.calendarFeedBlurb")}
      </p>
      <div className="sticker p-4 space-y-3">
        {icsUrl ? (
          <>
            <div className="flex gap-2">
              <input
                readOnly
                value={icsUrl}
                onFocus={(e) => e.target.select()}
                className="field flex-1 text-xs!"
              />
              <button
                onClick={handleIcsCopy}
                className="tap-target btn-quiet px-3 py-2 text-xs flex-shrink-0"
              >
                {icsCopied ? t("settings.copied") : t("settings.copy")}
              </button>
            </div>
            <p className="text-[11px] text-sage">
              {t("settings.calendarFeedHowTo")}{" "}
              {t("settings.feedLeakBefore")}{" "}
              <button
                onClick={() => handleIcsToken(true)}
                disabled={icsBusy}
                className="text-moss hover:text-ink underline underline-offset-2 disabled:opacity-50"
              >
                {t("settings.regenerateIt")}
              </button>{" "}
              {t("settings.feedLeakAfter")}
            </p>
          </>
        ) : (
          <button
            onClick={() => handleIcsToken(false)}
            disabled={icsBusy}
            className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
          >
            {icsBusy ? t("settings.creating") : t("settings.createSubscribeLink")}
          </button>
        )}
      </div>
    </section>
  );
}
