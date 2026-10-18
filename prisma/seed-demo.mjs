// Fills a demo account with a realistic 14-day history for demos and screenshots.
// Usage: node prisma/seed-demo.mjs demo@example.com
// The account must already exist (sign up in the app first). Only that user's last 14 days
// of daily records are replaced; nothing else is touched. Never run it on a real user's account.
import { PrismaClient } from '@prisma/client';

const email = process.argv[2];
if (!email) {
  console.error('Usage: node prisma/seed-demo.mjs <email of the demo account>');
  process.exit(1);
}

const prisma = new PrismaClient();
const DAYS = 14;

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

function isoDay(offset) {
  const now = new Date(Date.now() + 8 * 3600_000); // Hong Kong date
  now.setUTCDate(now.getUTCDate() - offset);
  return now.toISOString().slice(0, 10);
}

const user = await prisma.user.findUnique({ where: { email } });
if (!user) {
  console.error(`No account for ${email}. Sign up in the app first, then run this again.`);
  process.exit(1);
}

const demoProfile = {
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
await prisma.profile.upsert({
  where: { userId: user.id },
  update: demoProfile,
  create: { userId: user.id, ...demoProfile },
});

const units = {
  steps: 'count', activeMinutes: 'min', sleepHours: 'h', waterMl: 'ml',
  breakfast: 'category', lunch: 'category', dinner: 'category',
  mood: 'rating', energy: 'rating', weightKg: 'kg',
};

const rows = [];
for (let i = 0; i < DAYS; i++) {
  const offset = DAYS - 1 - i; // i = 0 is the oldest day, the last one is today
  const date = new Date(`${isoDay(offset)}T00:00:00Z`);
  const values = {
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
  // Today is only half done: leave dinner, sleep and weight for the live demo.
  if (offset === 0) {
    values.steps = 4600;
    values.activeMinutes = 21;
    values.waterMl = 1000;
    delete values.dinner;
    delete values.sleepHours;
    delete values.weightKg;
  }
  for (const [type, value] of Object.entries(values))
    rows.push({ userId: user.id, date, type, value, unit: units[type], source: 'manual' });
}

const from = new Date(`${isoDay(DAYS - 1)}T00:00:00Z`);
await prisma.$transaction([
  prisma.dailyMetric.deleteMany({ where: { userId: user.id, date: { gte: from } } }),
  prisma.dailyActivity.deleteMany({ where: { userId: user.id, date: { gte: from } } }),
  prisma.dailyMetric.createMany({ data: rows }),
]);

console.log(`Demo data written for ${email}: ${DAYS} days, ${rows.length} records.`);
await prisma.$disconnect();
