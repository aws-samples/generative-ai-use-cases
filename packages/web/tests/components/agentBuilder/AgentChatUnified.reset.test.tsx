import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: {
    modelIds: ['test.model-1'],
    modelDisplayName: (id: string) => id,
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

// The conversation's system prompt, as the chat store keeps it: clearing the
// conversation puts the default one back, as useChat does
const chat = vi.hoisted(() => ({ systemContext: '' }));
vi.mock('../../../src/hooks/agentBuilder/useAgentInvocation', () => ({
  default: () => ({
    messages: [],
    isEmpty: true,
    clear: () => {
      chat.systemContext = 'default system prompt';
    },
    loading: false,
    writing: false,
    stop: vi.fn(),
    invokeAgent: vi.fn(),
    updateSystemContext: (systemContext: string) => {
      chat.systemContext = systemContext;
    },
    getModelId: () => 'test.model-1',
    setModelId: vi.fn(),
  }),
}));

// The input box is reduced to its reset button
vi.mock('../../../src/components/InputChatContent', () => ({
  default: ({ onReset }: { onReset: () => void }) => (
    <button onClick={onReset} data-testid="reset" />
  ),
}));

import AgentChatUnified from '../../../src/components/agentBuilder/AgentChatUnified';
import { agentSystemPrompt } from '../../../src/utils/agentInvocation';
import { AgentConfiguration } from 'generative-ai-use-cases';

const agent = {
  agentId: 'a1',
  name: 'Translator',
  description: 'Translates Japanese into English',
  systemPrompt: 'Translate the text into English.',
  modelId: 'test.model-1',
  mcpServers: [],
} as unknown as AgentConfiguration;

describe('AgentChatUnified', () => {
  it("keeps the agent's system prompt when the chat is started over", () => {
    render(
      <MemoryRouter initialEntries={['/agent-builder/a1']}>
        <AgentChatUnified agent={agent} />
      </MemoryRouter>
    );
    expect(chat.systemContext).toBe(agentSystemPrompt(agent));

    fireEvent.click(screen.getByTestId('reset'));

    expect(chat.systemContext).toBe(agentSystemPrompt(agent));
  });
});
