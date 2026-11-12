import { LoadingSkeleton } from "./components/loading-skeleton";

/** App-level route fallback while a server-rendered segment streams in. */
export default function Loading() {
  return <LoadingSkeleton />;
}
