import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { StatusCard } from './status-primitives';

// Long enough for the slowest card on the page on an ordinary connection.
const SETTLE_MS = 5000;

const LINK_CLASS = 'underline underline-offset-4 transition-colors hover:text-foreground';

/**
 * Riot's developer policy asks every API product to show this notice where
 * players can readily see it. The wording is theirs, so don't rephrase it:
 * https://developer.riotgames.com/policies/general
 */
export function DisclaimersCard() {
  const ref = useRef<HTMLDivElement>(null);
  // The card mounts only after the status snapshot has loaded, too late for the
  // router to scroll to the hash. The cards above it load later still and push
  // it down, so it is kept in view until they settle or the visitor scrolls.
  useEffect(() => {
    const card = ref.current;
    if (!card?.parentElement || window.location.hash !== '#disclaimers') return;
    const show = () => card.scrollIntoView({ block: 'center' });
    show();
    const observer = new ResizeObserver(show);
    observer.observe(card.parentElement);
    const release = new AbortController();
    const stop = () => {
      observer.disconnect();
      release.abort();
    };
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      window.addEventListener(type, stop, { passive: true, signal: release.signal });
    }
    const timer = window.setTimeout(stop, SETTLE_MS);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, []);
  return (
    <div id="disclaimers" ref={ref}>
      <StatusCard title="Disclaimers">
        <p className="text-pretty text-sm text-muted-foreground">
          vyoh.gg isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot
          Games or anyone officially involved in producing or managing Riot Games properties. Riot
          Games, and all associated properties are trademarks or registered trademarks of Riot
          Games, Inc.
        </p>
        <p className="flex gap-4 text-sm text-muted-foreground">
          <Link to="/privacy" className={LINK_CLASS}>
            Privacy
          </Link>
          <Link to="/terms" className={LINK_CLASS}>
            Terms of service
          </Link>
        </p>
      </StatusCard>
    </div>
  );
}
