import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { describe, it, expect, beforeEach, vi } from 'vitest';

const { fetchAuthSessionMock } = vi.hoisted(() => ({
  fetchAuthSessionMock: vi.fn(),
}));

vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: fetchAuthSessionMock,
}));

import useChatPreferences, {
  extractAuthUserId,
  initialSystemContext,
  pickCurrentDateMode,
  pickInitialModelId,
  sanitizeCurrentDateMode,
  sanitizeReasoningConfig,
  useCurrentDateMode,
} from '../../src/hooks/useChatPreferences';

describe('sanitizeReasoningConfig', () => {
  it('keeps a valid stored config, including xhigh effort', () => {
    expect(
      sanitizeReasoningConfig({
        type: 'adaptive',
        budgetTokens: 8192,
        effort: 'xhigh',
      })
    ).toEqual({ type: 'adaptive', budgetTokens: 8192, effort: 'xhigh' });
  });

  it('drops invalid fields so the defaults apply', () => {
    expect(
      sanitizeReasoningConfig({
        type: 'turbo',
        budgetTokens: 'x',
        effort: 'ultra',
      })
    ).toEqual({});
    expect(
      sanitizeReasoningConfig({ type: 'enabled', budgetTokens: -1 })
    ).toEqual({ type: 'enabled' });
  });

  it('ignores values that are not objects', () => {
    expect(sanitizeReasoningConfig(undefined)).toEqual({});
    expect(sanitizeReasoningConfig('enabled')).toEqual({});
    expect(sanitizeReasoningConfig(null)).toEqual({});
  });
});

describe('sanitizeCurrentDateMode', () => {
  it('keeps valid modes', () => {
    expect(sanitizeCurrentDateMode('off')).toBe('off');
    expect(sanitizeCurrentDateMode('date')).toBe('date');
    expect(sanitizeCurrentDateMode('datetime')).toBe('datetime');
  });

  it('defaults missing or invalid values to date', () => {
    expect(sanitizeCurrentDateMode(undefined)).toBe('date');
    expect(sanitizeCurrentDateMode(null)).toBe('date');
    expect(sanitizeCurrentDateMode('')).toBe('date');
    expect(sanitizeCurrentDateMode('time')).toBe('date');
    expect(sanitizeCurrentDateMode(42)).toBe('date');
    expect(sanitizeCurrentDateMode({})).toBe('date');
  });
});

describe('pickCurrentDateMode', () => {
  it('returns the date default when user ID or map is missing or invalid', () => {
    expect(pickCurrentDateMode(undefined, 'user-a')).toBe('date');
    expect(pickCurrentDateMode(null, 'user-a')).toBe('date');
    expect(pickCurrentDateMode('off', 'user-a')).toBe('date');
    expect(pickCurrentDateMode(['off'], 'user-a')).toBe('date');
    expect(pickCurrentDateMode({ 'user-a': 'off' }, undefined)).toBe('date');
    expect(pickCurrentDateMode({ 'user-a': 'off' }, '')).toBe('date');
    expect(pickCurrentDateMode({ 'user-a': 'bogus' }, 'user-a')).toBe('date');
    expect(pickCurrentDateMode({}, 'toString')).toBe('date');
  });

  it('returns each account choice independently', () => {
    const map = { 'user-a': 'datetime', 'user-b': 'off' };
    expect(pickCurrentDateMode(map, 'user-a')).toBe('datetime');
    expect(pickCurrentDateMode(map, 'user-b')).toBe('off');
    expect(pickCurrentDateMode(map, 'user-c')).toBe('date');
  });
});

describe('extractAuthUserId', () => {
  it('prefers userSub and falls back to idToken.payload.sub', () => {
    expect(extractAuthUserId({ userSub: 'sub-1' })).toBe('sub-1');
    expect(
      extractAuthUserId({
        tokens: {
          idToken: { payload: { sub: 'sub-2' } },
        },
      } as never)
    ).toBe('sub-2');
    expect(extractAuthUserId(undefined)).toBeUndefined();
    expect(extractAuthUserId({ userSub: '' })).toBeUndefined();
  });
});

describe('pickInitialModelId', () => {
  const available = ['model-a', 'model-b'];

  it('uses the remembered model when it is still offered', () => {
    expect(pickInitialModelId('model-b', available)).toBe('model-b');
  });

  it('falls back to the default when the remembered model was removed', () => {
    expect(pickInitialModelId('model-gone', available)).toBe('model-a');
  });

  it('uses the default when nothing is remembered', () => {
    expect(pickInitialModelId(undefined, available)).toBe('model-a');
  });
});

describe('useChatPreferences', () => {
  beforeEach(() => {
    localStorage.clear();
    useChatPreferences.setState({
      modelId: undefined,
      reasoningConfig: undefined,
      defaultSystemContext: undefined,
      currentDateModeByUser: undefined,
    });
  });

  it('stores the model and reasoning settings in localStorage', () => {
    // version lets a later schema change migrate old entries.
    useChatPreferences.getState().setModelId('model-b');
    useChatPreferences.getState().setReasoningConfig({
      type: 'enabled',
      budgetTokens: 8192,
    });
    const stored = JSON.parse(localStorage.getItem('chatPreferences')!);
    expect(stored.version).toBe(1);
    expect(stored.state).toEqual({
      modelId: 'model-b',
      reasoningConfig: { type: 'enabled', budgetTokens: 8192 },
    });
  });

  it('preserves legacy preferences without resetting them and defaults date mode to date', async () => {
    localStorage.setItem(
      'chatPreferences',
      JSON.stringify({
        version: 1,
        state: {
          modelId: 'model-legacy',
          reasoningConfig: { type: 'adaptive', effort: 'medium' },
          defaultSystemContext: {
            systemContextId: 'systemContext#s1',
            systemContext: 'legacy prompt',
          },
          currentDateMode: 'off',
        },
      })
    );

    vi.resetModules();
    const fresh = await import('../../src/hooks/useChatPreferences');
    const state = fresh.default.getState();

    expect(state.modelId).toBe('model-legacy');
    expect(state.reasoningConfig).toEqual({
      type: 'adaptive',
      effort: 'medium',
    });
    expect(state.defaultSystemContext).toEqual({
      systemContextId: 'systemContext#s1',
      systemContext: 'legacy prompt',
    });
    expect(
      fresh.pickCurrentDateMode(state.currentDateModeByUser, 'user-a')
    ).toBe('date');
  });

  it('persists account-scoped currentDateMode across reloads and isolates accounts', async () => {
    useChatPreferences.getState().setModelId('model-a');
    useChatPreferences.getState().setCurrentDateMode('user-a', 'datetime');
    useChatPreferences.getState().setCurrentDateMode('user-b', 'off');

    vi.resetModules();
    const fresh = await import('../../src/hooks/useChatPreferences');
    const state = fresh.default.getState();

    expect(state.modelId).toBe('model-a');
    expect(
      fresh.pickCurrentDateMode(state.currentDateModeByUser, 'user-a')
    ).toBe('datetime');
    expect(
      fresh.pickCurrentDateMode(state.currentDateModeByUser, 'user-b')
    ).toBe('off');
    expect(
      fresh.pickCurrentDateMode(state.currentDateModeByUser, 'user-c')
    ).toBe('date');
  });

  it('recovers from invalid stored currentDateMode values in localStorage', async () => {
    localStorage.setItem(
      'chatPreferences',
      JSON.stringify({
        version: 1,
        state: {
          modelId: 'model-a',
          currentDateModeByUser: { 'user-a': 'invalid', 'user-b': 'off' },
        },
      })
    );

    vi.resetModules();
    const fresh = await import('../../src/hooks/useChatPreferences');
    const state = fresh.default.getState();

    expect(
      fresh.pickCurrentDateMode(state.currentDateModeByUser, 'user-a')
    ).toBe('date');
    expect(
      fresh.pickCurrentDateMode(state.currentDateModeByUser, 'user-b')
    ).toBe('off');
  });
});

describe('useCurrentDateMode', () => {
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
    React.createElement(
      SWRConfig,
      { value: { provider: () => new Map() } },
      children
    );

  beforeEach(() => {
    localStorage.clear();
    fetchAuthSessionMock.mockReset();
    useChatPreferences.setState({
      modelId: undefined,
      reasoningConfig: undefined,
      defaultSystemContext: undefined,
      currentDateModeByUser: undefined,
    });
  });

  it('saves the latest pending choice when authentication resolves', async () => {
    useChatPreferences.getState().setCurrentDateMode('account-1', 'date');
    let resolveSession!: (session: { userSub: string }) => void;
    const session = new Promise<{ userSub: string }>((resolve) => {
      resolveSession = resolve;
    });
    fetchAuthSessionMock.mockResolvedValue({}).mockReturnValueOnce(session);
    const { result, unmount } = renderHook(() => useCurrentDateMode(), {
      wrapper,
    });

    act(() => {
      result.current[1]('off');
      result.current[1]('datetime');
    });
    expect(result.current[0]).toBe('datetime');

    await act(async () => {
      resolveSession({ userSub: 'account-1' });
      await session;
    });
    expect(
      useChatPreferences.getState().currentDateModeByUser?.['account-1']
    ).toBe('datetime');
    expect(result.current[0]).toBe('datetime');
    expect(fetchAuthSessionMock).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('persists explicit choices per authenticated account', async () => {
    fetchAuthSessionMock.mockResolvedValue({ userSub: 'account-1' });
    const first = renderHook(() => useCurrentDateMode(), { wrapper });

    await waitFor(() => {
      expect(fetchAuthSessionMock).toHaveBeenCalled();
    });
    expect(first.result.current[0]).toBe('date');

    act(() => {
      first.result.current[1]('datetime');
    });
    await waitFor(() => {
      expect(first.result.current[0]).toBe('datetime');
      expect(
        useChatPreferences.getState().currentDateModeByUser?.['account-1']
      ).toBe('datetime');
    });
    first.unmount();

    // Another account sharing the same browser starts with the default and
    // keeps its own independent choice.
    fetchAuthSessionMock.mockResolvedValue({ userSub: 'account-2' });
    const second = renderHook(() => useCurrentDateMode(), { wrapper });
    await waitFor(() => {
      expect(second.result.current[0]).toBe('date');
    });

    act(() => {
      second.result.current[1]('off');
    });
    await waitFor(() => {
      expect(second.result.current[0]).toBe('off');
      expect(
        useChatPreferences.getState().currentDateModeByUser?.['account-2']
      ).toBe('off');
    });
    second.unmount();

    // Switching back to the first account restores its persisted choice.
    fetchAuthSessionMock.mockResolvedValue({ userSub: 'account-1' });
    const returned = renderHook(() => useCurrentDateMode(), { wrapper });
    await waitFor(() => {
      expect(returned.result.current[0]).toBe('datetime');
    });
    returned.unmount();
  });
});

describe('initialSystemContext', () => {
  beforeEach(() => {
    useChatPreferences.setState({ defaultSystemContext: undefined });
  });

  it("uses the page's prompt without a user default", () => {
    expect(initialSystemContext('/chat', 'page prompt')).toBe('page prompt');
  });

  it("starts a new chat with the user's default", () => {
    useChatPreferences.getState().setDefaultSystemContext({
      systemContextId: 'systemContext#s1',
      systemContext: 'my prompt',
    });
    expect(initialSystemContext('/chat', 'page prompt')).toBe('my prompt');
  });

  it('leaves saved chats and other pages alone', () => {
    useChatPreferences.getState().setDefaultSystemContext({
      systemContextId: 'systemContext#s1',
      systemContext: 'my prompt',
    });
    expect(initialSystemContext('/chat/abc', 'page prompt')).toBe(
      'page prompt'
    );
    expect(initialSystemContext('/rag', 'page prompt')).toBe('page prompt');
  });
});
