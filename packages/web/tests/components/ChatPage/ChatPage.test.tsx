import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The selected model lives in useChat, outside the page, as in the real
// hook. postChat records the model parameters each message is sent with.
// Everything the hooks return is the same object on every render, as in the
// real hooks: the page has effects that depend on them.
const { chatStore, hooks } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const fn = vi.fn();
  const chatStore = {
    modelId: 'opus',
    listeners,
    postChat: vi.fn(async () => true),
    continueGeneration: vi.fn(),
    stopReason: '',
    loading: false,
    agentBuilderEnabled: false,
    ask: vi.fn(async (prompt: string) => void prompt),
    retryGeneration: vi.fn(),
    editChat: vi.fn(),
    messages: [] as { role: string; content: string; agentName?: string }[],
    setModelId(id: string) {
      chatStore.modelId = id;
      listeners.forEach((l) => l());
    },
  };
  return {
    chatStore,
    hooks: {
      chat: {
        getModelId: () => chatStore.modelId,
        setModelId: (id: string) => chatStore.setModelId(id),
        get loading() {
          return chatStore.loading;
        },
        writing: false,
        loadingMessages: false,
        get isEmpty() {
          return chatStore.messages.length === 0;
        },
        get messages() {
          return chatStore.messages;
        },
        get rawMessages() {
          return chatStore.messages;
        },
        clear: fn,
        postChat: chatStore.postChat,
        editChat: chatStore.editChat,
        updateSystemContext: fn,
        updateSystemContextByModel: fn,
        getCurrentSystemContext: () => '',
        retryGeneration: chatStore.retryGeneration,
        continueGeneration: chatStore.continueGeneration,
        getStopReason: () => chatStore.stopReason,
        forceToStop: fn,
      },
      chatApi: {
        createShareId: fn,
        findShareId: () => ({ data: undefined, mutate: fn }),
        deleteShareId: fn,
      },
      systemContextApi: (() => {
        const list = { data: [], mutate: fn };
        return {
          listSystemContexts: () => list,
          deleteSystemContext: fn,
          updateSystemContextTitle: fn,
          createSystemContext: fn,
        };
      })(),
      chatList: { getChatTitle: () => '' },
      files: { clear: fn, uploadedFiles: [], uploadFiles: fn, base64Cache: {} },
      follow: { scrollableContainer: { current: null }, setFollowing: fn },
      prompter: {
        chatPrompt: ({ content }: { content: string }) => content,
        systemContext: () => '',
      },
    },
  };
});

vi.mock('../../../src/hooks/useChat', async () => {
  const { useEffect, useReducer } = await import('react');
  const useChatMock = () => {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      chatStore.listeners.add(rerender);
      return () => {
        chatStore.listeners.delete(rerender);
      };
    }, []);
    return hooks.chat;
  };
  return { default: useChatMock };
});
vi.mock('../../../src/hooks/useChatApi', () => ({
  default: () => hooks.chatApi,
}));
vi.mock('../../../src/hooks/useSystemContextApi', () => ({
  default: () => hooks.systemContextApi,
}));
vi.mock('../../../src/hooks/useChatList', () => ({
  default: () => hooks.chatList,
}));
vi.mock('../../../src/hooks/useFiles', () => ({
  default: () => hooks.files,
}));
vi.mock('../../../src/hooks/useFollow', () => ({
  default: () => hooks.follow,
}));
// Blocking navigation needs a data router; these tests use MemoryRouter.
vi.mock('../../../src/hooks/usePreventNavigation', () => ({
  default: () => undefined,
}));
vi.mock('../../../src/prompts', () => ({
  getPrompter: () => hooks.prompter,
}));

// opus has xhigh effort; sonnet does not; sonnet5 always reasons.
vi.mock('../../../src/hooks/useModel', () => ({
  MODELS: {
    allModelIds: ['opus', 'sonnet', 'sonnet5'],
    modelIds: ['opus', 'sonnet', 'sonnet5'],
    modelDisplayName: (id: string) => id,
    getModelMetadata: (id: string) => ({
      flags: {
        reasoning: true,
        adaptiveThinking: true,
        adaptiveThinkingAlwaysOn: id === 'sonnet5',
        xhighEffort: id === 'opus',
      },
    }),
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../src/components/InputChatContent', () => ({
  default: ({
    onSend,
    onReasoningSwitched,
    onSetting,
    settingLabel,
    modelId,
    onModelChange,
    modelOptions,
    mention,
  }: {
    onSend: () => void;
    onReasoningSwitched: () => void;
    onSetting: () => void;
    settingLabel?: string;
    modelId?: string;
    onModelChange?: (modelId: string) => void;
    modelOptions?: { value: string; label: string }[];
    mention?: {
      candidates: { id: string; label: string }[];
      selected?: { label: string } | null;
      onSelect: (candidate: { id: string } | null) => void;
    };
  }) => (
    <div>
      {mention && (
        <>
          <button
            data-testid="pick-agent"
            onClick={() => mention.onSelect(mention.candidates[0])}
          />
          <button
            data-testid="clear-agent"
            onClick={() => mention.onSelect(null)}
          />
        </>
      )}
      <span data-testid="asking">{mention?.selected?.label ?? ''}</span>
      <button data-testid="send" onClick={onSend} />
      <button data-testid="reasoning" onClick={onReasoningSwitched} />
      <button data-testid="settings" onClick={onSetting} />
      <span data-testid="setting-label">{settingLabel ?? ''}</span>
      <select
        data-testid="model"
        value={modelId}
        onChange={(e) => onModelChange?.(e.target.value)}>
        {(modelOptions ?? []).map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  ),
}));

vi.mock('../../../src/components/ModelParameters', () => ({
  default: ({
    overrideModelParameters,
    setOverrideModelParameters,
  }: {
    overrideModelParameters: { reasoningConfig: { effort?: string } };
    setOverrideModelParameters: (p: unknown) => void;
  }) => (
    <select
      data-testid="effort"
      value={overrideModelParameters.reasoningConfig.effort ?? 'high'}
      onChange={(e) =>
        setOverrideModelParameters({
          ...overrideModelParameters,
          reasoningConfig: {
            ...overrideModelParameters.reasoningConfig,
            effort: e.target.value,
          },
        })
      }>
      {['xhigh', 'high', 'medium', 'low'].map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  ),
}));

vi.mock('../../../src/components/ModalDialog', () => ({
  default: ({
    isOpen,
    children,
  }: {
    isOpen: boolean;
    children: React.ReactNode;
  }) => (isOpen ? <div>{children}</div> : null),
}));

vi.mock('../../../src/components/ChatMessage', () => ({
  default: ({
    allowRetry,
    retryGeneration,
    onCommitEdit,
  }: {
    allowRetry?: boolean;
    retryGeneration?: () => void;
    onCommitEdit?: (prompt: string) => void;
  }) => (
    <>
      {allowRetry && <button data-testid="retry" onClick={retryGeneration} />}
      {onCommitEdit && (
        <button data-testid="edit" onClick={() => onCommitEdit('Changed')} />
      )}
    </>
  ),
}));

// Asking an Agent Builder agent (#1818): the hook is tested on its own; here
// the page only offers its mentions and hands it the message
vi.mock('../../../src/hooks/agentBuilder/useAskAgent', async () => {
  const { useState } = await import('react');
  const useAskAgentMock = () => {
    const [asking, setAsking] = useState(false);
    return {
      mention: chatStore.agentBuilderEnabled
        ? {
            candidates: [{ id: 'agent-1', label: 'Expense Assistant' }],
            selected: asking
              ? { id: 'agent-1', label: 'Expense Assistant' }
              : null,
            onSelect: (candidate: unknown) => setAsking(!!candidate),
          }
        : undefined,
      asking,
      ask: (prompt: string) => chatStore.ask(prompt),
    };
  };
  return { default: useAskAgentMock };
});
vi.mock('../../../src/components/PromptList', () => ({ default: () => null }));
vi.mock('../../../src/components/ScrollTopBottom', () => ({
  default: () => null,
}));
vi.mock('../../../src/components/ModalSystemContext', () => ({
  default: () => null,
}));

let ChatPage: React.FC;

// A fresh copy of the page's module, as after a reload: anything kept only
// in memory is gone, and only what is in local storage is left.
const reload = async () => {
  cleanup();
  vi.resetModules();
  ChatPage = (await import('../../../src/pages/ChatPage')).default;
};

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/:chatId" element={<ChatPage />} />
      </Routes>
    </MemoryRouter>
  );

const sentReasoning = () => {
  const args = chatStore.postChat.mock.calls.at(-1) as unknown[];
  return (args[10] as { reasoningConfig: { type: string; effort?: string } })
    .reasoningConfig;
};

const send = async () => {
  fireEvent.click(screen.getByTestId('send'));
  await Promise.resolve();
};

const chooseModel = (id: string) =>
  fireEvent.change(screen.getByTestId('model'), { target: { value: id } });

const turnOnReasoningWithEffort = (effort: string) => {
  fireEvent.click(screen.getByTestId('reasoning'));
  fireEvent.click(screen.getByTestId('settings'));
  fireEvent.change(screen.getByTestId('effort'), {
    target: { value: effort },
  });
};

describe('ChatPage reasoning settings', () => {
  beforeEach(async () => {
    localStorage.clear();
    chatStore.modelId = 'opus';
    chatStore.postChat.mockClear();
    await reload();
  });

  afterEach(() => {
    cleanup();
  });

  it('keeps reasoning and effort when the page is mounted again', async () => {
    renderAt('/chat');
    turnOnReasoningWithEffort('low');
    cleanup();

    // Opening a chat from the history is a different route, so the page is
    // mounted again.
    renderAt('/chat/chat-1');
    await send();
    expect(sentReasoning()).toMatchObject({ type: 'adaptive', effort: 'low' });
  });

  it('keeps reasoning and effort over a reload', async () => {
    renderAt('/chat');
    turnOnReasoningWithEffort('medium');

    await reload();
    renderAt('/chat');
    await send();
    expect(sentReasoning()).toMatchObject({
      type: 'adaptive',
      effort: 'medium',
    });
  });

  it('sends high to a model without xhigh, and xhigh again once it is back', async () => {
    renderAt('/chat');
    turnOnReasoningWithEffort('xhigh');

    chooseModel('sonnet');
    await send();
    expect(sentReasoning().effort).toBe('high');

    chooseModel('opus');
    await send();
    expect(sentReasoning().effort).toBe('xhigh');
  });

  it('keeps high once the user picks it on a model without xhigh', async () => {
    renderAt('/chat');
    turnOnReasoningWithEffort('xhigh');

    chooseModel('sonnet');
    fireEvent.change(screen.getByTestId('effort'), {
      target: { value: 'high' },
    });
    chooseModel('opus');
    await send();
    expect(sentReasoning().effort).toBe('high');
  });

  it('reasons with an always-on model, and not once the user is back on another', async () => {
    renderAt('/chat');

    chooseModel('sonnet5');
    await send();
    expect(sentReasoning().type).toBe('adaptive');

    chooseModel('opus');
    await send();
    expect(sentReasoning().type).toBe('disabled');
  });

  it('shows the effort beside the settings button while reasoning is on', () => {
    renderAt('/chat');
    expect(screen.getByTestId('setting-label').textContent).toBe('');

    turnOnReasoningWithEffort('low');
    expect(screen.getByTestId('setting-label').textContent).toBe('Low');

    // A model without xhigh shows the effort it is actually sent.
    fireEvent.change(screen.getByTestId('effort'), {
      target: { value: 'xhigh' },
    });
    chooseModel('sonnet');
    expect(screen.getByTestId('setting-label').textContent).toBe('High');

    fireEvent.click(screen.getByTestId('reasoning'));
    expect(screen.getByTestId('setting-label').textContent).toBe('');
  });
});

describe('ChatPage default system prompt', () => {
  const saved = {
    id: 'systemContext#alice',
    createdDate: '1',
    systemContextId: 'systemContext#s1',
    systemContextTitle: 'Mine',
    systemContext: 'my prompt',
  };
  const original = hooks.systemContextApi.listSystemContexts;

  // The choice is kept in local storage, like the other chat preferences
  const chooseDefault = async (systemContextId: string) => {
    localStorage.setItem(
      'chatPreferences',
      JSON.stringify({
        state: {
          defaultSystemContext: { systemContextId, systemContext: 'my prompt' },
        },
        version: 1,
      })
    );
    await reload();
  };
  const storedDefault = () =>
    JSON.parse(localStorage.getItem('chatPreferences')!).state
      .defaultSystemContext;

  beforeEach(() => {
    localStorage.clear();
    chatStore.modelId = 'opus';
    const list = { data: [saved], mutate: vi.fn() };
    hooks.systemContextApi.listSystemContexts = () => list;
  });

  afterEach(() => {
    cleanup();
    hooks.systemContextApi.listSystemContexts = original;
  });

  it('keeps a default whose saved system prompt exists', async () => {
    await chooseDefault('systemContext#s1');
    renderAt('/chat');
    expect(storedDefault()).toEqual({
      systemContextId: 'systemContext#s1',
      systemContext: 'my prompt',
    });
  });

  it('forgets a default whose saved system prompt was deleted', async () => {
    await chooseDefault('systemContext#gone');
    renderAt('/chat');
    expect(storedDefault()).toBeUndefined();
  });
});

describe('ChatPage continue output', () => {
  const continueButton = () =>
    screen.queryByRole('button', {
      name: /continue_output|続きを出力|Continue output/,
    });

  beforeEach(async () => {
    localStorage.clear();
    chatStore.modelId = 'opus';
    chatStore.continueGeneration.mockClear();
    await reload();
  });

  afterEach(() => {
    chatStore.stopReason = '';
    chatStore.loading = false;
    cleanup();
  });

  it('shows no button after a response that ended normally', () => {
    chatStore.stopReason = 'end_turn';
    renderAt('/chat');
    expect(continueButton()).toBeNull();
  });

  it('shows no button while a response is being written', () => {
    chatStore.stopReason = 'max_tokens';
    chatStore.loading = true;
    renderAt('/chat');
    expect(continueButton()).toBeNull();
  });

  it('asks for the rest of a response that stopped at the output limit', () => {
    chatStore.stopReason = 'max_tokens';
    renderAt('/chat');
    fireEvent.click(continueButton()!);
    expect(chatStore.continueGeneration).toHaveBeenCalledTimes(1);
  });
});

describe('ChatPage asking an agent', () => {
  afterEach(() => {
    chatStore.agentBuilderEnabled = false;
    chatStore.messages = [];
    cleanup();
  });

  const load = async (enabled: boolean) => {
    chatStore.agentBuilderEnabled = enabled;
    localStorage.clear();
    chatStore.modelId = 'opus';
    chatStore.postChat.mockClear();
    chatStore.ask.mockReset();
    chatStore.retryGeneration.mockClear();
    chatStore.editChat.mockClear();
    await reload();
    renderAt('/chat');
  };

  it('offers no agents when Agent Builder is off', async () => {
    await load(false);
    expect(screen.queryByTestId('pick-agent')).toBeNull();
  });

  it('sends the messages to the chosen agent until it is cleared', async () => {
    await load(true);
    fireEvent.click(screen.getByTestId('pick-agent'));
    expect(screen.getByTestId('asking').textContent).toBe('Expense Assistant');
    await send();
    await Promise.resolve();

    expect(chatStore.postChat).not.toHaveBeenCalled();
    expect(chatStore.ask).toHaveBeenCalledTimes(1);

    // The agent keeps answering
    await send();
    expect(chatStore.ask).toHaveBeenCalledTimes(2);
    expect(chatStore.postChat).not.toHaveBeenCalled();

    // Once it is cleared, the chat model answers again
    fireEvent.click(screen.getByTestId('clear-agent'));
    await send();
    expect(chatStore.postChat).toHaveBeenCalledTimes(1);
    expect(chatStore.ask).toHaveBeenCalledTimes(2);
  });

  it("offers no retry or edit of an agent's answer, which would go to the chat model", async () => {
    chatStore.messages = [
      { role: 'user', content: 'What is the limit?' },
      { role: 'assistant', content: '10,000 yen', agentName: 'Expense' },
    ];
    await load(true);
    expect(screen.queryByTestId('retry')).toBeNull();
    expect(screen.queryByTestId('edit')).toBeNull();
  });

  it('retries and edits an answer of the chat model', async () => {
    chatStore.messages = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello' },
    ];
    await load(true);
    fireEvent.click(screen.getByTestId('retry'));
    fireEvent.click(screen.getByTestId('edit'));
    expect(chatStore.retryGeneration).toHaveBeenCalledTimes(1);
    expect(chatStore.editChat).toHaveBeenCalledTimes(1);
  });
});
