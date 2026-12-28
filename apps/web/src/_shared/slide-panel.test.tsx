import { SectionShellProvider } from '@/_shared/section-layout/section-shell-context';
import { SlidePanel } from '@/_shared/slide-panel';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { configureAxe } from 'jest-axe';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

function wrap(ui: ReactNode) {
  return render(ui);
}

// Same exemptions as accessibility.test.tsx — color-contrast needs real
// computed styles; aria-hidden-focus is a Radix Dialog false positive in
// happy-dom.
const axe = configureAxe({
  rules: {
    'color-contrast': { enabled: false },
    'aria-hidden-focus': { enabled: false },
  },
});

describe('SlidePanel', () => {
  it('renders children inside the open panel with an accessible title', () => {
    wrap(
      <SlidePanel open onClose={vi.fn()} title="Sample panel">
        <p>Panel body content</p>
      </SlidePanel>,
    );
    expect(screen.getByText('Panel body content')).toBeTruthy();
    // The Radix DialogTitle is sr-only but present in the accessibility tree.
    expect(screen.getByText('Sample panel')).toBeTruthy();
  });

  it('does not render content when open is false', () => {
    wrap(
      <SlidePanel open={false} onClose={vi.fn()} title="Sample panel">
        <p>Hidden body</p>
      </SlidePanel>,
    );
    expect(screen.queryByText('Hidden body')).toBeNull();
  });

  it('calls onClose when the close button is clicked', async () => {
    const onClose = vi.fn();
    wrap(
      <SlidePanel open onClose={onClose} title="Sample panel">
        <p>body</p>
      </SlidePanel>,
    );
    const closeBtn = screen.getByRole('button', { name: /close panel/i });
    await userEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when the user presses Escape', async () => {
    const onClose = vi.fn();
    wrap(
      <SlidePanel open onClose={onClose} title="Sample panel">
        <p>body</p>
      </SlidePanel>,
    );
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders the header slot before the close button', () => {
    wrap(
      <SlidePanel
        open
        onClose={vi.fn()}
        title="Sample panel"
        header={
          <button type="button" aria-label="Share link">
            share
          </button>
        }
      >
        <p>body</p>
      </SlidePanel>,
    );
    expect(screen.getByRole('button', { name: /share link/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /close panel/i })).toBeTruthy();
  });

  it('portals the panel out of its parent once hydrated', () => {
    // The other half of PanelLayer's contract — ssr-hydration.test.tsx pins
    // that the panel renders in place for the server render and the one that
    // hydrates it, and this pins that it does not stay there. Rendering in
    // place is only safe while no ancestor creates a containing block for
    // `position: fixed`; the portal is what stops that from being a standing
    // assumption about every future ancestor of a detail route.
    const { container } = wrap(
      <SlidePanel open onClose={vi.fn()} title="Sample panel">
        <p>Panel body content</p>
      </SlidePanel>,
    );
    expect(screen.getByText('Panel body content')).toBeTruthy();
    expect(container.textContent).not.toContain('Panel body content');
  });

  it("docks under the section's declared header height until the measured one exists", () => {
    // `--account-header-h` is written from JS after a ResizeObserver tick, so
    // the server-rendered frame has nothing to dock under. The shell's
    // `headerDockPx` stands in through a fallback var carried on the panel
    // itself, which is what lets it survive the post-hydration portal.
    wrap(
      <SectionShellProvider value={{ compact: false, headerDockPx: 128 }}>
        <SlidePanel open onClose={vi.fn()} title="Sample panel">
          <p>Panel body content</p>
        </SlidePanel>
      </SectionShellProvider>,
    );
    const panel = screen.getByRole('dialog');
    expect(panel.style.getPropertyValue('--account-header-h-fallback')).toBe('128px');
    expect(panel.className).toContain(
      'top-[var(--account-header-h,var(--account-header-h-fallback,0px))]',
    );
  });

  it('carries no dock fallback outside a section shell', () => {
    wrap(
      <SlidePanel open onClose={vi.fn()} title="Sample panel">
        <p>Panel body content</p>
      </SlidePanel>,
    );
    expect(screen.getByRole('dialog').style.getPropertyValue('--account-header-h-fallback')).toBe(
      '',
    );
  });

  it('has no axe violations when open', async () => {
    wrap(
      <SlidePanel open onClose={vi.fn()} title="Sample panel">
        <p>body</p>
      </SlidePanel>,
    );
    const results = await axe(document.body);
    expect(results.violations).toHaveLength(0);
  });
});
