"use client";

import { useEffect, useId, useRef } from "react";

/**
 * The back gesture closes the open sheet instead of leaving the page.
 *
 * Each open sheet adds one history entry on the same URL, numbered by how
 * deep it sits (`broccoSheet: 1` for the first, 2 for one on top of it).
 * Back lands on a lower number, so every sheet above it closes. A sheet
 * closed any other way takes its entry with it. The workout player keeps its
 * own entry (player.tsx) and takes over a sheet's via `enterFromSheet`.
 */

const KEY = "broccoSheet";

interface OpenSheet {
  id: string;
  /** Returns false to stay open (saving, or unsaved input to ask about first). */
  back: () => boolean;
}

const stack: OpenSheet[] = [];
let listening = false;

const depthNow = (): number => Number(window.history.state?.[KEY]) || 0;

function pushDepth(depth: number) {
  // Spread: Next keeps its router state in there.
  window.history.pushState({ ...(window.history.state ?? {}), [KEY]: depth }, "");
}

function onPop() {
  const depth = depthNow();
  while (stack.length > depth) {
    if (!stack[stack.length - 1].back()) {
      pushDepth(stack.length);
      return;
    }
    stack.pop();
  }
}

function open(sheet: OpenSheet) {
  if (!listening) {
    window.addEventListener("popstate", onPop);
    listening = true;
  }
  stack.push(sheet);
  // Already there when one sheet replaces another, or after a reload.
  if (depthNow() < stack.length) pushDepth(stack.length);
}

function close(id: string) {
  const i = stack.findIndex((s) => s.id === id);
  if (i < 0) return; // closed by Back: its entry is already gone
  stack.splice(i, 1);
  // Later, because whatever closed it may open the next sheet, start the
  // player or navigate in the same breath, and then the entry is in use.
  setTimeout(() => {
    const extra = depthNow() - stack.length;
    if (extra > 0) window.history.go(-extra);
  }, 0);
}

/** True for the sheet the user sees; only that one reacts to Escape and Tab. */
export function isTopSheet(id: string): boolean {
  return stack[stack.length - 1]?.id === id;
}

/** Registers an open sheet. `onBack` returns false to stay open. */
export function useSheetHistory(onBack: () => boolean, enabled = true): string {
  const id = useId();
  const live = useRef(onBack);
  useEffect(() => {
    live.current = onBack;
  });
  useEffect(() => {
    if (!enabled) return;
    open({ id, back: () => live.current() });
    return () => close(id);
  }, [id, enabled]);
  return id;
}

/** History entry for a full-screen view: reuses the entry of the sheet it was started from. */
export function enterFromSheet(mark: string) {
  const state = { ...(window.history.state ?? {}), [mark]: true };
  const fromSheet = depthNow() > 0;
  delete state[KEY];
  if (fromSheet) window.history.replaceState(state, "");
  else window.history.pushState(state, "");
}
