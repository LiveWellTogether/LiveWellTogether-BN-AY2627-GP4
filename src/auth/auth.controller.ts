import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { AuthService } from './auth.service.js';
import { authLanguage } from './auth-errors.js';
import {
  ForgotPasswordDto,
  LogoutDto,
  RefreshDto,
  SessionDto,
  VerifyCodeDto,
} from './auth.dto.js';
import { JwtAuthGuard, type AuthedRequest } from './jwt-auth.guard.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /** Firebase ID token in, tokens out (or a 2FA challenge for a new device). */
  @Post('session')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  session(
    @Body() dto: SessionDto,
    @Req() request: AuthedRequest,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.auth.startSession(
      dto.idToken,
      dto.deviceId,
      dto.platform,
      request.headers['user-agent'],
      dto.nativeOS,
      dto.modelName,
      authLanguage(acceptLanguage),
    );
  }

  @Post('2fa/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verify(
    @Body() dto: VerifyCodeDto,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.auth.verifyCode(
      dto.challengeId,
      dto.code,
      authLanguage(acceptLanguage),
    );
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  refresh(
    @Body() dto: RefreshDto,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.auth.refresh(
      dto.refreshToken,
      dto.deviceId,
      authLanguage(acceptLanguage),
    );
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Body() dto: LogoutDto): Promise<void> {
    await this.auth.logout(dto.refreshToken);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard)
  async logoutAll(@Req() request: AuthedRequest): Promise<void> {
    await this.auth.revokeAll(request.userId);
  }

  @Get('devices')
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard)
  devices(@Req() request: AuthedRequest) {
    return this.auth.listDevices(
      request.userId,
      request.deviceIdHash,
      request.headers['user-agent'],
    );
  }

  @Delete('devices/:id')
  @HttpCode(204)
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard)
  async removeDevice(
    @Req() request: AuthedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.auth.removeDevice(request.userId, id);
  }

  /** Always answers 204, whether or not the email has an account. */
  @Post('forgot-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgot(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.auth.forgotPassword(dto.email);
  }
}
