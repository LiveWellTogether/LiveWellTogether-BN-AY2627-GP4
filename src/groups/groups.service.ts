import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { WellnessService } from '../health/wellness.service.js';

export const MAX_GROUPS_PER_USER = 5;
export const MAX_MEMBERS = 20;
/** The only messages a member can send (DV-53). The app shows the words; the API stores the key. */
export const CHEERS = ['great_job', 'keep_going', 'cheers', 'lets_walk', 'proud'] as const;
export type Cheer = (typeof CHEERS)[number];
/** Per member, per group, per 24 hours, so a group cannot be flooded. */
export const MAX_CHEERS_PER_DAY = 10;
const SHOWN_CHEERS = 10;
// No 0/O or 1/I/L, so a code read out loud or typed from a screenshot is not mistaken.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newCode(length = 6): string {
  return Array.from({ length }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
}

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Together groups. Members see each other's display name, and the check-in streak only of members
 * who chose to share it (opt-in), plus preset encouragement messages. No health records are shared.
 */
@Injectable()
export class GroupsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WellnessService) private readonly wellness: WellnessService,
  ) {}

  private async checkRoom(userId: string) {
    const count = await this.prisma.groupMember.count({ where: { userId } });
    if (count >= MAX_GROUPS_PER_USER)
      throw new BadRequestException(`You can be in up to ${MAX_GROUPS_PER_USER} groups`);
  }

  async create(userId: string, name: string, shareStreak = false) {
    await this.checkRoom(userId);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const group = await this.prisma.group.create({
          data: {
            name: name.trim(),
            code: newCode(),
            ownerId: userId,
            members: { create: { userId, shareStreak } },
          },
        });
        return this.one(userId, group.id);
      } catch (reason) {
        // Unique code clash: try another code.
        if ((reason as { code?: string }).code !== 'P2002') throw reason;
      }
    }
    throw new ConflictException('Could not create a group code, please try again');
  }

  async join(userId: string, rawCode: string, shareStreak = false) {
    const group = await this.prisma.group.findUnique({
      where: { code: normaliseCode(rawCode) },
      include: { members: { select: { userId: true } } },
    });
    if (!group) throw new NotFoundException('No group with this code');
    if (group.members.some((m) => m.userId === userId)) return this.one(userId, group.id);
    if (group.members.length >= MAX_MEMBERS)
      throw new BadRequestException(`A group can have up to ${MAX_MEMBERS} members`);
    await this.checkRoom(userId);
    await this.prisma.groupMember.create({ data: { groupId: group.id, userId, shareStreak } });
    return this.one(userId, group.id);
  }

  async leave(userId: string, groupId: string) {
    const deleted = await this.prisma.groupMember.deleteMany({ where: { groupId, userId } });
    if (!deleted.count) throw new NotFoundException();
    // Messages you sent go with you.
    await this.prisma.groupCheer.deleteMany({ where: { groupId, fromUserId: userId } });
    const left = await this.prisma.groupMember.findFirst({
      where: { groupId },
      orderBy: { joinedAt: 'asc' },
    });
    if (!left) await this.prisma.group.delete({ where: { id: groupId } });
    else
      await this.prisma.group.updateMany({
        where: { id: groupId, ownerId: userId },
        data: { ownerId: left.userId },
      });
  }

  async setShareStreak(userId: string, groupId: string, shareStreak: boolean) {
    const updated = await this.prisma.groupMember.updateMany({ where: { groupId, userId }, data: { shareStreak } });
    if (!updated.count) throw new NotFoundException();
    return this.one(userId, groupId);
  }

  async cheer(userId: string, groupId: string, message: Cheer) {
    const member = await this.prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
    if (!member) throw new NotFoundException();
    const recent = await this.prisma.groupCheer.count({
      where: { groupId, fromUserId: userId, createdAt: { gte: new Date(Date.now() - 86400_000) } },
    });
    if (recent >= MAX_CHEERS_PER_DAY) throw new HttpException({ code: 'cheerLimit' }, 429);
    await this.prisma.groupCheer.create({ data: { groupId, fromUserId: userId, message } });
    return this.one(userId, groupId);
  }

  async list(userId: string) {
    const memberships = await this.prisma.groupMember.findMany({
      where: { userId },
      orderBy: { joinedAt: 'asc' },
      select: { groupId: true },
    });
    return Promise.all(memberships.map((m) => this.one(userId, m.groupId)));
  }

  private async one(userId: string, groupId: string) {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: {
        members: {
          orderBy: { joinedAt: 'asc' },
          include: { user: { select: { profile: { select: { displayName: true } } } } },
        },
        cheers: {
          orderBy: { createdAt: 'desc' },
          take: SHOWN_CHEERS,
          include: { fromUser: { select: { profile: { select: { displayName: true } } } } },
        },
      },
    });
    if (!group || !group.members.some((m) => m.userId === userId))
      throw new NotFoundException();
    const members = await Promise.all(
      group.members.map(async (m) => {
        const isMe = m.userId === userId;
        // Streaks are shown only when the member opted in; you always see your own.
        const visible = m.shareStreak || isMe;
        const streak = visible ? await this.wellness.streak(m.userId) : null;
        return {
          // A member's id is only used to mark "you"; it is not sent to the app.
          isMe,
          displayName: m.user.profile?.displayName?.trim() || null,
          shareStreak: m.shareStreak,
          streak: streak?.current ?? null,
          checkedInToday: streak?.checkedInToday ?? null,
        };
      }),
    );
    return {
      id: group.id,
      name: group.name,
      code: group.code,
      isOwner: group.ownerId === userId,
      members: members.sort((a, b) => (b.streak ?? -1) - (a.streak ?? -1)),
      cheers: group.cheers.map((c) => ({
        fromMe: c.fromUserId === userId,
        displayName: c.fromUser.profile?.displayName?.trim() || null,
        message: c.message,
        createdAt: c.createdAt,
      })),
    };
  }
}
