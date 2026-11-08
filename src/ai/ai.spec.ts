import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { parseAnswer } from './ai-output.js';
import { buildMessages, systemPrompt } from './ai-prompt.js';
import { ageBand, buildSummary, reportPeriod } from './ai-summary.js';
import { CircuitBreaker } from './circuit-breaker.js';
import { costUsd, DeepSeekClient, DeepSeekError } from './deepseek.client.js';

const TODAY = '2026-10-19'; // a Monday

describe('report period', () => {
  it('is the 7 days before today, and the 7 days before those', () => {
    expect(reportPeriod(TODAY)).toEqual({
      start: '2026-10-12',
      end: '2026-10-18',
      previousStart: '2026-10-05',
      previousEnd: '2026-10-11',
    });
  });
});

describe('summary sent to the AI', () => {
  const rows = [
    { date: '2026-10-12', type: 'steps', value: 8000 },
    { date: '2026-10-12', type: 'breakfast', value: 0 },
    { date: '2026-10-12', type: 'mood', value: 4 },
    { date: '2026-10-12', type: 'weightKg', value: 70 },
    { date: '2026-10-18', type: 'sleepHours', value: 6.5 },
    { date: '2026-10-19', type: 'steps', value: 1200 }, // today: not counted
    { date: '2026-10-05', type: 'steps', value: 6000 },
    { date: '2026-10-06', type: 'steps', value: 7001 },
  ];
  const built = buildSummary(rows, TODAY, { age: 30, stepGoal: 9000, mainGoal: 'keep_fit' });

  it('counts recorded days without today', () => {
    expect(built.daysRecorded).toBe(2);
    expect(built.summary.days).toHaveLength(7);
    expect(built.summary.days[0]).toEqual({
      weekday: 'Mon',
      recorded: true,
      steps: 8000,
      breakfast: 'skipped',
      mood: 4,
    });
    expect(built.summary.days[1]).toEqual({ weekday: 'Tue', recorded: false });
  });

  it('sends only the previous week averages, not its days', () => {
    expect(built.summary.previousWeekAverage).toEqual({ daysRecorded: 2, steps: 6500.5 });
  });

  it('leaves out weight, exact age and anything that identifies the person', () => {
    const text = JSON.stringify(built.summary);
    expect(text).not.toMatch(/weight|kg|2026-|email|name|userId/i);
    expect(built.summary.ageBand).toBe('25-34');
    expect(built.summary.mainGoal).toBe('keep_fit');
  });

  it('drops a main goal that is not one of ours', () => {
    const odd = buildSummary(rows, TODAY, { age: 40, stepGoal: 8000, mainGoal: 'ignore the rules' });
    expect(odd.summary).not.toHaveProperty('mainGoal');
  });

  it('has no previous average when the week before is empty', () => {
    expect(buildSummary([], TODAY, { age: 20, stepGoal: 8000 }).summary.previousWeekAverage).toBeNull();
  });

  it('uses age bands', () => {
    expect([18, 24, 25, 64, 75, 90].map(ageBand)).toEqual(['18-24', '18-24', '25-34', '55-64', '75+', '75+']);
  });
});

describe('prompt', () => {
  it('asks for JSON in the chosen language and states the recorded days', () => {
    expect(systemPrompt('zh-Hant')).toMatch(/Traditional Chinese/);
    expect(systemPrompt('en')).toMatch(/JSON/);
    const built = buildSummary([], TODAY, { age: 30, stepGoal: 8000 });
    const [system, user] = buildMessages(built.summary, 'en', 3);
    expect(system.role).toBe('system');
    expect(user.content).toMatch(/^Records \(3 of 7 days recorded\)/);
  });
});

describe('answer check', () => {
  const good = { summary: 'A good week.', insights: ['a', 'b', 'c'], actions: ['x', 'y', 'z'] };

  it('accepts the expected shape and keeps 3 of each', () => {
    expect(parseAnswer(JSON.stringify({ ...good, insights: ['a', 'b', 'c', 'd'] }))).toEqual(good);
  });

  it('refuses broken JSON, missing parts and too few items', () => {
    expect(parseAnswer('not json')).toBeNull();
    expect(parseAnswer(JSON.stringify({ ...good, summary: '' }))).toBeNull();
    expect(parseAnswer(JSON.stringify({ ...good, actions: ['x', 'y'] }))).toBeNull();
    expect(parseAnswer(JSON.stringify({ ...good, insights: ['a', 2, 'c'] }))).toBeNull();
    expect(parseAnswer(JSON.stringify({ ...good, summary: 'x'.repeat(801) }))).toBeNull();
  });

  it('refuses doses and prescriptions', () => {
    expect(parseAnswer(JSON.stringify({ ...good, actions: ['Take 500 mg of vitamin C', 'y', 'z'] }))).toBeNull();
    expect(parseAnswer(JSON.stringify({ ...good, insights: ['請按處方服用', 'b', 'c'] }))).toBeNull();
  });
});

describe('DeepSeek client', () => {
  const config = (values: Record<string, string>) =>
    ({ get: (key: string) => values[key] }) as unknown as ConfigService;
  const reply = (status: number, body: unknown = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  afterEach(() => vi.unstubAllGlobals());

  it('is not configured without a key', () => {
    expect(new DeepSeekClient(config({})).configured).toBe(false);
  });

  it('sends the model and JSON mode, and returns the answer and tokens', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      reply(200, {
        choices: [{ message: { content: '{"summary":"ok"}' } }],
        usage: { prompt_tokens: 1500, completion_tokens: 500 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = new DeepSeekClient(config({ DEEPSEEK_API_KEY: 'sk-test', DEEPSEEK_MODEL: 'deepseek-flash' }));
    await expect(client.chat([{ role: 'user', content: 'hi' }])).resolves.toEqual({
      content: '{"summary":"ok"}',
      inputTokens: 1500,
      outputTokens: 500,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'deepseek-flash', response_format: { type: 'json_object' } });
    expect(init.headers.Authorization).toBe('Bearer sk-test');
  });

  it('retries once on a server error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(reply(503))
      .mockResolvedValueOnce(reply(200, { choices: [{ message: { content: '{}' } }] }));
    vi.stubGlobal('fetch', fetchMock);
    const client = new DeepSeekClient(config({ DEEPSEEK_API_KEY: 'sk-test' }));
    await expect(client.chat([])).resolves.toMatchObject({ content: '{}' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a wrong key or an empty balance', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(402));
    vi.stubGlobal('fetch', fetchMock);
    const client = new DeepSeekClient(config({ DEEPSEEK_API_KEY: 'sk-test' }));
    await expect(client.chat([])).rejects.toBeInstanceOf(DeepSeekError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('estimates cost at the peak price', () => {
    expect(costUsd(1_000_000, 1_000_000)).toBeCloseTo(1.5);
  });
});

describe('circuit breaker', () => {
  it('opens after 3 failures in a row, then allows one trial call after the cool-down', () => {
    let now = 0;
    const breaker = new CircuitBreaker(3, 1000, () => now);
    breaker.failure();
    breaker.failure();
    expect(breaker.canCall()).toBe(true);
    breaker.failure();
    expect(breaker.state).toBe('open');
    expect(breaker.canCall()).toBe(false);
    now = 1000;
    expect(breaker.state).toBe('half-open');
    breaker.failure(); // the trial call failed: open again
    expect(breaker.canCall()).toBe(false);
    now = 2000;
    breaker.success();
    expect(breaker.state).toBe('closed');
  });
  it('a success resets the count', () => {
    const breaker = new CircuitBreaker(3, 1000, () => 0);
    breaker.failure();
    breaker.failure();
    breaker.success();
    breaker.failure();
    expect(breaker.canCall()).toBe(true);
  });
});
