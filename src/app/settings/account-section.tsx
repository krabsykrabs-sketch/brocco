"use client";

import { useState } from "react";
import { useT } from "@/app/features-provider";
import { clearPendingWorkoutLogs } from "@/lib/workout-log";
import { apiFetch, apiJson, clearApiCache, jsonInit } from "@/lib/use-api";
import { emitToast } from "@/lib/toast";
import { failureText } from "./shared";

/**
 * Log out and delete account. Both end the session, so both drop every cached
 * API response (memory, localStorage, service worker) before leaving — the
 * next person on this phone must not be shown this person's data — and leave
 * with a full navigation rather than a client-side route change.
 */
export function AccountSection() {
  const t = useT();
  const [loggingOut, setLoggingOut] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deletePw, setDeletePw] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  async function handleDeleteAccount() {
    if (!deletePw) {
      setDeleteError(t("settings.enterPasswordToConfirm"));
      return;
    }
    setDeleting(true);
    setDeleteError("");
    try {
      await apiJson("/api/auth/delete-account", jsonInit("POST", { password: deletePw }));
    } catch (e) {
      setDeleteError(failureText(e, t("settings.failed"), t("common.somethingWrong")));
      setDeleting(false);
      return;
    }
    // Gone. Stay "deleting" until the navigation takes over.
    clearApiCache();
    clearPendingWorkoutLogs();
    window.location.assign("/login");
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      // The route answers with a redirect to /login. Don't follow it — we
      // navigate ourselves below — just make sure the session was ended.
      const res = await apiFetch("/api/auth/logout", { method: "POST", redirect: "manual" });
      if (!res.ok && res.type !== "opaqueredirect") throw new Error();
    } catch {
      emitToast({ text: t("settings.logoutFailed"), kind: "error" });
      setLoggingOut(false);
      return;
    }
    clearApiCache();
    clearPendingWorkoutLogs();
    window.location.assign("/login");
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-3">{t("settings.account")}</h2>
      <div className="sticker p-4 space-y-4">
        <button
          onClick={handleLogout}
          disabled={loggingOut}
          className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
        >
          {t("settings.logout")}
        </button>

        <div className="border-t-2 border-shade pt-4">
          {!showDelete ? (
            <button
              onClick={() => setShowDelete(true)}
              className="tap-target text-sm text-clay font-bold hover:opacity-70 transition-opacity"
            >
              {t("settings.deleteAccount")}
            </button>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-clay">
                {t("settings.deleteWarning")}
              </p>
              <input
                type="password"
                value={deletePw}
                onChange={(e) => setDeletePw(e.target.value)}
                placeholder={t("settings.enterPasswordToConfirm")}
                aria-label={t("settings.enterPasswordToConfirm")}
                autoComplete="current-password"
                className="field border-clay!"
              />
              {deleteError && (
                <p role="alert" className="text-sm text-clay">{deleteError}</p>
              )}
              <div className="flex gap-3">
                <button
                  onClick={handleDeleteAccount}
                  disabled={deleting || !deletePw}
                  className="btn-danger px-4 py-2 text-sm disabled:opacity-50"
                >
                  {deleting ? t("settings.deleting") : t("settings.deleteMyAccount")}
                </button>
                <button
                  onClick={() => { setShowDelete(false); setDeletePw(""); setDeleteError(""); }}
                  disabled={deleting}
                  className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
                >
                  {t("common.cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
