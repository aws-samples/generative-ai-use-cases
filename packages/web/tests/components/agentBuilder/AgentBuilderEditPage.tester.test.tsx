import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: { modelIds: ['test.model-1'] },
}));

vi.mock('../../../src/hooks/agentBuilder/useAgentBuilder', () => ({
  useAgentBuilder: (agentId?: string) => ({
    agent: agentId
      ? { agentId, name: 'Saved', systemPrompt: 'Be helpful' }
      : null,
    loading: false,
    error: null,
  }),
}));

vi.mock('../../../src/hooks/agentBuilder/useAgentBuilderList', () => ({
  default: () => ({ createAgent: vi.fn(), updateAgent: vi.fn() }),
}));

vi.mock('../../../src/hooks/useLeaveGuard', () => ({
  default: () => ({ leave: vi.fn(), dialog: null }),
}));

// The form reports its values once, as the real one does when it mounts
vi.mock('../../../src/components/agentBuilder/AgentForm', () => {
  const FakeAgentForm = ({
    onFormDataChange,
  }: {
    onFormDataChange?: (data: unknown) => void;
  }) => {
    useEffect(() => {
      onFormDataChange?.({
        name: '',
        description: '',
        systemPrompt: '',
        modelId: 'test.model-1',
        mcpServers: [],
        codeExecutionEnabled: false,
        webSearchEnabled: false,
        documentSearchEnabled: false,
        isPublic: false,
        tags: [],
      });
    }, [onFormDataChange]);
    return <div data-testid="agent-form" />;
  };
  return { default: FakeAgentForm };
});

vi.mock('../../../src/components/agentBuilder/AgentTester', () => ({
  default: () => <div data-testid="agent-tester" />,
}));

import AgentBuilderEditPage from '../../../src/pages/agentBuilder/AgentBuilderEditPage';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/agent-builder/new" element={<AgentBuilderEditPage />} />
        <Route
          path="/agent-builder/:agentId/edit"
          element={<AgentBuilderEditPage />}
        />
      </Routes>
    </MemoryRouter>
  );

// jsdom has no matchMedia: answer as a large or a small screen
const setScreen = (large: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: large,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );

const testerColumn = () =>
  screen.getByTestId('agent-tester').parentElement as HTMLElement;
const formColumn = () =>
  screen.getByTestId('agent-form').parentElement as HTMLElement;

describe('AgentBuilderEditPage panels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts a new agent with the form alone, and shows both on demand', () => {
    setScreen(true);
    renderAt('/agent-builder/new');

    expect(testerColumn().className).toContain('hidden');
    expect(formColumn().className).toContain('max-w-4xl');

    fireEvent.click(screen.getByText('agent_builder.both_panel'));

    expect(testerColumn().className).not.toContain('hidden');
    expect(formColumn().className).not.toContain('hidden');
    expect(formColumn().className).not.toContain('max-w-4xl');
  });

  it('starts an agent being edited with the form and the chat side by side', () => {
    setScreen(true);
    renderAt('/agent-builder/a1/edit');

    expect(testerColumn().className).not.toContain('hidden');
    expect(formColumn().className).not.toContain('hidden');

    fireEvent.click(screen.getByText('agent_builder.preview'));

    expect(formColumn().className).toContain('hidden');
    expect(testerColumn().className).not.toContain('hidden');
  });

  it('offers no side by side view on a small screen', () => {
    setScreen(false);
    renderAt('/agent-builder/a1/edit');

    expect(screen.queryByText('agent_builder.both_panel')).toBeNull();
    expect(testerColumn().className).toContain('hidden');
  });
});
