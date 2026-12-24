import { Suspense } from "react";
import { requireFeature } from "@/lib/feature-guard";
import NewChat from "@/app/chat/new-chat";

export default async function KitchenChatPage() {
  await requireFeature("kitchen");
  return (
    <Suspense>
      <NewChat mode="kitchen" />
    </Suspense>
  );
}
