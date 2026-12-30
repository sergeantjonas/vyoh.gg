import { render, screen } from '@testing-library/react';
import { RUM_RETENTION_DAYS } from '@vyoh/shared';
import { configureAxe } from 'jest-axe';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PrivacyPage } from './privacy-page';
import { TermsPage } from './terms-page';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    hash,
    ...rest
  }: {
    to: string;
    hash?: string;
    className?: string;
    children: ReactNode;
  }) => <a href={hash ? `${to}#${hash}` : to} {...rest} />,
}));

const axe = configureAxe({ rules: { 'color-contrast': { enabled: false } } });

describe('legal pages', () => {
  it('says how long page speed is kept and where to write to', async () => {
    const { container } = render(<PrivacyPage />);
    expect(container.textContent).toContain(`deleted after ${RUM_RETENTION_DAYS} days`);
    expect(screen.getByRole('link', { name: 'dev@vyoh.gg' }).getAttribute('href')).toBe(
      'mailto:dev@vyoh.gg',
    );
    expect((await axe(container)).violations).toEqual([]);
  });

  it("leads from the terms to the privacy page and Riot's notice", async () => {
    const { container } = render(<TermsPage />);
    expect(screen.getByRole('link', { name: 'privacy page' }).getAttribute('href')).toBe(
      '/privacy',
    );
    expect(screen.getByRole('link', { name: 'Disclaimers' }).getAttribute('href')).toBe(
      '/status#disclaimers',
    );
    expect((await axe(container)).violations).toEqual([]);
  });
});
