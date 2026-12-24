import { Suspense } from "react";
import NewChat from "./new-chat";

export default function NewChatPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><span className="inline-block w-6 h-6 border-2 border-ink/20 border-t-ink rounded-full animate-spin" /></div>}>
      <NewChat />
    </Suspense>
  );
}
