"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { InstallInstructions } from "@/app/pwa-banner";
import { DesktopNavLinks } from "@/app/nav";
import { useT } from "@/app/features-provider";
import { resolveFeatures } from "@/lib/features";
import { useApi } from "@/lib/use-api";
import { LoadError, StaleStrip } from "@/app/components/load-state";
import { PROFILE_URL, type ProfileData } from "./shared";
import { ProfileSection } from "./profile-section";
import { EquipmentSection } from "./equipment-section";
import { FeaturesSection } from "./features-section";
import { CalendarFeedSection } from "./calendar-feed-section";
import { NotificationSettings } from "./notifications-section";
import { StravaSection } from "./strava-section";
import { WatchSyncSection } from "./watch-sync-section";
import { PasswordSection } from "./password-section";
import { AccountSection } from "./account-section";

/**
 * Settings is a composition of one file per section. The profile is loaded
 * once here (useApi → cached, revalidated, 401 → /login) and handed down;
 * sections change it through `patchProfile` in ./shared.
 *
 * Nothing below the load guard renders without a loaded profile: a failed
 * load is an error with a retry, never a blank editable form.
 */
function SettingsContent() {
  const t = useT();
  const searchParams = useSearchParams();
  const stravaStatus = searchParams.get("strava");

  const { data: profile, error, fetchedAt, refresh } = useApi<ProfileData>(PROFILE_URL);

  if (!profile) {
    if (error) return <LoadError error={error} onRetry={refresh} />;
    return <div className="text-moss text-center py-12 font-semibold">{t("common.loading")}</div>;
  }

  const features = resolveFeatures(profile.features);

  return (
    <div className="space-y-8">
      <StaleStrip error={error} fetchedAt={fetchedAt} onRetry={refresh} />

      {/* Strava status banner */}
      {stravaStatus === "connected" && (
        <div className="bg-sprout border-2 border-ink rounded-lg p-3 text-sm text-ink font-bold">
          {t("settings.stravaConnectedBanner")}
        </div>
      )}
      {stravaStatus === "denied" && (
        <div className="bg-sun-soft border-2 border-sun rounded-lg p-3 text-sm text-ink font-bold">
          {t("settings.stravaDeniedBanner")}
        </div>
      )}

      <ProfileSection profile={profile} />

      {/* Equipment — what Brocco can prescribe with */}
      <div className="mb-6">
        <EquipmentSection />
      </div>

      <FeaturesSection features={features} />

      {features.calendar && <CalendarFeedSection icsUrl={profile.icsFeedUrl || null} />}

      <NotificationSettings />

      <StravaSection profile={profile} />

      {/* Watch sync (intervals.icu bridge) */}
      <WatchSyncSection profile={profile} />

      <PasswordSection />

      <AccountSection />

      {/* Install App */}
      <section>
        <h2 className="text-lg font-extrabold mb-3">{t("settings.installApp")}</h2>
        <div className="sticker p-4">
          <p className="text-sm text-moss mb-3">{t("settings.installBlurb")}</p>
          <InstallInstructions />
        </div>
      </section>
    </div>
  );
}

export default function SettingsPage() {
  const t = useT();
  return (
    <main className="min-h-screen max-w-lg mx-auto px-4 py-6 pb-24">
      <div className="safe-top sticky top-0 z-30 bg-cream/95 backdrop-blur-sm -mx-4 px-4 mb-6 border-b-2 border-ink/10">
        {/* Mobile: minimal */}
        <div className="md:hidden flex items-center gap-2 pb-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-64.png" alt="Brocco" className="w-6 h-6 rounded-full border-2 border-ink" />
          <span className="font-extrabold text-sm text-ink">{t("settings.title")}</span>
        </div>
        {/* Desktop: full */}
        <div className="hidden md:flex items-center justify-between py-3">
          <h1 className="text-2xl font-extrabold">{t("settings.title")}</h1>
          <DesktopNavLinks />
        </div>
      </div>

      <Suspense fallback={<div className="text-moss text-center py-12 font-semibold">{t("common.loading")}</div>}>
        <SettingsContent />
      </Suspense>
    </main>
  );
}
