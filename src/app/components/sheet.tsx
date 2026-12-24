"use client";

import { useEffect, useId, useRef, useState } from "react";
import { isTopSheet, useSheetHistory } from "@/lib/sheet-history";
import { useT } from "@/app/features-provider";

/**
 * The bottom sheet every modal in the app is drawn with: slides up from the
 * bottom edge on a phone, sits centred as a card on desktop.
 *
 * The shell owns the parts each hand-rolled copy used to get slightly wrong:
 *  - role="dialog" + aria-modal + a label taken from `title`
 *  - Escape, the back gesture and a backdrop tap close it (unless `busy`)
 *  - with `dirty` set, closing asks before throwing typed input away
 *  - focus moves into the sheet, Tab cycles inside it, and focus returns to
 *    whatever opened it on close
 *  - the page behind stops scrolling while it is open
 *  - bottom padding clears the iOS home indicator
 *
 * Content scrolls inside the sheet; `footer` stays pinned under it (action
 * buttons that must remain reachable above the keyboard).
 */

/** Open sheets, so nested sheets only release the scroll lock when the last one closes. */
let openCount = 0;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Sheet({
  title,
  onClose,
  children,
  footer,
  busy = false,
  alert = false,
  size = "md",
  hideHeader = false,
  dismissible = true,
  titleSize = "sm",
  dirty = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Pinned below the scrolling content. */
  footer?: React.ReactNode;
  /** A request is in flight: Escape / backdrop / × are ignored so it can't be orphaned. */
  busy?: boolean;
  /** Confirmation of a destructive action → role="alertdialog". */
  alert?: boolean;
  size?: "md" | "lg";
  /** Title is still the accessible name, just not drawn (the content has its own heading). */
  hideHeader?: boolean;
  /** False for a sheet that must be answered with one of its own buttons: no ×, no Escape, no backdrop close. */
  dismissible?: boolean;
  /** "lg" when the title is the content's headline (a recipe name) rather than a label. */
  titleSize?: "sm" | "lg";
  /** There is unsaved input: closing any way but the caller's own buttons asks first. */
  dirty?: boolean;
}) {
  const t = useT();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Latest props for the listeners below, without re-binding them (which
  // would also re-run the focus logic) every time the parent re-renders.
  const locked = busy || !dismissible;
  const [asking, setAsking] = useState(false);
  const askFirst = dirty && !asking;
  function requestClose() {
    if (askFirst) setAsking(true);
    else onClose();
  }
  const sheetId = useSheetHistory(() => {
    if (locked) return false;
    requestClose();
    return !askFirst;
  });
  const live = useRef({ requestClose, busy: locked });
  useEffect(() => {
    live.current = { requestClose, busy: locked };
  });

  useEffect(() => {
    const panel = panelRef.current;
    const opener = document.activeElement as HTMLElement | null;
    // Focus the panel itself, not its first field: focusing an input would
    // throw the iOS keyboard up over a sheet the user hasn't read yet.
    panel?.focus({ preventScroll: true });

    function onKey(e: KeyboardEvent) {
      if (!isTopSheet(sheetId)) return;
      if (e.key === "Escape") {
        if (!live.current.busy) {
          e.stopPropagation();
          live.current.requestClose();
        }
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      );
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKey);

    openCount++;
    const prevOverflow = document.body.style.overflow;
    if (openCount === 1) document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      openCount--;
      if (openCount === 0) document.body.style.overflow = prevOverflow;
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [sheetId]);

  return (
    <div className="fixed inset-0 z-[80] flex items-end md:items-center justify-center">
      <div className="absolute inset-0 bg-ink/40" onClick={locked ? undefined : requestClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={hideHeader ? undefined : titleId}
        aria-label={hideHeader ? title : undefined}
        tabIndex={-1}
        className={`relative w-full ${size === "lg" ? "md:max-w-lg" : "md:max-w-md"} bg-paper border-2 border-b-0 md:border-b-2 border-ink rounded-t-2xl md:rounded-2xl md:shadow-[4px_4px_0_var(--color-shade)] max-h-[92dvh] flex flex-col outline-none animate-[sheetUp_0.18s_ease-out]`}
      >
        {!hideHeader && (
          <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2 flex-shrink-0">
            <h2 id={titleId} className={`font-extrabold text-ink min-w-0 ${titleSize === "lg" ? "text-lg leading-snug" : "text-sm truncate"}`}>{title}</h2>
            {dismissible && <button
              type="button"
              onClick={requestClose}
              disabled={busy}
              aria-label={t("common.close")}
              className="tap-target text-moss hover:text-ink text-xl leading-none flex-shrink-0 disabled:opacity-40"
            >
              &times;
            </button>}
          </div>
        )}
        <div className={`px-4 overflow-y-auto overscroll-contain ${hideHeader ? "pt-4" : ""} ${footer ? "pb-3" : "safe-bottom"}`}>
          {children}
        </div>
        {asking ? (
          <div role="alert" className="px-4 pt-2 flex-shrink-0 safe-bottom border-t-2 border-ink/10">
            <p className="text-sm text-ink font-bold mb-2">{t("sheet.discardQuestion")}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAsking(false)} className="btn-brocco flex-1 py-2.5 text-sm">{t("sheet.keepEditing")}</button>
              <button type="button" onClick={onClose} className="btn-danger flex-1 py-2.5 text-sm">{t("sheet.discard")}</button>
            </div>
          </div>
        ) : footer ? (
          <div className="px-4 pt-2 flex-shrink-0 safe-bottom border-t-2 border-ink/10">{footer}</div>
        ) : null}
      </div>
    </div>
  );
}
