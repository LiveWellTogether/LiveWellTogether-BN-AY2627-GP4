import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { AI_LANGUAGES, type AiLanguage } from './ai.constants.js';
import { AiService } from './ai.service.js';

export class ConsentDto {
  @IsString()
  @Length(1, 40)
  version!: string;
}
export class CreateReportDto {
  @IsIn(AI_LANGUAGES)
  language!: AiLanguage;

  /** The user agreed to a report from fewer than 7 recorded days. */
  @IsOptional()
  @IsBoolean()
  confirmFewDays?: boolean;
}

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(@Inject(AiService) private readonly ai: AiService) {}

  @Get('status') status(@Req() req: AuthedRequest) {
    return this.ai.status(req.userId);
  }

  @Post('consent')
  @HttpCode(200)
  consent(@Req() req: AuthedRequest, @Body() dto: ConsentDto) {
    return this.ai.giveConsent(req.userId, dto.version);
  }

  @Delete('consent')
  @HttpCode(204)
  async withdraw(@Req() req: AuthedRequest) {
    await this.ai.withdrawConsent(req.userId);
  }

  // Tighter limit on the call that costs money (DV-40), on top of the monthly quota.
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('reports')
  createReport(@Req() req: AuthedRequest, @Body() dto: CreateReportDto) {
    return this.ai.createReport(req.userId, dto.language, dto.confirmFewDays);
  }

  @Get('reports') list(@Req() req: AuthedRequest) {
    return this.ai.list(req.userId);
  }

  @Get('reports/:id') get(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.get(req.userId, id);
  }
}
