import { Body, Controller, Get, Inject, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, Matches, ValidateNested } from 'class-validator';

import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DailyEntryDto } from '../users/users.dto.js';

class UploadDailyDto {
  @IsArray()
  @ArrayMaxSize(366)
  @ValidateNested({ each: true })
  @Type(() => DailyEntryDto)
  entries!: DailyEntryDto[];
}

class RangeQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

const utcDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** Daily step summaries uploaded by the app. One row per user and day, so uploading again is safe. */
@Controller('health')
@UseGuards(JwtAuthGuard)
export class HealthController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Put('daily')
  async upload(@Req() request: AuthedRequest, @Body() dto: UploadDailyDto) {
    await this.prisma.$transaction(
      dto.entries.map((entry) =>
        this.prisma.dailyActivity.upsert({
          where: { userId_date: { userId: request.userId, date: utcDate(entry.date) } },
          update: { steps: entry.steps, distanceM: entry.distanceM, source: 'device' },
          create: { userId: request.userId, date: utcDate(entry.date), steps: entry.steps, distanceM: entry.distanceM, source: 'device' },
        }),
      ),
    );
    return { saved: dto.entries.length };
  }

  @Get('daily')
  async list(@Req() request: AuthedRequest, @Query() query: RangeQuery) {
    const rows = await this.prisma.dailyActivity.findMany({
      where: {
        userId: request.userId,
        date: { gte: query.from ? utcDate(query.from) : undefined, lte: query.to ? utcDate(query.to) : undefined },
      },
      orderBy: { date: 'asc' },
      take: 400,
    });
    return rows.map((row) => ({ date: row.date.toISOString().slice(0, 10), steps: row.steps, distanceM: row.distanceM }));
  }
}
