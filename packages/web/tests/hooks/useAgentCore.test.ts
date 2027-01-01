import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const { postMessage } = vi.hoisted(() => ({
  postMessage: vi.fn(async () => {}),
}));

vi.mock('../../src/hooks/useChat', () => ({
  default: () => ({
    getModelId: () => 'conversation-model',
    getCurrentSystemContext: () => 'You are kind.',
    rawMessages: [
      { role: 'system', content: 'You are kind.' },
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
      { role: 'assistant', content: ' ' },
    ],
  }),
}));
vi.mock('../../src/hooks/useAgentCoreApi', () => ({
  default: () => ({ postMessage, loading: false }),
}));
vi.mock('../../src/hooks/useModel', () => ({
  findModelByModelId: (modelId: string) => ({ type: 'bedrock', modelId }),
}));

import { useAgentCore } from '../../src/hooks/useAgentCore';

describe('useAgentCore invokeAgentRuntime', () => {
  beforeEach(() => postMessage.mockClear());

  it('sends the message with the settings it is given', async () => {
    const { result } = renderHook(() => useAgentCore('/agent'));
    const file = new File(['a'], 'a.txt');
    await result.current.invokeAgentRuntime({
      agentRuntimeArn: 'arn',
      sessionId: 's1',
      prompt: 'What is the limit?',
      files: [file],
      userId: 'current-user',
      mcpServers: ['time'],
      agentId: 'agent-1',
      modelId: 'agent-model',
      codeExecutionEnabled: true,
      webSearchEnabled: false,
    });

    expect(postMessage).toHaveBeenCalledWith({
      agentRuntimeArn: 'arn',
      sessionId: 's1',
      qualifier: 'DEFAULT',
      system_prompt: 'You are kind.',
      prompt: 'What is the limit?',
      // Without the system prompt and the empty answer
      previousMessages: [
        expect.objectContaining({ role: 'user', content: 'Hi' }),
        expect.objectContaining({ role: 'assistant', content: 'Hello' }),
      ],
      model: { type: 'bedrock', modelId: 'agent-model' },
      files: [file],
      userId: 'current-user',
      mcpServers: ['time'],
      agentId: 'agent-1',
      codeExecutionEnabled: true,
      webSearchEnabled: false,
    });
  });

  it("runs on the conversation's model when none is given", async () => {
    const { result } = renderHook(() => useAgentCore('/agent'));
    await result.current.invokeAgentRuntime({
      agentRuntimeArn: 'arn',
      sessionId: 's1',
      prompt: 'Hi',
    });
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        qualifier: 'DEFAULT',
        model: { type: 'bedrock', modelId: 'conversation-model' },
      })
    );
  });
});

describe('useAgentCore reasoning', () => {
  beforeEach(() => postMessage.mockClear());

  it('sends the "think deeply" setting with the model', async () => {
    const { result } = renderHook(() => useAgentCore('/agent'));
    const modelParameters = {
      reasoningConfig: {
        type: 'adaptive' as const,
        budgetTokens: 4096,
        effort: 'low' as const,
      },
    };
    await result.current.invokeAgentRuntime({
      agentRuntimeArn: 'arn',
      sessionId: 's1',
      prompt: 'Hi',
      modelParameters,
    });
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        model: {
          type: 'bedrock',
          modelId: 'conversation-model',
          modelParameters,
        },
      })
    );
  });
});
