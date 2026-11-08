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
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { CHEERS, GroupsService, type Cheer } from './groups.service.js';

export class CreateGroupDto {
  @IsString()
  @Length(1, 40)
  @Matches(/\S/)
  name!: string;

  /** Show my check-in streak to this group (opt-in). */
  @IsOptional()
  @IsBoolean()
  shareStreak?: boolean;
}
export class JoinGroupDto {
  @IsString()
  @Length(4, 12)
  code!: string;

  @IsOptional()
  @IsBoolean()
  shareStreak?: boolean;
}
export class ShareStreakDto {
  @IsBoolean()
  shareStreak!: boolean;
}
export class CheerDto {
  @IsIn(CHEERS)
  message!: Cheer;
}

@ApiTags('groups')
@ApiBearerAuth('access-token')
@Controller('groups')
@UseGuards(JwtAuthGuard)
export class GroupsController {
  constructor(@Inject(GroupsService) private readonly groups: GroupsService) {}

  @Get() list(@Req() req: AuthedRequest) {
    return this.groups.list(req.userId);
  }

  @Post() create(@Req() req: AuthedRequest, @Body() dto: CreateGroupDto) {
    return this.groups.create(req.userId, dto.name, dto.shareStreak);
  }

  // Tighter limit so group codes cannot be guessed by trying many.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('join')
  @HttpCode(200)
  join(@Req() req: AuthedRequest, @Body() dto: JoinGroupDto) {
    return this.groups.join(req.userId, dto.code, dto.shareStreak);
  }

  @Put(':id/members/me')
  share(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ShareStreakDto) {
    return this.groups.setShareStreak(req.userId, id, dto.shareStreak);
  }

  // Preset messages only (DV-53); also limited to 10 a day per group in the service.
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post(':id/cheers')
  @HttpCode(200)
  cheer(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CheerDto) {
    return this.groups.cheer(req.userId, id, dto.message);
  }

  @Delete(':id/members/me')
  @HttpCode(204)
  async leave(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.groups.leave(req.userId, id);
  }
}
