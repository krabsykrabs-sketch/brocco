"use client";

import { useEffect } from "react";

/**
 * Registers the service worker and keeps a deploy from leaving old JS
 * talking to a new API.
 *
 * A new worker activates immediately (skipWaiting + clients.claim in sw.js),
 * but this page is still running the previous build's code. Reloading under
 * the user's fingers would eat a half-typed chat message or a running
 * workout, so the reload waits until the app is next put in the background —
 * by the time they look again it is the new build.
 */
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password"];

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    // No controller yet = first install on this device: nothing old to replace.
    const hadController = !!sw.controller;
    let pendingReload = false;

    function onControllerChange() {
      if (!hadController) return;
      if (document.visibilityState === "hidden") window.location.reload();
      else pendingReload = true;
    }
    function onVisibility() {
      if (pendingReload && document.visibilityState === "hidden") {
        pendingReload = false;
        window.location.reload();
      }
    }

    sw.register("/sw.js").catch(() => {
      /* private mode / unsupported — the app works without it */
    });
    // Signed in (we are on an app page): ask the worker to cache the app
    // shell, so every tab opens offline — not only the ones already visited.
    if (!PUBLIC_PATHS.some((p) => window.location.pathname.startsWith(p))) {
      sw.ready.then((reg) => reg.active?.postMessage({ type: "WARM_PAGES" })).catch(() => {});
    }
    sw.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      sw.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return null;
}
