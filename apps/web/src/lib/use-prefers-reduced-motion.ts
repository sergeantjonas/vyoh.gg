import { useMediaQuery } from '@/lib/use-media-query';

// Motion's own `useReducedMotion` answers `null` on the server and the real
// preference while hydrating. Anything that renders a different element or
// different text on that answer makes React discard the served page, and a
// style that differs is never repaired: an `opacity: 0` from the server stays.
//
// This one answers `false` until the tree has hydrated. A visitor without the
// preference reads `false` before and after, so only a visitor who has it pays
// for the second render. Where CSS can decide it, use the media query there
// instead and call neither. It also follows a change of the preference while the
// page is open, where Motion's keeps the answer from the mount.
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)');
}
