"use client";

import { useState } from "react";
import { Sheet } from "@/app/components/sheet";
import { useT } from "@/app/features-provider";

/** Confirm before a session leaves history for good. */
export default function DeleteActivitySheet({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  return (
    <Sheet title={t("activity.deleteTitle")} onClose={onClose} busy={busy} alert>
        <p className="text-sm text-moss font-semibold mb-4">{t("activity.deleteBody")}</p>
        <div className="flex gap-2">
          <button onClick={onClose} disabled={busy} className="btn-quiet px-4 py-2.5 text-sm">{t("common.cancel")}</button>
          <button
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy}
            className="btn-danger flex-1 py-2.5 text-sm disabled:opacity-50"
          >
            {busy ? t("activity.deleting") : t("common.delete")}
          </button>
        </div>
    </Sheet>
  );
}
