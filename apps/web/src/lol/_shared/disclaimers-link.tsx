import { cn } from '@/lib/utils';
import { Link } from '@tanstack/react-router';

/** Closes a page that shows Riot data with the way to Riot's required notice. */
export function DisclaimersLink({ className }: { className?: string }) {
  return (
    <Link
      to="/status"
      hash="disclaimers"
      className={cn(
        'self-center text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline',
        className,
      )}
    >
      Disclaimers
    </Link>
  );
}
