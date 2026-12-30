import { createFileRoute } from '@tanstack/react-router';
import { TermsPage } from '@/legal/terms-page';
import { routeMeta } from '@/lib/route-meta';

export const Route = createFileRoute('/terms')({
  component: TermsPage,
  head: () =>
    routeMeta({
      title: 'Terms of service · vyoh.gg',
      description: 'The terms for using vyoh.gg.',
    }),
});
