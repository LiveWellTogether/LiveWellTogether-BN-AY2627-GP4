import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type ChatMessage = { role: 'system' | 'user'; content: string };
export type ChatResult = { content: string; inputTokens: number; outputTokens: number };

/** A DeepSeek answer we should not retry (for example a wrong key or no balance). */
export class DeepSeekError extends Error {
  constructor(readonly status: number) {
    super(`DeepSeek answered ${status}`);
  }
}

const TIMEOUT_MS = 20_000;

/** Cost in US$ at the peak-hour price of deepseek-flash, so the budget check errs on the safe side. */
export function costUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens * 0.3 + outputTokens * 1.2) / 1_000_000;
}

/**
 * Talks to the DeepSeek API (OpenAI-style chat completions, JSON output).
 * The key comes from DEEPSEEK_API_KEY and is never logged or sent to the app.
 */
@Injectable()
export class DeepSeekClient {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  get configured(): boolean {
    return !!this.config.get<string>('DEEPSEEK_API_KEY');
  }

  async chat(messages: ChatMessage[], maxTokens = 1600): Promise<ChatResult> {
    const key = this.config.get<string>('DEEPSEEK_API_KEY');
    if (!key) throw new DeepSeekError(0);
    const base = this.config.get<string>('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com';
    const body = JSON.stringify({
      model: this.config.get<string>('DEEPSEEK_MODEL') ?? 'deepseek-flash',
      messages,
      response_format: { type: 'json_object' },
      max_tokens: maxTokens,
      temperature: 0.7,
      stream: false,
    });
    let lastError: unknown;
    // One retry, only for busy or server errors. A time-out is not retried: the user is waiting.
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = new DeepSeekError(response.status);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        continue;
      }
      if (!response.ok) throw new DeepSeekError(response.status);
      const data = (await response.json()) as {
        choices?: { message?: { content?: unknown } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new DeepSeekError(response.status);
      return {
        content,
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      };
    }
    throw lastError;
  }
}
