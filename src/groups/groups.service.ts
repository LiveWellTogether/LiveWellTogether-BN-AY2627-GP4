import { randomInt } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { WellnessService } from '../health/wellness.service.js';

export const MAX_GROUPS_PER_USER = 5;
export const MAX_MEMBERS = 20;
// No 0/O or 1/I/L, so a code read out loud or typed from a screenshot is not mistaken.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newCode(length = 6): string {
  return Array.from({ length }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
}

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Together groups. Members see each other's display name and check-in streak only;
 * no health records are ever shared through a group.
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

  async create(userId: string, name: string) {
    await this.checkRoom(userId);
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const group = await this.prisma.group.create({
          data: {
            name: name.trim(),
            code: newCode(),
            ownerId: userId,
            members: { create: { userId } },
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

  async join(userId: string, rawCode: string) {
    const group = await this.prisma.group.findUnique({
      where: { code: normaliseCode(rawCode) },
      include: { members: { select: { userId: true } } },
    });
    if (!group) throw new NotFoundException('No group with this code');
    if (group.members.some((m) => m.userId === userId)) return this.one(userId, group.id);
    if (group.members.length >= MAX_MEMBERS)
      throw new BadRequestException(`A group can have up to ${MAX_MEMBERS} members`);
    await this.checkRoom(userId);
    await this.prisma.groupMember.create({ data: { groupId: group.id, userId } });
    return this.one(userId, group.id);
  }

  async leave(userId: string, groupId: string) {
    const deleted = await this.prisma.groupMember.deleteMany({ where: { groupId, userId } });
    if (!deleted.count) throw new NotFoundException();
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
      },
    });
    if (!group || !group.members.some((m) => m.userId === userId))
      throw new NotFoundException();
    const members = await Promise.all(
      group.members.map(async (m) => {
        const streak = await this.wellness.streak(m.userId);
        return {
          // A member's id is only used to mark "you"; it is not sent to the app.
          isMe: m.userId === userId,
          displayName: m.user.profile?.displayName?.trim() || null,
          streak: streak.current,
          checkedInToday: streak.checkedInToday,
        };
      }),
    );
    return {
      id: group.id,
      name: group.name,
      code: group.code,
      isOwner: group.ownerId === userId,
      members: members.sort((a, b) => b.streak - a.streak),
    };
  }
}
