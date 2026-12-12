import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// i18n: return the key itself so assertions do not depend on translations
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: {
    modelIds: ['test.model-1'],
    modelDisplayName: (modelId: string) => modelId,
  },
}));

vi.mock('../../../src/components/agentBuilder/MCPServerManager', () => ({
  default: () => <div data-testid="mcp-server-manager" />,
}));

vi.mock('../../../src/hooks/useMCPServers', () => ({
  default: () => [],
}));

vi.mock('../../../src/hooks/usePromptGeneration', () => ({
  default: () => ({
    generatedPrompt: '',
    suggestedMCPServers: [],
    suggestedBuiltInTools: [],
    isGenerating: false,
    error: undefined,
    generate: vi.fn(),
    cancel: vi.fn(),
    reset: vi.fn(),
  }),
}));

import AgentForm from '../../../src/components/agentBuilder/AgentForm';

// jsdom lays nothing out: give every textarea the scroll height of a long prompt
const LONG_PROMPT_HEIGHT = 900;

describe('AgentForm system prompt', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(function () {
        return { observe: vi.fn(), disconnect: vi.fn() };
      })
    );
    vi.spyOn(
      HTMLTextAreaElement.prototype,
      'scrollHeight',
      'get'
    ).mockReturnValue(LONG_PROMPT_HEIGHT);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('grows to the whole prompt instead of scrolling inside it', () => {
    render(
      <AgentForm
        initialData={{ systemPrompt: 'line\n'.repeat(60) }}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    const prompt = screen.getByPlaceholderText(
      'agent_builder.enter_system_prompt'
    );
    expect(prompt.style.height).toBe(`${LONG_PROMPT_HEIGHT}px`);
    expect(prompt.style.overflowY).toBe('hidden');
  });

  it('keeps the description at the usual height limit', () => {
    render(<AgentForm onSave={vi.fn()} onCancel={vi.fn()} />);

    const description = screen.getByPlaceholderText(
      'agent_builder.describe_agent'
    );
    expect(description.style.height).toBe('300px');
    expect(description.style.overflowY).toBe('auto');
  });
});
