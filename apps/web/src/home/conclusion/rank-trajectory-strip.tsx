import { SectionTitle } from '@/components/ui/section-title';
import { Sparkline } from '@/components/ui/sparkline';
import { SHADOW_BODY, SHADOW_LABEL } from '@/home/recap/chapter-shadows';
import { usePrimaryAccount } from '@/home/use-primary-account';
import { useRankHistory } from '@/lol/profile/use-rank-history';
import type { RankHistoryPoint } from '@vyoh/shared';
import { formatRank, normalizeLp } from '@vyoh/shared/lol/rank-history';

interface Trajectory {
  series: number[];
  firstPoint: RankHistoryPoint;
  lastPoint: RankHistoryPoint;
}

function buildTrajectory(points: RankHistoryPoint[]): Trajectory | null {
  if (points.length < 2) return null;
  const sorted = [...points].sort(
    (a, b) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime(),
  );
  const series = sorted.map((p) => normalizeLp(p.tier, p.rank, p.leaguePoints));
  const firstPoint = sorted[0];
  const lastPoint = sorted[sorted.length - 1];
  if (!firstPoint || !lastPoint) return null;
  return { series, firstPoint, lastPoint };
}

function formatDelta(start: number, end: number): string {
  const delta = end - start;
  if (delta === 0) return '±0 LP';
  return `${delta > 0 ? '+' : ''}${delta} LP`;
}

/**
 * Conclusion rank trajectory — 30-day solo queue LP arc for the primary
 * owner account. Reuses the existing `/lol/.../rank/history` endpoint
 * rather than introducing a home-scoped wrapper; identity is single-owner
 * so the per-account endpoint already returns only the data we want.
 * Hidden when the primary account has fewer than 2 solo snapshots in the
 * window (unranked / not enough history to draw a line). Lives in the
 * "shape" section as the 30-day beat between the rolling rhythm samples
 * and the 24h today strip.
 */
export function RankTrajectoryStrip() {
  const { account } = usePrimaryAccount();
  const query = useRankHistory(account, '30d');
  const trajectory = query.data ? buildTrajectory(query.data.solo) : null;

  if (!account || !trajectory) return null;

  const startLp = trajectory.series[0];
  const endLp = trajectory.series[trajectory.series.length - 1];
  if (startLp === undefined || endLp === undefined) return null;

  const deltaString = formatDelta(startLp, endLp);
  const startRank = formatRank(
    trajectory.firstPoint.tier,
    trajectory.firstPoint.rank,
    trajectory.firstPoint.leaguePoints,
  );
  const endRank = formatRank(
    trajectory.lastPoint.tier,
    trajectory.lastPoint.rank,
    trajectory.lastPoint.leaguePoints,
  );

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-col items-center gap-1 text-center">
        <SectionTitle style={{ textShadow: SHADOW_LABEL }}>Trajectory</SectionTitle>
        <p className="text-sm text-foreground/65" style={{ textShadow: SHADOW_LABEL }}>
          Solo queue · last 30 days ·{' '}
          <span
            className="font-medium tabular-nums text-foreground/85"
            style={{ textShadow: SHADOW_BODY }}
          >
            {deltaString}
          </span>
        </p>
      </header>
      <div className="flex items-center gap-4">
        <div className="flex flex-col gap-0.5">
          <span
            className="text-[10px] uppercase tracking-[0.2em] text-foreground/70"
            style={{ textShadow: SHADOW_LABEL }}
          >
            From
          </span>
          <span
            className="text-sm font-medium tabular-nums text-foreground/85"
            style={{ textShadow: SHADOW_BODY }}
          >
            {startRank}
          </span>
        </div>
        <Sparkline
          data={trajectory.series}
          width={400}
          height={48}
          strokeWidth={1.5}
          className="h-12 flex-1"
          aria-label="30-day solo queue LP trajectory"
        />
        <div className="flex flex-col items-end gap-0.5">
          <span
            className="text-[10px] uppercase tracking-[0.2em] text-foreground/70"
            style={{ textShadow: SHADOW_LABEL }}
          >
            To
          </span>
          <span
            className="text-sm font-semibold tabular-nums text-foreground"
            style={{ textShadow: SHADOW_BODY }}
          >
            {endRank}
          </span>
        </div>
      </div>
    </section>
  );
}
