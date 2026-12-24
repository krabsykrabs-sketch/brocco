"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import ChatUI from "./chat-ui";

/**
 * A chat opened without a thread id. ChatUI looks up (or creates) its thread
 * once per mount and then rewrites the URL to /chat/<id> without navigating,
 * so tapping "New conversation" again lands on this same mounted page. The
 * button therefore sends a new token each time (?new=<timestamp>) and a new
 * token means a new ChatUI. The URL rewrite drops the token again, which must
 * NOT remount anything — hence the remembered one.
 */
export default function NewChat({ mode }: { mode?: "coach" | "kitchen" }) {
  const searchParams = useSearchParams();
  const token = searchParams.get("new");
  // ?msg= auto-SENDS on arrival; ?draft= only pre-fills the composer, for
  // handoffs where the user still has something to add ("adjust this
  // workout: … here's what I want changed:").
  const msg = searchParams.get("msg") || undefined;
  const draft = searchParams.get("draft") || undefined;

  const [opened, setOpened] = useState({ token, msg, draft });
  if (token && token !== opened.token) setOpened({ token, msg, draft });

  return (
    <ChatUI
      key={opened.token ?? "current"}
      sessionId={null}
      initialMessages={[]}
      autoMessage={opened.msg}
      draftMessage={opened.draft}
      forceNewSession={!!opened.token}
      mode={mode}
    />
  );
}
