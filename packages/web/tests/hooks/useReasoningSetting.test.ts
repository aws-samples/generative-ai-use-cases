import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

// Models: 'opus' thinks adaptively, 'sonnet37' with a budget, 'nova' not at all
vi.mock('../../src/hooks/useModel', () => ({
  MODELS: {
    getModelMetadata: (id: string) => ({
      flags: {
        reasoning: id !== 'nova',
        adaptiveThinking: id === 'opus',
        adaptiveThinkingAlwaysOn: false,
        xhighEffort: false,
      },
    }),
  },
}));

import useReasoningSetting from '../../src/hooks/useReasoningSetting';
import useChatPreferences from '../../src/hooks/useChatPreferences';

describe('useReasoningSetting', () => {
  beforeEach(() => {
    localStorage.clear();
    useChatPreferences.setState({ reasoningConfig: undefined });
  });

  it('turns adaptive thinking on and off, and shows the effort', () => {
    const { result } = renderHook(() => useReasoningSetting('opus'));
    expect(result.current.reasoningToggle).toBe(true);
    expect(result.current.reasoningEnabled).toBe(false);
    expect(result.current.settingLabel).toBeUndefined();

    act(() => result.current.onReasoningSwitched());
    expect(result.current.overrideModelParameters.reasoningConfig.type).toBe(
      'adaptive'
    );
    expect(result.current.reasoningEnabled).toBe(true);
    expect(result.current.settingLabel).toBeDefined();

    act(() => result.current.onReasoningSwitched());
    expect(result.current.overrideModelParameters.reasoningConfig.type).toBe(
      'disabled'
    );
  });

  it('turns extended thinking on for a model that thinks with a budget', () => {
    const { result } = renderHook(() => useReasoningSetting('sonnet37'));
    act(() => result.current.onReasoningSwitched());
    expect(result.current.overrideModelParameters.reasoningConfig).toEqual(
      expect.objectContaining({ type: 'enabled', budgetTokens: 4096 })
    );
  });

  it('offers nothing for a model that does not reason', () => {
    const { result } = renderHook(() => useReasoningSetting('nova'));
    expect(result.current.reasoning).toBe(false);
    expect(result.current.reasoningToggle).toBe(false);
  });

  it('remembers the choice for the next screen, as the chat does', () => {
    const first = renderHook(() => useReasoningSetting('opus'));
    act(() => first.result.current.onReasoningSwitched());

    const next = renderHook(() => useReasoningSetting('opus'));
    expect(next.result.current.reasoningEnabled).toBe(true);
  });
});
