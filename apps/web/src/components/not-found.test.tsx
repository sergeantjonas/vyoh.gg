import { render, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NotFound } from './not-found';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

describe('NotFound', () => {
  it('renders the editorial 404 statement and a back-home link', () => {
    render(
      <MotionConfig reducedMotion="always">
        <NotFound />
      </MotionConfig>,
    );
    expect(screen.getByText('Error 404')).toBeTruthy();
    expect(screen.getByText('No such page.')).toBeTruthy();
    // The masthead carries the page's only <h1>.
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Back home' }) as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/');
  });

  // React never repairs a style the server wrote, so the stylesheet has to be
  // able to show these to visitors with reduced motion.
  it('marks the orb and both headline lines for the stylesheet', () => {
    const page = document.createElement('div');
    page.innerHTML = renderToString(<NotFound />);
    const hidden = [...page.querySelectorAll('[style*="opacity:0"]')];
    expect(hidden).toHaveLength(3);
    expect(hidden.every((el) => el.classList.contains('motion-entrance'))).toBe(true);
  });
});
