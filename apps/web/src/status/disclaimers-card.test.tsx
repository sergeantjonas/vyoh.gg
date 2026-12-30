import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisclaimersCard } from './disclaimers-card';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...rest }: { to: string; className?: string; children: ReactNode }) => (
    <a href={to} {...rest} />
  ),
}));

let resize: () => void = () => {};
const disconnect = vi.fn();
const scrollIntoView = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(scrollIntoView);
});

afterEach(() => {
  // Unmounts before the resets below, so its disconnect is not counted in the
  // next test.
  cleanup();
  window.location.hash = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  disconnect.mockReset();
  scrollIntoView.mockReset();
});

describe('DisclaimersCard', () => {
  it("shows Riot's notice and leaves the scroll alone on a plain visit", () => {
    render(<DisclaimersCard />);
    expect(screen.getByText(/isn't endorsed by Riot Games/)).toBeTruthy();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('stays in view while the cards above it load when the link asks for it', () => {
    window.location.hash = '#disclaimers';
    render(<DisclaimersCard />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    act(() => resize());
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('does not pull the page back when it re-renders', () => {
    window.location.hash = '#disclaimers';
    const { rerender } = render(<DisclaimersCard />);
    rerender(<DisclaimersCard />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();
  });

  it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])(
    'lets go as soon as the visitor takes over with %s',
    (type) => {
      window.location.hash = '#disclaimers';
      render(<DisclaimersCard />);
      expect(disconnect).not.toHaveBeenCalled();
      window.dispatchEvent(new Event(type));
      expect(disconnect).toHaveBeenCalledTimes(1);
    },
  );

  it('lets go once the page has had time to settle, and on unmount', () => {
    window.location.hash = '#disclaimers';
    const { unmount } = render(<DisclaimersCard />);
    vi.advanceTimersByTime(5000);
    expect(disconnect).toHaveBeenCalledTimes(1);
    disconnect.mockReset();
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
