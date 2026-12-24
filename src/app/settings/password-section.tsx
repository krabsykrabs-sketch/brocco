"use client";

import { useState } from "react";
import { useT } from "@/app/features-provider";
import { apiJson, jsonInit } from "@/lib/use-api";
import { failureText } from "./shared";

export function PasswordSection() {
  const t = useT();
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwResult, setPwResult] = useState<{ ok: boolean; msg: string } | null>(null);

  async function handlePasswordChange() {
    if (newPw !== confirmPw) {
      setPwResult({ ok: false, msg: t("settings.passwordsDontMatch") });
      return;
    }
    if (newPw.length < 8) {
      setPwResult({ ok: false, msg: t("settings.minChars") });
      return;
    }
    setPwSaving(true);
    setPwResult(null);
    try {
      await apiJson("/api/auth/password", jsonInit("POST", { currentPassword: currentPw, newPassword: newPw }));
      setPwResult({ ok: true, msg: t("settings.passwordUpdated") });
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
    } catch (e) {
      setPwResult({ ok: false, msg: failureText(e, t("settings.failed"), t("common.somethingWrong")) });
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <section>
      <h2 className="text-lg font-extrabold mb-3">{t("settings.changePassword")}</h2>
      <div className="sticker p-4 space-y-3">
        <div>
          <label className="label-xs block mb-1" htmlFor="pw-current">{t("settings.currentPassword")}</label>
          <input
            id="pw-current"
            type="password"
            value={currentPw}
            onChange={(e) => setCurrentPw(e.target.value)}
            autoComplete="current-password"
            className="field"
          />
        </div>
        <div>
          <label className="label-xs block mb-1" htmlFor="pw-new">{t("settings.newPasswordPlaceholder")}</label>
          <input
            id="pw-new"
            type="password"
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            autoComplete="new-password"
            className="field"
          />
        </div>
        <div>
          <label className="label-xs block mb-1" htmlFor="pw-confirm">{t("settings.confirmNewPassword")}</label>
          <input
            id="pw-confirm"
            type="password"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            autoComplete="new-password"
            className="field"
          />
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handlePasswordChange}
            disabled={pwSaving || !currentPw || !newPw || !confirmPw}
            className="btn-quiet px-4 py-2 text-sm disabled:opacity-50"
          >
            {pwSaving ? t("settings.updating") : t("settings.updatePassword")}
          </button>
          {pwResult && (
            <span role={pwResult.ok ? "status" : "alert"} className={`text-sm font-bold ${pwResult.ok ? "text-leaf" : "text-clay"}`}>
              {pwResult.msg}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
