import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';

export type AuthedRequest = Request & { userId: string; deviceIdHash: string };

/** Lets a request through only with a valid access token. The user id comes from the token, never from the request body. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new UnauthorizedException();
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; sid?: string }>(
        token,
      );
      if (!payload.sid || !payload.sub) throw new UnauthorizedException();
      const session = await this.prisma.refreshToken.findUnique({
        where: { id: payload.sid },
      });
      if (
        !session ||
        session.userId !== payload.sub ||
        session.revokedAt ||
        session.expiresAt <= new Date()
      ) {
        throw new UnauthorizedException();
      }
      request.userId = payload.sub;
      request.deviceIdHash = session.deviceIdHash;
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
