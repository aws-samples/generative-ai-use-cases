import { describe, expect, it } from 'vitest';
import { modelMetadata } from '@generative-ai-use-cases/common';
import { contextUsage } from '../../src/utils/contextUsage';

const answer = (usage: {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens?: number;
  cacheWriteInputTokens?: number;
}) => ({
  role: 'assistant',
  metadata: { usage: { totalTokens: 0, ...usage } },
});

describe('contextUsage (#1314)', () => {
  it('reads the newest request, not the sum, after the output is continued or retried', () => {
    const usage = contextUsage(
      [
        { role: 'user' },
        {
          role: 'assistant',
          metadata: {
            usage: {
              inputTokens: 832_000,
              outputTokens: 40_000,
              totalTokens: 872_000,
            },
            latestUsage: {
              inputTokens: 432_000,
              outputTokens: 8_000,
              totalTokens: 440_000,
            },
          },
        },
      ],
      1_000_000
    );
    expect(usage).toMatchObject({ usedTokens: 440_000, level: 'normal' });
  });

  it('counts the last input, cached tokens and the answer against the limit', () => {
    const usage = contextUsage(
      [
        { role: 'user' },
        answer({ inputTokens: 10_000, outputTokens: 5_000 }),
        { role: 'user' },
        answer({
          inputTokens: 20_000,
          outputTokens: 10_000,
          cacheReadInputTokens: 100_000,
          cacheWriteInputTokens: 10_000,
        }),
      ],
      200_000
    );
    expect(usage).toMatchObject({
      usedTokens: 140_000,
      contextWindow: 200_000,
      level: 'normal',
    });
    expect(usage!.remaining).toBeCloseTo(0.3);
  });

  it.each([
    [160_000, 'warning'],
    [180_000, 'critical'],
    [250_000, 'critical'],
  ] as const)('is %s tokens of 200K -> %s', (inputTokens, level) => {
    const usage = contextUsage(
      [answer({ inputTokens, outputTokens: 0 })],
      200_000
    );
    expect(usage?.level).toBe(level);
    expect(usage!.remaining).toBeGreaterThanOrEqual(0);
  });

  it('is unknown without a limit or without any usage yet', () => {
    expect(
      contextUsage([answer({ inputTokens: 1, outputTokens: 1 })], undefined)
    ).toBeNull();
    expect(contextUsage([{ role: 'user' }], 200_000)).toBeNull();
  });

  it('knows the limits of the current Claude models', () => {
    expect(modelMetadata['jp.anthropic.claude-haiku-5-5'].contextWindow).toBe(
      1_000_000
    );
    expect(
      modelMetadata['global.anthropic.claude-sonnet-5-5'].contextWindow
    ).toBe(1_000_000);
  });
});
