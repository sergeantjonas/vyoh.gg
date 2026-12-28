import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/use-prefers-reduced-motion', () => ({
  usePrefersReducedMotion: vi.fn(() => false),
}));

import { usePrefersReducedMotion } from '@/lib/use-prefers-reduced-motion';
import { ChapterReveal } from './chapter-reveal';

const useReducedMotionMock = vi.mocked(usePrefersReducedMotion);

beforeEach(() => {
  useReducedMotionMock.mockReturnValue(false);
});

afterEach(() => {
  useReducedMotionMock.mockReset();
});

describe('ChapterReveal', () => {
  it('renders an m.div wrapper with initial hidden state before viewport entry', () => {
    const { container } = render(
      <ChapterReveal>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper).toBeTruthy();
    expect(wrapper?.tagName).toBe('DIV');
    // Initial state: opacity 0, translateY at the rise offset. motion sets
    // these inline via the `initial` prop, and writes 0 as 0.001 so that a
    // browser counts the element as painted.
    expect(wrapper?.style.opacity).toBe('0.001');
  });

  it('renders the end-state plainly under reduced motion (no inline opacity, no motion wrapper)', () => {
    useReducedMotionMock.mockReturnValue(true);
    const { container } = render(
      <ChapterReveal className="my-band">
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.style.opacity).toBe('');
    expect(wrapper?.className).toContain('my-band');
  });

  it('forwards className to the motion wrapper', () => {
    const { container } = render(
      <ChapterReveal className="my-class">
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.className).toContain('my-class');
  });

  it('accepts delay/duration/rise/active props without runtime errors', () => {
    expect(() =>
      render(
        <ChapterReveal delay={0.1} duration={1} rise={20} active={true}>
          <span>hello</span>
        </ChapterReveal>,
      ),
    ).not.toThrow();
  });

  it('holds at the hidden state when active=false', () => {
    const { container } = render(
      <ChapterReveal active={false}>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.style.opacity).toBe('0.001');
  });

  it('applies a blur filter at the initial state when the blur prop is set (hero-tier reveal)', () => {
    const { container } = render(
      <ChapterReveal blur={8}>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    // Motion writes the initial state inline; `filter: blur(8px)` is the
    // signature that the hero-tier entrance is active.
    expect(wrapper?.style.filter).toContain('blur(8px)');
  });

  it('omits the blur filter when the blur prop is not set (default fade+rise)', () => {
    const { container } = render(
      <ChapterReveal>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.style.filter ?? '').not.toContain('blur');
  });

  it('applies a horizontal translate at the initial state when slideX is set', () => {
    const { container } = render(
      <ChapterReveal slideX={-40}>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    // Motion writes the inline transform with translateX(-40px) when x is
    // in the initial state. The signed value selects entrance direction.
    expect(wrapper?.style.transform).toContain('translateX(-40px)');
  });

  it('applies a uniform scale at the initial state when scale is set', () => {
    const { container } = render(
      <ChapterReveal scale={0.86}>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.style.transform).toContain('scale(0.86)');
  });

  it('hints the compositor via will-change when a transform-heavy prop is set', () => {
    const { container } = render(
      <ChapterReveal slideX={20}>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.style.willChange).toContain('transform');
  });

  it('does not set will-change for the plain fade+rise entrance', () => {
    const { container } = render(
      <ChapterReveal>
        <span data-testid="content">hello</span>
      </ChapterReveal>,
    );
    const wrapper = container.querySelector("[data-testid='content']")?.parentElement;
    expect(wrapper?.style.willChange ?? '').toBe('');
  });
});
