/** Checks the AI answer before anyone sees it. Anything unexpected is refused, not repaired. */
export type AiAnswer = { summary: string; insights: string[]; actions: string[] };

// Doses and prescriptions are outside what a wellbeing app may say (SEC-11 output checks).
const UNSAFE = [
  /\b\d+(\.\d+)?\s?(mg|mcg|µg|iu)\b/i,
  /\bprescri/i,
  /\bdosage\b/i,
  /處方/,
  /劑量/,
  /毫克/,
];

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

function three(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map((item) => text(item, max));
  if (items.length < 3 || items.slice(0, 3).some((item) => item === null)) return null;
  return items.slice(0, 3) as string[];
}

export function parseAnswer(content: string): AiAnswer | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(content) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const summary = text(data.summary, 800);
  const insights = three(data.insights, 400);
  const actions = three(data.actions, 300);
  if (!summary || !insights || !actions) return null;
  const all = [summary, ...insights, ...actions];
  if (UNSAFE.some((pattern) => all.some((item) => pattern.test(item)))) return null;
  return { summary, insights, actions };
}
