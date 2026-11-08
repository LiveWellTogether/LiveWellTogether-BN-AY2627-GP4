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
import { IsBoolean, IsIn, IsString, Length } from 'class-validator';
import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { CHEERS, type Cheer } from '../groups/groups.service.js';
import { CareService } from './care.service.js';

export class CreateCareInviteDto {
  /** Let the person who accepts see my check-in status and streak. Asked explicitly, no default. */
  @IsBoolean()
  share!: boolean;
}
export class AcceptCareInviteDto {
  @IsString()
  @Length(4, 12)
  code!: string;

  /** Let the inviter see my check-in status and streak. Asked explicitly, no default. */
  @IsBoolean()
  share!: boolean;
}
export class CareShareDto {
  @IsBoolean()
  share!: boolean;
}
export class CareCheerDto {
  @IsIn(CHEERS)
  message!: Cheer;
}

@ApiTags('care')
@ApiBearerAuth('access-token')
@Controller('care')
@UseGuards(JwtAuthGuard)
export class CareController {
  constructor(@Inject(CareService) private readonly care: CareService) {}

  @Get() overview(@Req() req: AuthedRequest) {
    return this.care.overview(req.userId);
  }

  @Post('invites') invite(@Req() req: AuthedRequest, @Body() dto: CreateCareInviteDto) {
    return this.care.invite(req.userId, dto.share);
  }

  @Delete('invites/:code')
  @HttpCode(204)
  async cancel(@Req() req: AuthedRequest, @Param('code') code: string) {
    await this.care.cancelInvite(req.userId, code);
  }

  // Tighter limit so codes cannot be guessed by trying many.
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('accept')
  @HttpCode(200)
  accept(@Req() req: AuthedRequest, @Body() dto: AcceptCareInviteDto) {
    return this.care.accept(req.userId, dto.code, dto.share);
  }

  @Put('links/:id/share')
  share(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CareShareDto) {
    return this.care.setShare(req.userId, id, dto.share);
  }

  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('links/:id/cheers')
  @HttpCode(200)
  cheer(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CareCheerDto) {
    return this.care.cheer(req.userId, id, dto.message);
  }

  @Delete('links/:id')
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.care.remove(req.userId, id);
  }
}
