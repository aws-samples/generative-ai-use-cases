import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { AgentCoreRuntimeRequest } from 'generative-ai-use-cases';

const { chat, createMessages, network } = vi.hoisted(() => ({
  chat: {
    loading: false,
    writing: false,
    setLoading: vi.fn(),
    setWriting: vi.fn(),
    pushMessage: vi.fn(),
    popMessage: vi.fn(),
    addChunkToAssistantMessage: vi.fn(),
    createChatIfNotExist: vi.fn(async () => 'c1'),
    setPredictedTitle: vi.fn(async () => {}),
    addMessageIdsToUnrecordedMessages: vi.fn(() => []),
    replaceMessages: vi.fn(),
  },
  createMessages: vi.fn(async () => ({ messages: [] })),
  network: { answer: async function* (): AsyncGenerator<Uint8Array> {} },
}));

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
  InvokeAgentRuntimeCommand: class {},
  BedrockAgentCoreClient: class {
    async send() {
      return { response: network.answer() };
    }
  },
}));

import useAgentCoreApi from '../../src/hooks/useAgentCoreApi';

const request = {
  agentRuntimeArn: 'arn:aws:bedrock-agentcore:us-east-1:1:runtime/r',
  prompt: 'q',
  model: { type: 'bedrock', modelId: 'm' },
} as AgentCoreRuntimeRequest;

// eslint-disable-next-line i18nhelper/no-jp-string
const text = 'é日本語😀';
const event = JSON.stringify({
  event: { contentBlockDelta: { delta: { text } } },
});
const encode = (value: string) => new TextEncoder().encode(value);
const insideCharacter =
  encode(event.slice(0, event.indexOf(text[2]))).length + 1;

const send = (chunks: Uint8Array[], end = () => {}) => {
  network.answer = async function* () {
    yield* chunks;
    end();
  };
};

const ask = async () => {
  const { result } = renderHook(() => useAgentCoreApi('/agent'));
  await act(() => result.current.postMessage(request));
};

const written = () =>
  chat.addChunkToAssistantMessage.mock.calls.map(([value]) => value);

describe('useAgentCoreApi decoding an answer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each([
    ['a line', `${event}\n`],
    ['an SSE line', `data: ${event}\n\n`],
    ['a last line without a newline', event],
  ])('keeps the text of %s wherever it is split', async (_name, answer) => {
    const bytes = encode(answer);
    for (let at = 0; at <= bytes.length; at++) {
      chat.addChunkToAssistantMessage.mockClear();
      send([bytes.slice(0, at), bytes.slice(at)]);
      await ask();
      expect(written(), `split at byte ${at}`).toEqual([text]);
    }
  });

  it('keeps the text when every byte arrives alone', async () => {
    send(Array.from(encode(`${event}\n${event}\n`), (b) => Uint8Array.of(b)));
    await ask();
    expect(written()).toEqual([text, text]);
  });

  it('keeps the complete lines when the answer ends inside a character', async () => {
    send([encode(`${event}\n`), encode(event).slice(0, insideCharacter)]);
    await ask();
    expect(written()).toEqual([text]);
    expect(createMessages).toHaveBeenCalledTimes(1);
  });

  it('writes nothing for an empty answer', async () => {
    send([]);
    await ask();
    expect(written()).toEqual([]);
    expect(createMessages).toHaveBeenCalledTimes(1);
  });

  it('shows only the error when the connection fails inside a character', async () => {
    send([encode(event).slice(0, insideCharacter)], () => {
      throw new Error('connection lost');
    });
    await ask();
    expect(written()).toEqual(['connection lost']);
  });

  it('starts clean after an answer stopped inside a character', async () => {
    const { result } = renderHook(() => useAgentCoreApi('/agent'));
    send([encode(event).slice(0, insideCharacter)], () =>
      result.current.stop()
    );
    await act(() => result.current.postMessage(request));
    expect(written()).toEqual([]);

    send([encode(`${event}\n`)]);
    await act(() => result.current.postMessage(request));
    expect(written()).toEqual([text]);
  });
});
