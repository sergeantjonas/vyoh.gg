import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query } from '@nestjs/common';
import type {
  HomeActivityIntensity,
  HomeChronotype,
  HomeDaySplit,
  HomeFirstPlayed,
  HomeLifetimeTotals,
  HomeSessionLengths,
  HomeToday,
  HomeWeeklyTotals,
} from '@vyoh/shared';
import { COUNT_PIPE } from '../bounded-int.pipe';
import { HomeActivityIntensityService } from './home-activity-intensity.service';
import { HomeChronotypeService } from './home-chronotype.service';
import { HomeDaySplitService } from './home-day-split.service';
import { HomeFirstPlayedService } from './home-first-played.service';
import { HomeLifetimeTotalsService } from './home-lifetime-totals.service';
import { HomeSessionLengthsService } from './home-session-lengths.service';
import { HomeTodayService } from './home-today.service';
import { HomeWeeklyTotalsService } from './home-weekly-totals.service';

@Controller('home')
export class HomeController {
  constructor(
    private readonly chronotype: HomeChronotypeService,
    private readonly weeklyTotals: HomeWeeklyTotalsService,
    private readonly firstPlayed: HomeFirstPlayedService,
    private readonly daySplit: HomeDaySplitService,
    private readonly sessionLengths: HomeSessionLengthsService,
    private readonly activityIntensity: HomeActivityIntensityService,
    private readonly lifetimeTotals: HomeLifetimeTotalsService,
    private readonly today: HomeTodayService,
  ) {}

  @Get('chronotype')
  async getChronotype(
    @Query('count', new DefaultValuePipe(500), COUNT_PIPE) count: number,
  ): Promise<HomeChronotype> {
    return this.chronotype.getChronotype(count);
  }

  @Get('weekly-totals')
  async getWeeklyTotals(): Promise<HomeWeeklyTotals> {
    return this.weeklyTotals.getWeeklyTotals();
  }

  @Get('first-played')
  async getFirstPlayed(): Promise<HomeFirstPlayed> {
    return this.firstPlayed.getFirstPlayed();
  }

  @Get('day-split')
  async getDaySplit(): Promise<HomeDaySplit> {
    return this.daySplit.getDaySplit();
  }

  @Get('session-lengths')
  async getSessionLengths(): Promise<HomeSessionLengths> {
    return this.sessionLengths.getSessionLengths();
  }

  @Get('activity-intensity')
  async getActivityIntensity(): Promise<HomeActivityIntensity> {
    return this.activityIntensity.getActivityIntensity();
  }

  @Get('lifetime-totals')
  async getLifetimeTotals(): Promise<HomeLifetimeTotals> {
    return this.lifetimeTotals.getLifetimeTotals();
  }

  @Get('today')
  async getToday(): Promise<HomeToday> {
    return this.today.getToday();
  }
}
