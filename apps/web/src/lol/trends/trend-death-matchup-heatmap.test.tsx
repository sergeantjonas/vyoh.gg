import { mockFetchRoutes, mockLolStaticFetch } from '@/lol/_shared/static/mock-lol-static';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { MatchSummary } from '@vyoh/shared';
import { MotionConfig } from 'motion/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TrendDeathMatchupHeatmap } from './trend-death-matchup-heatmap';

// This component tree mounts hooks that fetch (useDDragonVersion at minimum).
// None of them are what these tests assert on, so stub them rather than let
// them reach the network; test-setup.ts fails any test that does.
beforeEach(() => {
  mockFetchRoutes();
});

vi.mock('@/lol/_shared/patch/use-ddragon-version', () => ({
  useDDragonVersion: () => '16.9.1',
}));

vi.mock('@visx/group', () => ({
  Group: ({ children }: { children: React.ReactNode }) => <g>{children}</g>,
}));

vi.mock('@visx/responsive', () => ({
  ParentSize: ({
    children,
  }: {
    children: (size: { width: number; height: number }) => React.ReactNode;
  }) => <div>{children({ width: 400, height: 300 })}</div>,
}));

vi.mock('@visx/scale', () => ({
  scaleBand: () => {
    const fn = (() => 0) as unknown as {
      bandwidth: () => number;
      (input: unknown): number;
    };
    fn.bandwidth = () => 40;
    return fn;
  },
  scaleLinear: () => () => 'rgba(0,0,0,0.5)',
}));

function match(
  idx: number,
  opp: string | null,
  opts: { csAt10?: number; deathTimings?: number[] } = {},
): MatchSummary {
  return {
    matchId: `M_${idx}`,
    queueId: 420,
    champion: 'Ahri',
    kills: 0,
    deaths: opts.deathTimings?.length ?? 0,
    assists: 0,
    win: true,
    durationSec: 1800,
    playedAt: new Date(Date.UTC(2026, 0, idx + 1)).toISOString(),
    remake: false,
    teamPosition: 'MIDDLE',
    gameVersion: '16.9.1.1',
    visionScore: 0,
    damageShare: 0,
    firstBloodKill: false,
    csAt10: opts.csAt10 ?? 80,
    // See trend-death-timing.test.tsx — csAt10:0 is the empty-state knob; any
    // other value implies a timeline ran.
    hasTimeline: (opts.csAt10 ?? 80) !== 0,
    csAt15: 0,
    goldAt10: 0,
    goldAt15: 0,
    teamGoldDiffAt15: 0,
    teamGoldDiffSeries: [],
    deathTimings: opts.deathTimings ?? [],
    deathXs: [],
    deathYs: [],
    killTimings: [],
    killXs: [],
    killYs: [],
    laneOpponent: opp
      ? {
          championName: opp,
          puuid: `OPP_${idx}`,
          gameName: 'Opp',
          tagLine: 'EUW',
        }
      : null,
  };
}

function renderTile(current: MatchSummary[]) {
  // QueryClientProvider backs useChampionName() for the row labels and the
  // sr-only data table. With `mockFetchRoutes()` the static bundle never
  // resolves, so names fall back to the alias; the display-name test below
  // swaps in `mockLolStaticFetch` to exercise the mapping.
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="always">
        <TooltipPrimitive.Provider>
          <TrendDeathMatchupHeatmap current={current} />
        </TooltipPrimitive.Provider>
      </MotionConfig>
    </QueryClientProvider>,
  );
}

describe('TrendDeathMatchupHeatmap', () => {
  it('renders the empty copy when fewer than 5 projected matches', () => {
    renderTile([match(0, 'Zed'), match(1, 'Yasuo'), match(2, 'Lux')]);
    expect(
      screen.getByText(
        'Need 5+ matches with timeline data and at least 3 distinct lane opponents.',
      ),
    ).toBeTruthy();
  });

  it('renders the empty copy when fewer than 3 distinct opponents', () => {
    const matches = Array.from({ length: 6 }, (_, i) =>
      match(i, i < 3 ? 'Zed' : 'Yasuo', { deathTimings: [120] }),
    );
    renderTile(matches);
    expect(
      screen.getByText(
        'Need 5+ matches with timeline data and at least 3 distinct lane opponents.',
      ),
    ).toBeTruthy();
  });

  it('emits the hardest-matchup verdict when an opponent has 4+ deaths', () => {
    // 5 matches with 3 different opponents; Zed has 5 deaths across 2 games clustered at 5–10 min.
    const matches = [
      match(0, 'Zed', { deathTimings: [330, 360, 390] }),
      match(1, 'Zed', { deathTimings: [420, 450] }),
      match(2, 'Yasuo', { deathTimings: [60] }),
      match(3, 'Lux', { deathTimings: [60] }),
      match(4, 'Lux', { deathTimings: [60] }),
    ];
    renderTile(matches);
    expect(
      screen.getByText(
        'Hardest matchup: Zed — 5 deaths across 2 games, clustered around minutes 5–10.',
      ),
    ).toBeTruthy();
  });

  it("labels rows with the champion's display name, not the Match-V5 alias", async () => {
    mockLolStaticFetch({
      champions: [
        {
          id: 62,
          alias: 'MonkeyKing',
          name: 'Wukong',
          roles: ['fighter'],
          modernClasses: ['Fighter'],
          modernSubclasses: ['Diver'],
        },
      ],
    });
    const matches = [
      match(0, 'MonkeyKing', { deathTimings: [60] }),
      match(1, 'MonkeyKing', { deathTimings: [60] }),
      match(2, 'Yasuo', { deathTimings: [60] }),
      match(3, 'Lux', { deathTimings: [60] }),
      match(4, 'Lux', { deathTimings: [60] }),
    ];
    renderTile(matches);
    expect((await screen.findAllByText('Wukong')).length).toBeGreaterThan(0);
    expect(screen.queryByText('MonkeyKi…')).toBeNull();
  });

  it('emits the spread-evenly verdict when no opponent has 4+ deaths', () => {
    // 5 matches with 3 opponents, each row has ≤3 deaths.
    const matches = [
      match(0, 'Zed', { deathTimings: [60] }),
      match(1, 'Yasuo', { deathTimings: [60] }),
      match(2, 'Lux', { deathTimings: [60] }),
      match(3, 'Lux', { deathTimings: [60] }),
      match(4, 'Lux', { deathTimings: [60] }),
    ];
    renderTile(matches);
    expect(
      screen.getByText(
        'Deaths spread evenly across your matchups — no single opponent dominates the heatmap.',
      ),
    ).toBeTruthy();
  });
});
