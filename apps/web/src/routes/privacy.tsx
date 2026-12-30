import { createFileRoute } from '@tanstack/react-router';
import { PrivacyPage } from '@/legal/privacy-page';
import { routeMeta } from '@/lib/route-meta';

export const Route = createFileRoute('/privacy')({
  component: PrivacyPage,
  head: () =>
    routeMeta({
      title: 'Privacy · vyoh.gg',
      description: 'What vyoh.gg keeps about visitors and players, and how to have it removed.',
    }),
});
