import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { AgentCoreRuntimeRequest } from 'generative-ai-use-cases';

// What the conversation does, recorded
const { chat, createMessages, stream } = vi.hoisted(() => {
  const chat = {
    loading: false,
    writing: false,
    setLoading: vi.fn((v: boolean) => (chat.loading = v)),
    setWriting: vi.fn((v: boolean) => (chat.writing = v)),
    pushMessage: vi.fn(),
    popMessage: vi.fn(),
    addChunkToAssistantMessage: vi.fn(),
    createChatIfNotExist: vi.fn(async () => 'c1'),
    setPredictedTitle: vi.fn(async () => {}),
    addMessageIdsToUnrecordedMessages: vi.fn(() => []),
    replaceMessages: vi.fn(),
  };
  // The agent's answer, one event at a time, as the test releases them
  const stream = {
    events: [] as string[],
    release: () => {},
  };
  return {
    chat,
    createMessages: vi.fn(async () => ({ messages: [] })),
    stream,
  };
});

vi.mock('../../src/hooks/useChat', () => ({ default: () => chat }));
vi.mock('../../src/hooks/useChatApi', () => ({
  default: () => ({ createMessages }),
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: async () => ({
    tokens: { idToken: { toString: () => 'token' } },
  }),
}));
vi.mock('@aws-sdk/credential-provider-cognito-identity', () => ({
  fromCognitoIdentityPool: () => ({}),
}));
vi.mock('@aws-sdk/client-bedrock-agentcore', () => ({
  InvokeAgentRuntimeCommand: class {
    constructor(public input: unknown) {}
  },
  BedrockAgentCoreClient: class {
    async send(_command: unknown, options: { abortSignal: AbortSignal }) {
      const { abortSignal } = options;
      async function* answer() {
        for (const event of stream.events) {
          // Wait for the test before each event, as the network would
          await new Promise<void>((resolve) => (stream.release = resolve));
          if (abortSignal.aborted) {
            throw Object.assign(new Error('aborted'), { name: 'AbortError' });
          }
          yield new TextEncoder().encode(event + '\n');
        }
      }
      return { response: answer() };
    }
  },
}));

import useAgentCoreApi from '../../src/hooks/useAgentCoreApi';

const delta = (text: string) =>
  JSON.stringify({ event: { contentBlockDelta: { delta: { text } } } });

const request = {
  agentRuntimeArn: 'arn:aws:bedrock-agentcore:us-east-1:1:runtime/r',
  sessionId: 's1',
  prompt: 'Tell me a story',
  model: { type: 'bedrock', modelId: 'm' },
} as AgentCoreRuntimeRequest;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('useAgentCoreApi stopping an answer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chat.loading = false;
    chat.writing = false;
    stream.events = [delta('Once upon '), delta('a time'), delta(', the end')];
  });

  it('stops the answer where it is, and saves what was written', async () => {
    const { result } = renderHook(() => useAgentCoreApi('/agent'));
    let done: Promise<void> = Promise.resolve();
    await act(async () => {
      done = result.current.postMessage(request);
      await flush();
      stream.release();
      await flush();
    });
    // The answer is being written, so it can be stopped
    expect(chat.setWriting).toHaveBeenLastCalledWith(true);
    expect(chat.addChunkToAssistantMessage).toHaveBeenCalledWith(
      'Once upon ',
      undefined,
      request.model,
      undefined
    );

    await act(async () => {
      result.current.stop();
      stream.release();
      await done;
    });

    const written = chat.addChunkToAssistantMessage.mock.calls.map(
      (call) => (call as unknown as [string])[0]
    );
    expect(written).toEqual(['Once upon ']);
    expect(createMessages).toHaveBeenCalledTimes(1);
    expect(chat.writing).toBe(false);
    expect(chat.loading).toBe(false);
  });

  it('writes the whole answer when it is not stopped', async () => {
    const { result } = renderHook(() => useAgentCoreApi('/agent'));
    await act(async () => {
      const done = result.current.postMessage(request);
      for (let i = 0; i < 3; i++) {
        await flush();
        stream.release();
      }
      await done;
    });
    const written = chat.addChunkToAssistantMessage.mock.calls.map(
      (call) => (call as unknown as [string])[0]
    );
    expect(written).toEqual(['Once upon ', 'a time', ', the end']);
    expect(createMessages).toHaveBeenCalledTimes(1);
    expect(chat.writing).toBe(false);
  });

  it('does nothing when no answer is being written', () => {
    const { result } = renderHook(() => useAgentCoreApi('/agent'));
    expect(() => result.current.stop()).not.toThrow();
  });
});
