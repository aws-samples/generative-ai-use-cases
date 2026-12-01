import { describe, expect, it } from 'vitest';
import { isResearchAgentModel } from '../../src/utils/researchAgentModels';

describe('isResearchAgentModel', () => {
  it.each([
    'jp.anthropic.claude-haiku-5-5',
    'global.anthropic.claude-opus-5-5',
    'us.anthropic.claude-sonnet-5',
    'global.anthropic.claude-fable-5-2',
    'global.anthropic.claude-sonnet-4-6',
    'us.anthropic.claude-opus-4-1-20250805-v1:0',
    'anthropic.claude-haiku-4-5-20251001-v1:0',
  ])('takes Claude 4 and later: %s', (id) => {
    expect(isResearchAgentModel(id)).toBe(true);
  });

  it.each([
    'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
    'anthropic.claude-3-haiku-20240307-v1:0',
    'amazon.nova-pro-v1:0',
    'jp.amazon.nova-2-lite-v1:0',
    'us.meta.llama3-2-90b-instruct-v1:0',
  ])('leaves out older Claude and other models: %s', (id) => {
    expect(isResearchAgentModel(id)).toBe(false);
  });
});
