"use client";

import { useState } from "react";
import { useT } from "@/app/features-provider";
import { apiJson, jsonInit } from "@/lib/use-api";
import { failureText, patchProfile } from "./shared";

/** The email row of the profile card: shows the address, expands into the change form. */
export function EmailField({ email }: { email: string }) {
  const t = useT();
  const [emailEditOpen, setEmailEditOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailPw, setEmailPw] = useState("");
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailResult, setEmailResult] = useState<{ ok: boolean; msg: string } | null>(null);

  async function handleEmailChange() {
    setEmailSaving(true);
    setEmailResult(null);
    try {
      const data = await apiJson<{ email: string }>(
        "/api/auth/email",
        jsonInit("POST", { newEmail, currentPassword: emailPw }),
      );
      setEmailResult({ ok: true, msg: t("settings.emailUpdated") });
      patchProfile({ email: data.email });
      setTimeout(() => {
        setEmailEditOpen(false);
        setNewEmail("");
        setEmailPw("");
        setEmailResult(null);
      }, 1500);
    } catch (e) {
      setEmailResult({ ok: false, msg: failureText(e, t("settings.failed"), t("common.somethingWrong")) });
    } finally {
      setEmailSaving(false);
    }
  }

  return (
    <div>
      <label className="label-xs block mb-1">{t("settings.email")}</label>
      {!emailEditOpen ? (
        <div className="flex items-center justify-between px-3 py-2">
          <p className="text-sm text-moss">{email}</p>
          <button
            onClick={() => setEmailEditOpen(true)}
            className="tap-target text-xs text-leaf font-bold underline underline-offset-2 hover:opacity-70"
          >
            {t("settings.change")}
          </button>
        </div>
      ) : (
        <div className="space-y-2 bg-ghost border-2 border-ink rounded-lg p-3">
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder={t("settings.newEmailPlaceholder")}
            aria-label={t("settings.newEmailPlaceholder")}
            autoComplete="email"
            autoFocus
            className="field"
          />
          <input
            type="password"
            value={emailPw}
            onChange={(e) => setEmailPw(e.target.value)}
            placeholder={t("settings.currentPasswordConfirm")}
            aria-label={t("settings.currentPasswordConfirm")}
            autoComplete="current-password"
            className="field"
          />
          <p className="text-[11px] text-moss">
            {t("settings.emailNote")}
          </p>
          {emailResult && (
            <p role={emailResult.ok ? "status" : "alert"} className={`text-xs font-bold ${emailResult.ok ? "text-leaf" : "text-clay"}`}>{emailResult.msg}</p>
          )}
          <div className="flex gap-2">
            <button
              onClick={() => { setEmailEditOpen(false); setNewEmail(""); setEmailPw(""); setEmailResult(null); }}
              className="tap-target btn-quiet px-3 py-1.5 text-xs"
            >
              {t("common.cancel")}
            </button>
            <button
              onClick={handleEmailChange}
              disabled={emailSaving || !newEmail.trim() || !emailPw}
              className="tap-target btn-brocco px-3 py-1.5 text-xs"
            >
              {emailSaving ? t("common.saving") : t("settings.saveEmail")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
