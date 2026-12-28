import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OrbMark } from './orb-mark';

function renderOrb(props: { className?: string } = {}) {
  return render(
    <MotionConfig reducedMotion="always">
      <OrbMark {...props} />
    </MotionConfig>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OrbMark', () => {
  it('serves Firefox the same entrance class as every other engine', async () => {
    // The stylesheet picks the entrance. A class chosen here would arrive after
    // hydration, and Firefox would play one entrance and then the other.
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0',
    );
    vi.resetModules();
    const { OrbMark: Fresh } = await import('./orb-mark');
    const html = renderToString(<Fresh />);
    expect(html).toContain('orb-entrance');
    expect(html).not.toContain('orb-entrance-firefox');
  });

  it('offers the orb in the widths that the pages use', () => {
    const { container } = renderOrb();
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('srcset')).toMatch(
      /orb-320\S* 320w, \S*orb-480\S* 480w, \S*orb-640\S* 640w/,
    );
    expect(img?.getAttribute('alt')).toBe('vyoh orb');
  });

  it('forwards a className onto the outer wrapper', () => {
    const { container } = renderOrb({ className: 'test-cls' });
    expect(container.querySelector('.test-cls')).not.toBeNull();
  });

  it('emits multiple aria-hidden decorative layers (halos, sparkles, embers)', () => {
    const { container } = renderOrb();
    const decorative = container.querySelectorAll("[aria-hidden='true']");
    // The component composes 3 halos + 6 sparkles + 5 embers as aria-hidden
    // layers around the mark — assert there is a non-trivial set.
    expect(decorative.length).toBeGreaterThan(8);
  });
});
