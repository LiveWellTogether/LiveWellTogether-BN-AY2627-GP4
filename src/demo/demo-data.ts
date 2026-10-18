import type { PrismaClient } from '@prisma/client';

export const DEMO_DAYS = 14;
export const DEMO_GROUP_CODE = 'FAMSAM';

// Fixed pattern so every run gives the same, believable data (busier weekdays, lazier Sundays).
const steps = [6200, 8400, 9100, 7300, 10200, 11800, 4300, 7800, 8900, 6600, 9700, 12400, 5100, 7400];
const sleep = [7, 6.5, 7.5, 6, 7, 8, 8.5, 6.5, 7, 7.5, 6, 7, 8.5, 7];
const water = [1500, 1750, 2000, 1250, 1750, 2250, 1000, 1500, 2000, 1750, 2000, 2500, 1250, 1500];
const mood = [3, 4, 4, 3, 4, 5, 3, 3, 4, 3, 4, 5, 4, 4];
const energy = [3, 3, 4, 2, 4, 4, 3, 3, 4, 3, 4, 5, 3, 4];
const meals = [
  [2, 2, 3], [1, 2, 2], [2, 2, 2], [0, 2, 3], [2, 1, 2], [2, 2, 2], [2, 3, 3],
  [1, 2, 2], [2, 2, 2], [0, 1, 3], [2, 2, 2], [2, 2, 1], [2, 3, 2], [2, 2, 2],
];
const UNITS: Record<string, string> = {
  steps: 'count', activeMinutes: 'min', sleepHours: 'h', waterMl: 'ml',
  breakfast: 'category', lunch: 'category', dinner: 'category',
  mood: 'rating', energy: 'rating', weightKg: 'kg',
};

/** Two example friends for the Together group. They are local only and cannot sign in. */
const FRIENDS = [
  { key: 'sam', name: 'Sam', streakDays: 9, today: true },
  { key: 'mia', name: 'Mia', streakDays: 4, today: false },
];

function isoDay(offset: number, timeZone = 'Asia/Hong_Kong'): string {
  const date = new Date(Date.now() - offset * 86400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
const utc = (day: string) => new Date(`${day}T00:00:00Z`);

async function replaceDays(
  prisma: PrismaClient,
  userId: string,
  rows: { date: Date; type: string; value: number }[],
) {
  const from = utc(isoDay(DEMO_DAYS - 1));
  await prisma.$transaction([
    prisma.dailyMetric.deleteMany({ where: { userId, date: { gte: from } } }),
    prisma.dailyActivity.deleteMany({ where: { userId, date: { gte: from } } }),
    prisma.dailyMetric.createMany({
      data: rows.map((r) => ({ ...r, userId, unit: UNITS[r.type], source: 'manual' })),
    }),
  ]);
}

/**
 * Fills one account with a believable 14-day history and an example profile ("Alex"), adds two
 * example friends and a "Family" group. Today is left half done (no dinner, sleep or weight) so
 * the check-in can be shown live. Only these demo accounts' last 14 days are replaced.
 */
export async function seedDemo(prisma: PrismaClient, userId: string) {
  const profile = {
    displayName: 'Alex',
    birthDate: new Date('2001-05-14T00:00:00Z'),
    sex: 'female',
    heightCm: 165,
    weightKg: 60,
    activityPrefs: ['walking', 'outdoor'],
    weeklyFrequency: 'medium',
    mainGoal: 'stay_active',
    stepGoal: 8000,
    setupDone: true,
  };
  await prisma.profile.upsert({ where: { userId }, update: profile, create: { userId, ...profile } });

  const rows: { date: Date; type: string; value: number }[] = [];
  for (let i = 0; i < DEMO_DAYS; i++) {
    const offset = DEMO_DAYS - 1 - i; // i = 0 is the oldest day, the last one is today
    const values: Record<string, number> = {
      steps: steps[i],
      activeMinutes: Math.round(steps[i] / 220),
      sleepHours: sleep[i],
      waterMl: water[i],
      breakfast: meals[i][0],
      lunch: meals[i][1],
      dinner: meals[i][2],
      mood: mood[i],
      energy: energy[i],
      weightKg: Math.round((60.6 - i * 0.05) * 10) / 10,
    };
    if (offset === 0) {
      values.steps = 4600;
      values.activeMinutes = 21;
      values.waterMl = 1000;
      delete values.dinner;
      delete values.sleepHours;
      delete values.weightKg;
    }
    for (const [type, value] of Object.entries(values))
      rows.push({ date: utc(isoDay(offset)), type, value });
  }
  await replaceDays(prisma, userId, rows);

  const memberIds = [userId];
  for (const friend of FRIENDS) {
    const uid = `demo-friend-${friend.key}`;
    const user = await prisma.user.upsert({
      where: { firebaseUid: uid },
      update: {},
      create: { firebaseUid: uid, email: `${friend.key}.demo@example.invalid` },
    });
    await prisma.profile.upsert({
      where: { userId: user.id },
      update: { displayName: friend.name },
      create: { userId: user.id, displayName: friend.name, setupDone: true },
    });
    const start = friend.today ? 0 : 1;
    const friendRows = Array.from({ length: friend.streakDays }, (_, n) => ({
      date: utc(isoDay(start + n)),
      type: 'waterMl',
      value: 1500,
    }));
    await replaceDays(prisma, user.id, friendRows);
    memberIds.push(user.id);
  }

  const group = await prisma.group.upsert({
    where: { code: DEMO_GROUP_CODE },
    update: {},
    create: { name: 'Family', code: DEMO_GROUP_CODE, ownerId: userId },
  });
  for (const id of memberIds)
    await prisma.groupMember.upsert({
      where: { groupId_userId: { groupId: group.id, userId: id } },
      update: {},
      create: { groupId: group.id, userId: id },
    });
  return { days: DEMO_DAYS, records: rows.length };
}
