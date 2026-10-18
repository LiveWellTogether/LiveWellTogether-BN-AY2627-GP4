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
import { IsString, Length, Matches } from 'class-validator';
import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { GroupsService } from './groups.service.js';

export class CreateGroupDto {
  @IsString()
  @Length(1, 40)
  @Matches(/\S/)
  name!: string;
}
export class JoinGroupDto {
  @IsString()
  @Length(4, 12)
  code!: string;
}

@Controller('groups')
@UseGuards(JwtAuthGuard)
export class GroupsController {
  constructor(@Inject(GroupsService) private readonly groups: GroupsService) {}

  @Get() list(@Req() req: AuthedRequest) {
    return this.groups.list(req.userId);
  }

  @Post() create(@Req() req: AuthedRequest, @Body() dto: CreateGroupDto) {
    return this.groups.create(req.userId, dto.name);
  }

  // Tighter limit so group codes cannot be guessed by trying many.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('join')
  @HttpCode(200)
  join(@Req() req: AuthedRequest, @Body() dto: JoinGroupDto) {
    return this.groups.join(req.userId, dto.code);
  }

  @Delete(':id/members/me')
  @HttpCode(204)
  async leave(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.groups.leave(req.userId, id);
  }
}
