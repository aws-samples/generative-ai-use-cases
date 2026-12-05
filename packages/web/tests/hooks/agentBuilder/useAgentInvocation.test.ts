import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { AgentConfiguration } from 'generative-ai-use-cases';

const { agentCore } = vi.hoisted(() => ({
  agentCore: {
    invokeAgentRuntime: vi.fn(),
    getAgentBuilderRuntime: vi.fn(),
  },
}));

vi.mock('../../../src/hooks/useAgentCore', () => ({
  useAgentCore: () => agentCore,
}));
vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: { modelIds: ['deployment-default'] },
}));

import useAgentInvocation from '../../../src/hooks/agentBuilder/useAgentInvocation';
import { agentSystemPrompt } from '../../../src/utils/agentInvocation';

const agent = {
  agentId: 'agent-1',
  name: 'Expense Assistant',
  mcpServers: ['aws-knowledge'],
  codeExecutionEnabled: true,
  webSearchEnabled: false,
} as unknown as AgentConfiguration;

describe('useAgentInvocation', () => {
  beforeEach(() => {
    agentCore.invokeAgentRuntime.mockReset();
    agentCore.getAgentBuilderRuntime.mockReset();
  });

  it('sends the agent settings to the Agent Builder runtime', () => {
    agentCore.getAgentBuilderRuntime.mockReturnValue({
      name: 'AgentBuilder',
      arn: 'arn:aws:bedrock-agentcore:us-east-1:123456789012:runtime/agent-builder',
    });
    const { result } = renderHook(() => useAgentInvocation('/agent-builder/x'));
    const file = new File(['a'], 'a.txt');

    result.current.invokeAgent({
      agent,
      sessionId: 'session-1',
      prompt: 'What is the limit for travel expenses?',
      files: [file],
      modelId: 'global.anthropic.claude-sonnet-5-5',
    });

    expect(agentCore.invokeAgentRuntime).toHaveBeenCalledWith(
      'arn:aws:bedrock-agentcore:us-east-1:123456789012:runtime/agent-builder',
      'session-1',
      'What is the limit for travel expenses?',
      'DEFAULT',
      [file],
      'current-user',
      ['aws-knowledge'],
      'agent-1',
      'global.anthropic.claude-sonnet-5-5',
      true,
      false,
      false,
      agentSystemPrompt(agent),
      'Expense Assistant',
      undefined
    );
  });

  // The same wherever the agent is asked from: its own page or another
  // conversation, whose system prompt is not the agent's
  it("runs with the agent's system prompt and marks the answer with its name", () => {
    agentCore.getAgentBuilderRuntime.mockReturnValue({ arn: 'arn' });
    const { result } = renderHook(() => useAgentInvocation('/chat'));

    result.current.invokeAgent({ agent, sessionId: 's', prompt: 'p' });

    const args = agentCore.invokeAgentRuntime.mock.calls[0];
    expect(args[12]).toContain('Agent Name: Expense Assistant');
    expect(args[13]).toBe('Expense Assistant');
  });

  it("runs on the agent's model unless another is chosen", () => {
    agentCore.getAgentBuilderRuntime.mockReturnValue({ arn: 'arn' });
    const { result } = renderHook(() => useAgentInvocation('/chat'));

    result.current.invokeAgent({
      agent: { ...agent, modelId: 'agent-model' },
      sessionId: 's',
      prompt: 'p',
    });
    result.current.invokeAgent({ agent, sessionId: 's', prompt: 'p' });

    const calls = agentCore.invokeAgentRuntime.mock.calls;
    expect(calls[0][8]).toBe('agent-model');
    expect(calls[1][8]).toBe('deployment-default');
  });

  it('turns tools off that the agent does not set', () => {
    agentCore.getAgentBuilderRuntime.mockReturnValue({ arn: 'arn' });
    const { result } = renderHook(() => useAgentInvocation('/x'));

    result.current.invokeAgent({
      agent: { agentId: 'a', name: 'n' } as unknown as AgentConfiguration,
      sessionId: 's',
      prompt: 'p',
    });

    const args = agentCore.invokeAgentRuntime.mock.calls[0];
    expect(args.slice(9, 12)).toEqual([false, false, false]);
  });

  it('fails when the deployment has no Agent Builder runtime', () => {
    agentCore.getAgentBuilderRuntime.mockReturnValue(undefined);
    const { result } = renderHook(() => useAgentInvocation('/x'));

    expect(() =>
      result.current.invokeAgent({ agent, sessionId: 's', prompt: 'p' })
    ).toThrow('No AgentBuilder runtime available');
    expect(agentCore.invokeAgentRuntime).not.toHaveBeenCalled();
  });
});
