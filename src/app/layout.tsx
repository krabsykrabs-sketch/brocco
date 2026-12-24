import type { Metadata, Viewport } from "next";
import { Nunito, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppFooter } from "./app-footer";
import { BottomTabBar } from "./bottom-tabs";
import { PWAInstallBanner } from "./pwa-banner";
import { ResumeWorkoutPill } from "./resume-workout-pill";
import { StravaAutoSync } from "./strava-auto-sync";
import { WorkoutLogSync } from "./workout-log-sync";
import { ReminderWatcher } from "./reminder-watcher";
import { FeaturesProvider } from "./features-provider";
import { BootSplash } from "./boot-splash";
import ToastHost from "./toast-host";
import { ServiceWorkerRegister } from "./sw-register";
import { cache } from "react";
import { getIronSession } from "iron-session";
import { cookies } from "next/headers";
import { sessionOptions, type SessionData } from "@/lib/session";
import { prisma } from "@/lib/db";
import { DEFAULT_LANG, resolveLang, type Lang } from "@/lib/i18n";
import { translator } from "@/lib/dict";

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/** Tab title and description in the user's language; the rest is static. */
export async function generateMetadata(): Promise<Metadata> {
  const t = translator(await htmlLang());
  return {
    title: t("shell.metaTitle"),
    description: t("shell.metaDescription"),
    manifest: "/manifest.json",
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "Brocco",
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#faf6ea",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/**
 * The stored language preference, so `<html lang>` matches the UI (screen
 * readers, hyphenation, form validation messages). Signed-out visitors and
 * anyone without a stored choice get the default; the client provider still
 * picks up the browser guess for the strings themselves.
 */
// `cache` dedupes the lookup between generateMetadata and the layout body
// within one request.
const htmlLang = cache(async function htmlLang(): Promise<Lang> {
  try {
    // Cookie only — getSession() would add the session-epoch lookup, and this
    // runs on every page render just to pick a language.
    const session = await getIronSession<SessionData>(await cookies(), sessionOptions);
    if (!session.userId) return DEFAULT_LANG;
    const profile = await prisma.userProfile.findUnique({
      where: { userId: session.userId },
      select: { language: true },
    });
    return resolveLang(profile?.language);
  } catch {
    return DEFAULT_LANG;
  }
});

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await htmlLang();
  return (
    <html lang={lang}>
      <head>
        <link rel="icon" href="/icons/icon-192.png" type="image/png" sizes="192x192" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        {/* No global preload for the mascot: where it is above the fold (boot
            splash, auth pages) it is a server-rendered <img> the preload
            scanner already finds; everywhere else a preload was 100+ KB of
            wasted priority on every navigation. */}
      </head>
      <body
        className={`${nunito.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <FeaturesProvider>
          <BootSplash />
          {children}
          <AppFooter />
          <BottomTabBar />
          <ResumeWorkoutPill />
          {/* The floating voice FAB used to sit on every tab. A second, separate
              chat outside the Chat tab was confusing, and it went unused — voice
              now lives only in Chat, which has its own mic. */}
          <StravaAutoSync />
          <WorkoutLogSync />
          <ReminderWatcher />
          <ToastHost />
          <PWAInstallBanner />
        </FeaturesProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
