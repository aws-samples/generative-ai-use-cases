import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: {
    modelIds: ['test.model-1', 'test.model-2'],
    modelDisplayName: (id: string) => `Model ${id.slice(-1)}`,
    getModelMetadata: () => ({ flags: {} }),
  },
  findModelByModelId: () => undefined,
}));

vi.mock('../../../src/hooks/useAcceptedExtensions', () => ({
  default: () => [],
}));

vi.mock('../../../src/hooks/useFiles', () => ({
  default: () => ({ clear: vi.fn(), uploadFiles: vi.fn(), uploadedFiles: [] }),
}));

vi.mock('../../../src/hooks/agentBuilder/useAgentInvocation', () => ({
  default: () => ({
    messages: [],
    isEmpty: true,
    clear: vi.fn(),
    loading: false,
    writing: false,
    stop: vi.fn(),
    invokeAgent: vi.fn(),
    updateSystemContext: vi.fn(),
    getModelId: () => 'test.model-2',
    setModelId: vi.fn(),
  }),
}));

// What the chat gives the input box for its model picker
const input = vi.hoisted(() => ({ props: {} as Record<string, unknown> }));
vi.mock('../../../src/components/InputChatContent', () => ({
  default: (props: Record<string, unknown>) => {
    input.props = props;
    return null;
  },
}));

import AgentChatUnified from '../../../src/components/agentBuilder/AgentChatUnified';
import { AgentConfiguration } from 'generative-ai-use-cases';

const agent = {
  agentId: 'a1',
  name: 'Translator',
  systemPrompt: 'Translate the text into English.',
  modelId: 'test.model-1',
  mcpServers: [],
} as unknown as AgentConfiguration;

describe('AgentChatUnified', () => {
  it("picks the model in the input box, with the agent's own marked as the default", () => {
    render(
      <MemoryRouter initialEntries={['/agent-builder/a1']}>
        <AgentChatUnified agent={agent} />
      </MemoryRouter>
    );

    expect(input.props.modelId).toBe('test.model-2');
    expect(input.props.onModelChange).toBeTypeOf('function');
    expect(input.props.modelOptions).toEqual([
      { value: 'test.model-1', label: 'Model 1 (common.default)' },
      { value: 'test.model-2', label: 'Model 2' },
    ]);
  });
});
