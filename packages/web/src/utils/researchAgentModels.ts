// The research agent runs on the Claude Agent SDK (Claude Code), which works
// with Claude models only, from Claude 4 on. Matched by family rather than by
// name, so that newer Claude models (Opus 5.5, Haiku 5.5, Fable, ...) qualify.
export const isResearchAgentModel = (modelId: string): boolean =>
  /anthropic\.claude-/.test(modelId) &&
  !/anthropic\.claude-(3|instant|v2)/.test(modelId);
