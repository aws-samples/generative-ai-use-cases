import { Metadata } from 'generative-ai-use-cases';

// How much of the model's input limit (context window) a conversation uses (#1314)

// Below these shares of the limit left, the gauge warns the user
export const CONTEXT_WARNING_REMAINING = 0.2;
export const CONTEXT_CRITICAL_REMAINING = 0.1;

export type ContextLevel = 'normal' | 'warning' | 'critical';

export type ContextUsage = {
  // Tokens the next request starts from: the last request's input, including
  // cached tokens, and the answer, which is sent back with the next message
  usedTokens: number;
  contextWindow: number;
  // Share of the limit left, from 0 to 1
  remaining: number;
  level: ContextLevel;
};

type MessageWithUsage = {
  role: string;
  metadata?: Metadata;
};

export const contextUsage = (
  messages: MessageWithUsage[],
  contextWindow: number | undefined
): ContextUsage | null => {
  if (!contextWindow || contextWindow <= 0) {
    return null;
  }
  // The newest answer that reported its token usage. After the output is
  // continued or retried, `usage` is the sum of the requests, so read the
  // newest request alone when the message has it.
  const metadata = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.metadata?.usage)?.metadata;
  const usage = metadata?.latestUsage ?? metadata?.usage;
  if (!usage) {
    return null;
  }
  const usedTokens =
    (usage.inputTokens || 0) +
    (usage.cacheReadInputTokens || 0) +
    (usage.cacheWriteInputTokens || 0) +
    (usage.outputTokens || 0);
  const remaining = Math.min(Math.max(1 - usedTokens / contextWindow, 0), 1);
  const level: ContextLevel =
    remaining <= CONTEXT_CRITICAL_REMAINING
      ? 'critical'
      : remaining <= CONTEXT_WARNING_REMAINING
        ? 'warning'
        : 'normal';
  return { usedTokens, contextWindow, remaining, level };
};
