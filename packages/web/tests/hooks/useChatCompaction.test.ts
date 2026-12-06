import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { PredictRequest, RecordedMessage } from 'generative-ai-use-cases';
import useChat from '../../src/hooks/useChat';

// What the hook sends, and what the server answers
const requests: PredictRequest[] = [];
let answer: object[] = [];
const createMessages = vi.fn(
  async (_chatId: string, req: { messages: RecordedMessage[] }) => ({
    messages: req.messages,
  })
);

const recorded = (
  role: 'user' | 'assistant',
  content: string,
  extra: Partial<RecordedMessage> = {}
): RecordedMessage => ({
  id: 'chat#c1',
  createdDate: `${content}`,
  messageId: content,
  usecase: '/chat',
  userId: 'user#u1',
  feedback: 'none',
  role,
  content,
  ...extra,
});

// A saved chat whose second answer came with a summary of q0 and a0
const saved: RecordedMessage[] = [
  recorded('user', 'q0'),
  recorded('assistant', 'a0'),
  recorded('user', 'q1'),
  recorded('assistant', 'a1', { compaction: { summary: 'S1', count: 2 } }),
  recorded('user', 'q2'),
  recorded('assistant', 'a2'),
];

vi.mock('../../src/hooks/useChatApi', () => ({
  default: () => ({
    listMessages: () => ({ data: { messages: saved }, isLoading: false }),
    findChatById: () => ({
      data: {
        chat: {
          id: 'chat#c1',
          createdDate: '1',
          chatId: 'c1',
          usecase: '/chat',
          title: 'title',
          updatedDate: '2',
        },
      },
      isLoading: false,
    }),
    createChat: vi.fn(),
    createMessages: (...args: Parameters<typeof createMessages>) =>
      createMessages(...args),
    predictTitle: vi.fn(),
    updateFeedback: vi.fn(),
    predictStream: async function* (req: PredictRequest) {
      requests.push(req);
      for (const chunk of answer) {
        yield new TextEncoder().encode(JSON.stringify(chunk) + '\n');
      }
    },
  }),
}));
vi.mock('../../src/hooks/useChatList', () => ({
  default: () => ({ mutate: vi.fn() }),
}));
vi.mock('../../src/hooks/useFileApi', () => ({
  default: () => ({ getS3Uri: (url: string) => url }),
}));
vi.mock('../../src/hooks/useModel', () => ({
  findModelByModelId: (modelId: string) => ({ type: 'bedrock', modelId }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('i18next', () => ({
  default: { t: (key: string) => key, exists: () => true },
}));

const send = async (content: string) => {
  const { result } = renderHook(() => useChat('/chat/compaction', 'c1'));
  act(() => result.current.setModelId('model-a'));
  await act(async () => {
    await result.current.postChat(content);
  });
  return requests.at(-1)!.messages.filter((m) => m.role !== 'system');
};

describe('useChat with a conversation too long for the model (#1688)', () => {
  beforeEach(() => {
    requests.length = 0;
    createMessages.mockClear();
  });

  it('sends the latest summary instead of the messages it covers', async () => {
    answer = [{ text: '', stopReason: 'error' }];
    const sent = await send('q3');
    expect(sent.map((m) => m.content)).toEqual([
      '<conversation_summary>\nS1\n</conversation_summary>\n\nq1',
      'a1',
      'q2',
      'a2',
      'q3',
    ]);
  });

  it('keeps a new summary on the answer, counted over the whole conversation', async () => {
    // The server summarized the first 2 of the messages it was sent, which
    // started after the 2 messages of the earlier summary
    answer = [
      { text: '', compaction: { summary: 'S2', count: 2 } },
      { text: 'a3' },
      { text: '', stopReason: 'end_turn' },
    ];
    await send('q3');

    const saved = createMessages.mock.calls[0][1].messages;
    expect(saved.find((m) => m.role === 'assistant')?.compaction).toEqual({
      summary: 'S2',
      count: 4,
    });
  });
});
