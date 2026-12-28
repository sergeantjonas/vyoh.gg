import { Test } from '@nestjs/testing';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
// `OwnerGuard` on `POST matches/sync` injects this. Only needs to resolve — the
// tests call handlers directly, so no guard runs. Guard behaviour is owned by
// owner.guard.spec.ts, its placement by conventions.spec.ts.
import { AuthService } from '../auth/auth.service';
import { AccountHistoryService } from './account-history.service';
import { AccountParamsDto } from './account-params.dto';
import { ChampionMasteryService } from './champion-mastery.service';
import { LolController } from './lol.controller';
import { LolService } from './lol.service';
import { LolAnalyticsService } from './lol-analytics.service';
import { LolChampionAnalyticsService } from './lol-champion-analytics.service';
import { MatchBaselineService } from './match-baseline.service';
import { NarrativeWindowDto } from './match-narrative.dto';
import { MatchNarrativeService } from './match-narrative.service';
import { OnThisDayService } from './on-this-day.service';

describe('LolController', () => {
  it('delegates to LolService.getMatchesForSummoner', async () => {
    const stub = vi.fn().mockResolvedValue([]);

    const moduleRef = await Test.createTestingModule({
      controllers: [LolController],
      providers: [
        { provide: LolService, useValue: { getMatchesForSummoner: stub } },
        { provide: LolAnalyticsService, useValue: {} },
        { provide: LolChampionAnalyticsService, useValue: {} },
        { provide: ChampionMasteryService, useValue: {} },
        { provide: OnThisDayService, useValue: {} },
        { provide: AccountHistoryService, useValue: {} },
        { provide: MatchBaselineService, useValue: {} },
        { provide: MatchNarrativeService, useValue: {} },
        { provide: AuthService, useValue: {} },
      ],
    }).compile();

    const controller = moduleRef.get(LolController);
    await controller.getMatches(
      { region: 'euw1', gameName: 'Vyoh', tagLine: 'EUW' } as AccountParamsDto,
      0,
      20,
    );

    expect(stub).toHaveBeenCalledWith('euw1', 'Vyoh', 'EUW', 0, 20, undefined);
  });

  it('delegates to MatchNarrativeService.getNarrativeWindow', async () => {
    const stub = vi.fn().mockResolvedValue({
      matchCount: 1,
      remakeCount: 0,
      highlightReel: { soloKills: 0, outnumberedKills: 0, survivedSingleDigitHpCount: 0 },
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [LolController],
      providers: [
        { provide: LolService, useValue: {} },
        { provide: LolAnalyticsService, useValue: {} },
        { provide: LolChampionAnalyticsService, useValue: {} },
        { provide: ChampionMasteryService, useValue: {} },
        { provide: OnThisDayService, useValue: {} },
        { provide: AccountHistoryService, useValue: {} },
        { provide: MatchBaselineService, useValue: {} },
        { provide: MatchNarrativeService, useValue: { getNarrativeWindow: stub } },
        { provide: AuthService, useValue: {} },
      ],
    }).compile();

    const controller = moduleRef.get(LolController);
    await controller.getNarrativeWindow(
      { region: 'euw1', gameName: 'Vyoh', tagLine: 'EUW' } as AccountParamsDto,
      { matchIds: ['EUW1_1', 'EUW1_2'] } as NarrativeWindowDto,
    );

    expect(stub).toHaveBeenCalledWith('euw1', 'Vyoh', 'EUW', ['EUW1_1', 'EUW1_2']);
  });
});

describe('NarrativeWindowDto', () => {
  function make(matchIds: string[]): NarrativeWindowDto {
    return Object.assign(new NarrativeWindowDto(), { matchIds });
  }

  it('accepts an empty array (zero-state response)', async () => {
    expect(await validate(make([]))).toHaveLength(0);
  });

  it('accepts well-formed Riot match IDs', async () => {
    expect(await validate(make(['EUW1_1234567890', 'NA1_99']))).toHaveLength(0);
  });

  it('rejects malformed match IDs', async () => {
    const errors = await validate(make(['not-a-match-id']));
    expect(errors.some((e) => e.property === 'matchIds')).toBe(true);
  });

  it('rejects arrays larger than the 1000 cap', async () => {
    const ids = Array.from({ length: 1001 }, (_, i) => `EUW1_${i}`);
    const errors = await validate(make(ids));
    expect(errors.some((e) => e.property === 'matchIds')).toBe(true);
  });
});

describe('AccountParamsDto', () => {
  function make(overrides: Partial<AccountParamsDto>): AccountParamsDto {
    return Object.assign(new AccountParamsDto(), {
      region: 'euw1',
      gameName: 'Vyoh',
      tagLine: 'EUW',
      ...overrides,
    });
  }

  it('passes for valid inputs', async () => {
    expect(await validate(make({}))).toHaveLength(0);
  });

  it('passes for a gameName with spaces and dots', async () => {
    expect(await validate(make({ gameName: 'twtv tifa lol' }))).toHaveLength(0);
  });

  it('rejects an unknown region', async () => {
    const errors = await validate(make({ region: 'invalid' }));
    expect(errors.some((e) => e.property === 'region')).toBe(true);
  });

  it('rejects a gameName shorter than 3 chars', async () => {
    const errors = await validate(make({ gameName: 'Ab' }));
    expect(errors.some((e) => e.property === 'gameName')).toBe(true);
  });

  it('rejects a gameName exceeding 32 chars', async () => {
    const errors = await validate(make({ gameName: 'A'.repeat(33) }));
    expect(errors.some((e) => e.property === 'gameName')).toBe(true);
  });

  it('passes for a gameName with Unicode directional isolates', async () => {
    expect(await validate(make({ gameName: '⁦Νine Tailed Fox⁩' }))).toHaveLength(0);
  });

  it('rejects a tagLine shorter than 3 chars', async () => {
    const errors = await validate(make({ tagLine: 'AB' }));
    expect(errors.some((e) => e.property === 'tagLine')).toBe(true);
  });

  it('rejects a tagLine longer than 5 chars', async () => {
    const errors = await validate(make({ tagLine: 'TOOLONG' }));
    expect(errors.some((e) => e.property === 'tagLine')).toBe(true);
  });
});
