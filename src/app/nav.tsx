"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFeatures, useT } from "./features-provider";
import type { DictKey } from "@/lib/dict";

/**
 * Shared navigation. Desktop top-nav mirrors the mobile tab structure:
 * Today · Calendar · Chat · Tasks, plus the "More" pages inline. Links for
 * disabled features are hidden (see features-provider).
 */

const DESKTOP_LINKS = [
  { name: "Today", key: "nav.today" as DictKey, href: "/today", match: (p: string) => p === "/" || p.startsWith("/today") },
  { name: "Calendar", key: "nav.calendar" as DictKey, href: "/calendar", match: (p: string) => p.startsWith("/calendar"), feature: "calendar" as const },
  { name: "Chat", key: "nav.chat" as DictKey, href: "/chat", match: (p: string) => p.startsWith("/chat") },
  { name: "Plan", key: "nav.plan" as DictKey, href: "/plan", match: (p: string) => p.startsWith("/plan") },
  { name: "History", key: "nav.history" as DictKey, href: "/history", match: (p: string) => p.startsWith("/history") || p.startsWith("/activity") },
  { name: "Workouts", key: "nav.workouts" as DictKey, href: "/workout", match: (p: string) => p.startsWith("/workout") },
  { name: "Kitchen", key: "nav.kitchen" as DictKey, href: "/kitchen", match: (p: string) => p.startsWith("/kitchen"), feature: "kitchen" as const },
  { name: "Settings", key: "nav.settings" as DictKey, href: "/settings", match: (p: string) => p.startsWith("/settings") },
];

/**
 * On desktop the header is wider than the reading column under it: eight
 * links plus a title don't fit in 42rem, and used to run over the title.
 */
export const HEADER_WIDE = "md:mx-[calc(50%-min(50vw-1rem,32rem))]";

export function DesktopNavLinks() {
  const pathname = usePathname();
  const features = useFeatures();
  const t = useT();
  return (
    <div className="hidden md:flex flex-shrink-0 items-center gap-2.5 text-xs lg:gap-4 lg:text-sm">
      {DESKTOP_LINKS.filter((l) => !l.feature || features[l.feature]).map((l) => (
        <Link
          key={l.name}
          href={l.href}
          className={`transition-colors font-bold py-2 ${l.match(pathname) ? "text-ink" : "text-sage hover:text-ink"}`}
        >
          {t(l.key)}
        </Link>
      ))}
    </div>
  );
}

/** Standard page header: branding + desktop links. Used by the new life-planner pages. */
export function PageHeader({ title, right }: { title?: string; right?: React.ReactNode }) {
  return (
    <nav className={`safe-top sticky top-0 z-30 bg-cream/95 backdrop-blur-sm -mx-4 px-4 ${HEADER_WIDE} border-b-2 border-ink/10`}>
      <div className="flex md:flex-wrap items-center justify-between gap-x-4 pb-2 md:pb-4">
        <div className="flex items-center gap-2 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-64.png" alt="Brocco" className="w-6 h-6 md:w-8 md:h-8 flex-shrink-0 rounded-full border-2 border-ink" />
          <span className="font-extrabold text-sm text-ink md:text-lg truncate">
            {title || "brocco.run"}
          </span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-3 lg:gap-5">
          {right}
          <DesktopNavLinks />
        </div>
      </div>
    </nav>
  );
}
