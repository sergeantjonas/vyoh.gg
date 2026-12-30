import type { SVGProps } from 'react';

/**
 * League of Legends in the menu: Summoner's Rift from above, two bases with the
 * three lanes between them. Our own drawing in lucide's line style, because
 * Riot's policies for API products say not to use its logos.
 */
export function LanesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      {...props}
    >
      <circle cx="5" cy="19" r="2" />
      <circle cx="19" cy="5" r="2" />
      <path d="M5 14V7a2 2 0 0 1 2-2h7" />
      <path d="M10 19h7a2 2 0 0 0 2-2v-7" />
      <path d="m8.5 15.5 7-7" />
    </svg>
  );
}
