import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { WellnessService } from '../health/wellness.service.js';
import { newCode, normaliseCode, type Cheer } from '../groups/groups.service.js';

export const MAX_CARE_LINKS = 5;
export const MAX_OPEN_INVITES = 3;
export const INVITE_HOURS = 48;
/** Per person, per link, per 24 hours. */
export const MAX_CARE_CHEERS_PER_DAY = 5;
const SHOWN_CHEERS = 10;

type LinkRow = {
  id: string;
  userAId: string;
  userBId: string;
  aShares: boolean;
  bShares: boolean;
  createdAt: Date;
};

/**
 * Family care: two people link with a one-time code and look out for each other. Each side decides
 * whether the other may see their check-in status and streak (both default to what they chose when
 * inviting or accepting). Only "checked in today", the streak and preset cheers are shared; health
 * values, weight and AI reports never are.
 */
@Injectable()
export class CareService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WellnessService) private readonly wellness: WellnessService,
  ) {}

  private linksOf(userId: string) {
    return this.prisma.careLink.findMany({
      where: { OR: [{ userAId: userId }, { userBId: userId }] },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async checkRoom(userId: string) {
    const count = await this.prisma.careLink.count({ where: { OR: [{ userAId: userId }, { userBId: userId }] } });
    if (count >= MAX_CARE_LINKS) throw new BadRequestException({ code: 'careLimit', max: MAX_CARE_LINKS });
  }

  async overview(userId: string) {
    const invites = await this.prisma.careInvite.findMany({
      where: { fromUserId: userId, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'asc' },
      select: { code: true, share: true, expiresAt: true },
    });
    const links = await Promise.all((await this.linksOf(userId)).map((link) => this.view(userId, link)));
    return { invites, links };
  }

  async invite(userId: string, share: boolean) {
    await this.checkRoom(userId);
    await this.prisma.careInvite.deleteMany({ where: { fromUserId: userId, expiresAt: { lte: new Date() } } });
    const open = await this.prisma.careInvite.count({ where: { fromUserId: userId } });
    if (open >= MAX_OPEN_INVITES) throw new BadRequestException({ code: 'inviteLimit', max: MAX_OPEN_INVITES });
    const expiresAt = new Date(Date.now() + INVITE_HOURS * 3600_000);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.careInvite.create({
          data: { code: newCode(), fromUserId: userId, share, expiresAt },
          select: { code: true, share: true, expiresAt: true },
        });
      } catch (reason) {
        if ((reason as { code?: string }).code !== 'P2002') throw reason;
      }
    }
    throw new ConflictException('Could not create a code, please try again');
  }

  async cancelInvite(userId: string, rawCode: string) {
    const deleted = await this.prisma.careInvite.deleteMany({ where: { code: normaliseCode(rawCode), fromUserId: userId } });
    if (!deleted.count) throw new NotFoundException();
  }

  async accept(userId: string, rawCode: string, share: boolean) {
    const invite = await this.prisma.careInvite.findUnique({ where: { code: normaliseCode(rawCode) } });
    if (!invite || invite.expiresAt <= new Date()) throw new NotFoundException({ code: 'inviteNotFound' });
    if (invite.fromUserId === userId) throw new BadRequestException({ code: 'ownInvite' });
    const existing = await this.prisma.careLink.findFirst({
      where: {
        OR: [
          { userAId: invite.fromUserId, userBId: userId },
          { userAId: userId, userBId: invite.fromUserId },
        ],
      },
    });
    if (existing) {
      await this.prisma.careInvite.delete({ where: { code: invite.code } });
      return this.view(userId, existing);
    }
    await this.checkRoom(userId);
    await this.checkRoom(invite.fromUserId);
    // One transaction, so a code can be used only once even if two people try at the same time.
    const link = await this.prisma.$transaction(async (tx) => {
      const used = await tx.careInvite.deleteMany({ where: { code: invite.code } });
      if (!used.count) throw new NotFoundException({ code: 'inviteNotFound' });
      return tx.careLink.create({
        data: { userAId: invite.fromUserId, userBId: userId, aShares: invite.share, bShares: share },
      });
    });
    return this.view(userId, link);
  }

  private async mine(userId: string, linkId: string): Promise<LinkRow> {
    const link = await this.prisma.careLink.findUnique({ where: { id: linkId } });
    if (!link || (link.userAId !== userId && link.userBId !== userId)) throw new NotFoundException();
    return link;
  }

  async setShare(userId: string, linkId: string, share: boolean) {
    const link = await this.mine(userId, linkId);
    const updated = await this.prisma.careLink.update({
      where: { id: link.id },
      data: link.userAId === userId ? { aShares: share } : { bShares: share },
    });
    return this.view(userId, updated);
  }

  async cheer(userId: string, linkId: string, message: Cheer) {
    const link = await this.mine(userId, linkId);
    const recent = await this.prisma.careCheer.count({
      where: { linkId: link.id, fromUserId: userId, createdAt: { gte: new Date(Date.now() - 86400_000) } },
    });
    if (recent >= MAX_CARE_CHEERS_PER_DAY) throw new HttpException({ code: 'cheerLimit' }, 429);
    await this.prisma.careCheer.create({ data: { linkId: link.id, fromUserId: userId, message } });
    return this.view(userId, link);
  }

  async remove(userId: string, linkId: string) {
    const link = await this.mine(userId, linkId);
    // Either person can end the link at any time; the cheers go with it.
    await this.prisma.careLink.delete({ where: { id: link.id } });
  }

  private async view(userId: string, link: LinkRow) {
    const iAmA = link.userAId === userId;
    const partnerId = iAmA ? link.userBId : link.userAId;
    const partnerShares = iAmA ? link.bShares : link.aShares;
    const [partner, streak, cheers] = await Promise.all([
      this.prisma.profile.findUnique({ where: { userId: partnerId }, select: { displayName: true } }),
      partnerShares ? this.wellness.streak(partnerId) : Promise.resolve(null),
      this.prisma.careCheer.findMany({
        where: { linkId: link.id },
        orderBy: { createdAt: 'desc' },
        take: SHOWN_CHEERS,
        select: { fromUserId: true, message: true, createdAt: true },
      }),
    ]);
    return {
      id: link.id,
      since: link.createdAt,
      iShare: iAmA ? link.aShares : link.bShares,
      partner: {
        // The partner's account id and email are never sent to the app.
        displayName: partner?.displayName?.trim() || null,
        shares: partnerShares,
        checkedInToday: streak?.checkedInToday ?? null,
        streak: streak?.current ?? null,
      },
      cheers: cheers.map((c) => ({ fromMe: c.fromUserId === userId, message: c.message, createdAt: c.createdAt })),
    };
  }
}
