import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';

import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { GroupsService } from '../groups/groups.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AI_MIN_AGE } from '../ai/ai.service.js';
import { ageOn, MIN_AGE } from './age.js';
import { UpdateProfileDto } from './users.dto.js';

/** Everything here works on the signed-in user only: the id comes from the token. */
@ApiTags('me')
@ApiBearerAuth('access-token')
@Controller('me')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FirebaseService) private readonly firebase: FirebaseService,
    @Inject(GroupsService) private readonly groups: GroupsService,
  ) {}

  @Get()
  async me(@Req() request: AuthedRequest) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: request.userId },
      include: { profile: true },
    });
    return { id: user.id, email: user.email, profile: user.profile };
  }

  @Put('profile')
  async updateProfile(
    @Req() request: AuthedRequest,
    @Body() dto: UpdateProfileDto,
  ) {
    if (dto.birthDate !== undefined) {
      const age = ageOn(dto.birthDate);
      if (age === undefined)
        throw new BadRequestException('birthDate is not a real date');
      if (age < MIN_AGE)
        throw new BadRequestException(
          `LiveWellTogether is for people aged ${MIN_AGE} and over`,
        );
      // A new date of birth under 18 ends the AI consent (SEC-02).
      if (age < AI_MIN_AGE)
        await this.prisma.aiConsent.updateMany({
          where: { userId: request.userId, withdrawnAt: null },
          data: { withdrawnAt: new Date() },
        });
    }
    const data = {
      ...dto,
      birthDate: dto.birthDate
        ? new Date(`${dto.birthDate}T00:00:00.000Z`)
        : undefined,
    };
    return this.prisma.profile.upsert({
      where: { userId: request.userId },
      update: data,
      create: { userId: request.userId, ...data },
    });
  }

  /** Privacy centre: JSON copy of everything we hold about the user. */
  @Get('export')
  async export(@Req() request: AuthedRequest) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: request.userId },
      include: {
        profile: true,
        dailyActivity: true,
        dailyMetrics: true,
        preferences: true,
        aiConsent: true,
        aiReports: true,
        aiUsage: true,
        groupMembers: { include: { group: true } },
        trustedDevices: true,
        groupCheers: { include: { group: { select: { name: true } } } },
        careInvites: true,
        careLinksA: true,
        careLinksB: true,
        careCheers: true,
      },
    });
    return {
      email: user.email,
      createdAt: user.createdAt,
      profile: user.profile,
      dailyActivity: user.dailyActivity,
      dailyMetrics: user.dailyMetrics,
      preferences: user.preferences,
      aiConsent: user.aiConsent,
      aiReports: user.aiReports,
      aiUsage: user.aiUsage,
      groups: user.groupMembers.map((m) => ({
        name: m.group.name,
        code: m.group.code,
        owner: m.group.ownerId === user.id,
        joinedAt: m.joinedAt,
        shareStreak: m.shareStreak,
      })),
      cheers: user.groupCheers.map((c) => ({ group: c.group.name, message: c.message, sentAt: c.createdAt })),
      // Family care: only your own side of each link (the other person's data is theirs).
      careInvites: user.careInvites.map((i) => ({ code: i.code, share: i.share, expiresAt: i.expiresAt })),
      careLinks: [
        ...user.careLinksA.map((l) => ({ since: l.createdAt, iShare: l.aShares })),
        ...user.careLinksB.map((l) => ({ since: l.createdAt, iShare: l.bShares })),
      ],
      careCheers: user.careCheers.map((c) => ({ message: c.message, sentAt: c.createdAt })),
      // Hashes are left out: they are security values, not information about the user.
      trustedDevices: user.trustedDevices.map((d) => ({
        platform: d.platform,
        browser: d.browser,
        operatingSystem: d.operatingSystem,
        modelName: d.modelName,
        createdAt: d.createdAt,
        expiresAt: d.expiresAt,
      })),
    };
  }

  /** Privacy centre: delete the account and all its data. */
  @Delete()
  @HttpCode(204)
  async remove(@Req() request: AuthedRequest): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: request.userId },
      include: { groupMembers: true },
    });
    // Remove the sign-in account first (DV-13). If this fails, nothing else is deleted and the
    // person can retry; once it succeeds no session can be created again.
    await this.firebase.deleteUser(user.firebaseUid).catch((error: unknown) => {
      if ((error as { code?: string }).code === 'auth/user-not-found') return;
      throw error;
    });
    // Leave every group first: the next member becomes owner, and an empty group is deleted.
    for (const membership of user.groupMembers) await this.groups.leave(user.id, membership.groupId);
    // Everything else is removed by the cascades on User (checked in privacy.integration.spec.ts).
    await this.prisma.user.delete({ where: { id: user.id } });
  }
}
