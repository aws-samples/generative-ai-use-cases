import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const { list, invokeAgent, getAgent } = vi.hoisted(() => ({
  list: vi.fn(),
  invokeAgent: vi.fn(async () => {}),
  getAgent: vi.fn(),
}));

const summary = {
  agentId: 'agent-1',
  name: 'Expense Assistant',
  description: 'Answers questions about the expense rules',
};
const full = { ...summary, systemPrompt: 'You answer about expenses.' };
const other = { agentId: 'agent-2', name: 'Translator', modelId: 'model-b' };
const deleted = {
  agentId: 'agent-3',
  name: 'Deleted Agent',
  status: 'deleted',
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../src/hooks/agentBuilder/useAgentBuilderList', () => ({
  default: list,
}));
vi.mock('../../../src/hooks/agentBuilder/useAgentInvocation', () => ({
  default: () => ({ invokeAgent }),
}));
vi.mock('../../../src/hooks/agentBuilder/useAgentBuilderApi', () => ({
  default: () => ({ getAgent }),
}));
vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: {
    modelIds: ['deployment-default'],
    modelDisplayName: (id: string) => `name of ${id}`,
  },
}));

const load = async (enabled: boolean) => {
  vi.stubEnv(
    'VITE_APP_AGENT_CORE_AGENT_BUILDER_ENABLED',
    enabled ? 'true' : 'false'
  );
  vi.resetModules();
  const useAskAgent = (
    await import('../../../src/hooks/agentBuilder/useAskAgent')
  ).default;
  return renderHook(({ id }) => useAskAgent(id), {
    initialProps: { id: '/chat' },
  });
};

describe('useAskAgent', () => {
  beforeEach(() => {
    list.mockReset().mockReturnValue({
      myAgents: [summary],
      favoriteAgents: [summary, other, deleted],
      publicAgents: [],
    });
    invokeAgent.mockClear();
    getAgent.mockReset().mockResolvedValue(full);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('offers and loads nothing when Agent Builder is off', async () => {
    const { result } = await load(false);
    expect(result.current.mention).toBeUndefined();
    expect(list).toHaveBeenCalledWith({ enabled: false });
  });

  it('offers each agent once, with every list it is in', async () => {
    const { result } = await load(true);
    expect(result.current.mention!.candidates).toEqual([
      {
        id: 'agent-1',
        label: 'Expense Assistant',
        description: 'Answers questions about the expense rules',
        tags: ['agent_builder.my_agents', 'agent_builder.favorites'],
      },
      {
        id: 'agent-2',
        label: 'Translator',
        description: undefined,
        tags: ['agent_builder.favorites'],
      },
    ]);
  });

  it('sends the message, as it is, to the full definition of the chosen agent', async () => {
    const { result } = await load(true);
    act(() => result.current.mention!.onSelect({ id: 'agent-1', label: '' }));
    expect(result.current.asking).toBe(true);
    expect(result.current.mention!.selected?.label).toBe('Expense Assistant');

    const file = new File(['a'], 'a.txt');
    await act(() => result.current.ask('What is the limit?', [file]));

    expect(getAgent).toHaveBeenCalledWith('agent-1');
    expect(invokeAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: full,
        prompt: 'What is the limit?',
        files: [file],
        // The chat's other answers are marked as theirs for the agent
        sharedConversation: true,
      })
    );
  });

  it('keeps asking the chosen agent until it is cleared', async () => {
    const { result } = await load(true);
    act(() => result.current.mention!.onSelect({ id: 'agent-1', label: '' }));

    await act(() => result.current.ask('First'));
    await act(() => result.current.ask('And then?'));
    expect(result.current.asking).toBe(true);
    expect(invokeAgent).toHaveBeenCalledTimes(2);
    // In one session, so the agent's runtime keeps the conversation
    const [first, second] = invokeAgent.mock.calls.map(
      (call) => (call as unknown as [{ sessionId: string }])[0].sessionId
    );
    expect(second).toBe(first);

    act(() => result.current.mention!.onSelect(null));
    expect(result.current.asking).toBe(false);
  });

  it('starts another conversation without an agent, in a new session', async () => {
    const { result, rerender } = await load(true);
    act(() => result.current.mention!.onSelect({ id: 'agent-1', label: '' }));
    await act(() => result.current.ask('First'));

    rerender({ id: '/chat/other' });
    expect(result.current.asking).toBe(false);

    act(() => result.current.mention!.onSelect({ id: 'agent-1', label: '' }));
    await act(() => result.current.ask('Hello'));
    const sessions = invokeAgent.mock.calls.map(
      (call) => (call as unknown as [{ sessionId: string }])[0].sessionId
    );
    expect(sessions[1]).not.toBe(sessions[0]);
  });

  it('keeps the agent chosen when it cannot be loaded', async () => {
    getAgent.mockRejectedValue(new Error('Agent not found'));
    const { result } = await load(true);
    act(() => result.current.mention!.onSelect({ id: 'agent-1', label: '' }));

    await expect(
      act(() => result.current.ask('What is the limit?'))
    ).rejects.toThrow('Agent not found');
    expect(invokeAgent).not.toHaveBeenCalled();
    expect(result.current.asking).toBe(true);
  });

  it('shows the model the chosen agent answers with', async () => {
    const { result } = await load(true);
    act(() => result.current.mention!.onSelect({ id: 'agent-2', label: '' }));
    expect(result.current.mention!.selected).toEqual({
      label: 'Translator',
      model: 'name of model-b',
    });
    // An agent saved without a model runs on the deployment's first one
    act(() => result.current.mention!.onSelect({ id: 'agent-1', label: '' }));
    expect(result.current.mention!.selected?.model).toBe(
      'name of deployment-default'
    );
  });

  it('does not offer a favorite that was deleted', async () => {
    const { result } = await load(true);
    expect(result.current.mention!.candidates.map((c) => c.id)).not.toContain(
      'agent-3'
    );
  });
});
