import { useHydratedSync } from "@/lib/use-hydrated";

// The server render does not know the platform and serves "Ctrl K". A Mac that
// reads "⌘K" while hydrating disagrees with that one word, and React then
// discards the whole served page. A component of its own, so correcting the
// word does not re-render the nav around it.
export function ShortcutLabel() {
  const hydrated = useHydratedSync();
  const isMac = hydrated && /Mac/i.test(navigator.platform);
  return <span className="hidden sm:inline">{isMac ? "⌘K" : "Ctrl K"}</span>;
}
