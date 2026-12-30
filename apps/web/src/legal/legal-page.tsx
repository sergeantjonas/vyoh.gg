import type { ReactNode } from 'react';
import { SectionTitle } from '@/components/ui/section-title';

export const LEGAL_LINK_CLASS =
  'text-foreground underline underline-offset-4 transition-colors hover:text-foreground/80';

export function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="flex max-w-prose flex-col gap-8 text-pretty text-sm leading-relaxed text-muted-foreground">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
        <p>{intro}</p>
        <p className="text-xs">Last changed on {updated}.</p>
      </header>
      {children}
    </article>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle as="h2">{title}</SectionTitle>
      {children}
    </section>
  );
}

export function ContactLink() {
  return (
    <a href="mailto:dev@vyoh.gg" className={LEGAL_LINK_CLASS}>
      dev@vyoh.gg
    </a>
  );
}
