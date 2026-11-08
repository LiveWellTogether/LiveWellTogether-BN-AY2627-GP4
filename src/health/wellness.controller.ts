import {
  Body,
  Controller,
  Get,
  Inject,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { DayQuery, PreferencesDto, SaveMetricsDto, SummaryQuery } from './wellness.dto.js';
import { WellnessService } from './wellness.service.js';

@ApiTags('health')
@ApiBearerAuth('access-token')
@Controller()
@UseGuards(JwtAuthGuard)
export class WellnessController {
  constructor(
    @Inject(WellnessService) private readonly wellness: WellnessService,
  ) {}
  @Get('health/day') day(@Req() req: AuthedRequest, @Query() query: DayQuery) {
    return this.wellness.day(req.userId, query.date);
  }
  @Put('health/metrics') save(
    @Req() req: AuthedRequest,
    @Body() dto: SaveMetricsDto,
  ) {
    return this.wellness.save(req.userId, dto);
  }
  @Get('me/streak') streak(@Req() req: AuthedRequest) {
    return this.wellness.streak(req.userId);
  }
  @Get('health/summary') summary(
    @Req() req: AuthedRequest,
    @Query() query: SummaryQuery,
  ) {
    return this.wellness.summary(req.userId, query.range);
  }
  @Get('me/preferences') preferences(@Req() req: AuthedRequest) {
    return this.wellness.preferences(req.userId);
  }
  @Put('me/preferences') savePreferences(
    @Req() req: AuthedRequest,
    @Body() dto: PreferencesDto,
  ) {
    return this.wellness.savePreferences(req.userId, dto);
  }
}
