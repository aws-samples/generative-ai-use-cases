// Input token limits per model, for how much of a long document goes to the model as text
// (attachmentText.ts). One that is off only moves where a very long document is cut.
const CONTEXT_WINDOW_RULES: { pattern: RegExp; tokens: number }[] = [
  // Bedrock reports "N tokens > 1000000 maximum" for Claude Opus 5.5 and Sonnet 5.5, and
  // Haiku 5.5 took a 263K-token request (2026-11)
  {
    pattern: /anthropic\.claude-(opus|sonnet|fable|haiku)-5/,
    tokens: 1_000_000,
  },
  { pattern: /anthropic\.claude-(opus|sonnet)-4-[6-9]/, tokens: 1_000_000 },
  { pattern: /anthropic\.claude-/, tokens: 200_000 },
  { pattern: /amazon\.nova-(2-)?(lite|pro|premier)/, tokens: 300_000 },
];
const DEFAULT_CONTEXT_WINDOW = 128_000;

export const getContextWindow = (modelId: string): number =>
  CONTEXT_WINDOW_RULES.find(({ pattern }) => pattern.test(modelId))?.tokens ??
  DEFAULT_CONTEXT_WINDOW;
