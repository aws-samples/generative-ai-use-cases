import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { Metadata, RecordedMessage } from 'generative-ai-use-cases';
import useChat from '../../src/hooks/useChat';
import { contextUsage } from '../../src/utils/contextUsage';

// The usage the predictStream Lambda function reports for the next request
let nextUsage: Metadata['usage'];

vi.mock('../../src/hooks/useChatApi', () => ({
  default: () => ({
    // A saved chat whose answer stopped at the output limit
    listMessages: () => ({
      data: { messages: earlierTurn },
      isLoading: false,
    }),
    findChatById: () => ({
      data: {
        chat: {
          id: 'chat#c1',
          createdDate: '1',
          chatId: 'c1',
          usecase: '/chat',
          title: 't',
          updatedDate: '2',
        },
      },
      isLoading: false,
    }),
    createChat: vi.fn(),
    // Save the messages as they are
    createMessages: vi.fn(
      async (_chatId: string, { messages }: { messages: unknown[] }) => ({
        messages,
      })
    ),
    predictTitle: vi.fn(),
    updateFeedback: vi.fn(),
    predictStream: async function* () {
      const line = (payload: unknown) =>
        new TextEncoder().encode(JSON.stringify(payload) + '\n');
      yield line({ text: ' and the rest.' });
      yield line({ text: '', metadata: { usage: nextUsage } });
      yield line({ text: '', stopReason: 'end_turn' });
    },
  }),
}));
vi.mock('../../src/hooks/useChatList', () => ({
  default: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../src/hooks/useFileApi', () => ({
  default: () => ({
    getS3Uri: (url: string) => url,
    isUserFileUrl: () => false,
  }),
}));
vi.mock('../../src/hooks/useModel', () => ({
  findModelByModelId: (modelId: string) => ({ type: 'bedrock', modelId }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, exists: () => true },
}));

const firstUsage = {
  inputTokens: 400_000,
  outputTokens: 32_000,
  totalTokens: 432_000,
};

const earlierTurn: RecordedMessage[] = [
  {
    id: 'chat#c1',
    createdDate: '1',
    messageId: 'm1',
    usecase: '/chat',
    userId: 'user#u1',
    feedback: 'none',
    role: 'user',
    content: 'Write it all',
  },
  {
    id: 'chat#c1',
    createdDate: '2',
    messageId: 'm2',
    usecase: '/chat',
    userId: 'user#u1',
    feedback: 'none',
    role: 'assistant',
    content: 'The first part',
    metadata: { usage: firstUsage, latestUsage: firstUsage },
  },
];

describe('useChat token usage for the context gauge (#1314)', () => {
  beforeEach(() => {
    // The continued request sends the whole conversation, cut-off answer included
    nextUsage = {
      inputTokens: 432_100,
      outputTokens: 8_000,
      totalTokens: 440_100,
    };
  });

  it('keeps the newest request apart from the sum when the output is continued', async () => {
    const { result } = renderHook(() => useChat('/chat/context-usage', 'c1'));
    act(() => result.current.setModelId('model-a'));

    act(() => result.current.continueGeneration());

    await waitFor(() =>
      expect(result.current.rawMessages.at(-1)?.content).toBe(
        'The first part and the rest.'
      )
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    const metadata = result.current.rawMessages.at(-1)?.metadata;
    // The sum stays as it was, for the usage statistics
    expect(metadata?.usage).toMatchObject({
      inputTokens: 832_100,
      outputTokens: 40_000,
    });
    expect(metadata?.latestUsage).toMatchObject({
      inputTokens: 432_100,
      outputTokens: 8_000,
    });

    // 440,100 of 1M is used, so the gauge stays normal (the sum would be critical)
    const usage = contextUsage(result.current.rawMessages, 1_000_000);
    expect(usage?.usedTokens).toBe(440_100);
    expect(usage?.level).toBe('normal');
  });
});
