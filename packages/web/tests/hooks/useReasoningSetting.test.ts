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
    expect(result.current.inputProps.reasoning).toBe(true);
    expect(result.current.inputProps.reasoningEnabled).toBe(false);
    expect(result.current.inputProps.settingLabel).toBeUndefined();

    act(() => result.current.inputProps.onReasoningSwitched());
    expect(result.current.overrideModelParameters.reasoningConfig.type).toBe(
      'adaptive'
    );
    expect(result.current.inputProps.reasoningEnabled).toBe(true);
    expect(result.current.inputProps.settingLabel).toBeDefined();

    act(() => result.current.inputProps.onReasoningSwitched());
    expect(result.current.overrideModelParameters.reasoningConfig.type).toBe(
      'disabled'
    );
  });

  it('turns extended thinking on for a model that thinks with a budget', () => {
    const { result } = renderHook(() => useReasoningSetting('sonnet37'));
    act(() => result.current.inputProps.onReasoningSwitched());
    expect(result.current.overrideModelParameters.reasoningConfig).toEqual(
      expect.objectContaining({ type: 'enabled', budgetTokens: 4096 })
    );
  });

  it('offers nothing for a model that does not reason', () => {
    const { result } = renderHook(() => useReasoningSetting('nova'));
    expect(result.current.inputProps.setting).toBe(false);
    expect(result.current.inputProps.reasoning).toBe(false);
  });

  it('remembers the choice for the next screen, as the chat does', () => {
    const first = renderHook(() => useReasoningSetting('opus'));
    act(() => first.result.current.inputProps.onReasoningSwitched());

    const next = renderHook(() => useReasoningSetting('opus'));
    expect(next.result.current.inputProps.reasoningEnabled).toBe(true);
  });

  it('opens and closes the settings dialog, and applies a change in it', () => {
    const { result } = renderHook(() => useReasoningSetting('opus'));
    expect(result.current.dialogProps.isOpen).toBe(false);
    act(() => result.current.inputProps.onSetting());
    expect(result.current.dialogProps.isOpen).toBe(true);

    act(() =>
      result.current.dialogProps.onChange({
        reasoningConfig: {
          type: 'adaptive',
          effort: 'low',
          budgetTokens: 4096,
        },
      })
    );
    expect(result.current.overrideModelParameters.reasoningConfig.effort).toBe(
      'low'
    );

    act(() => result.current.dialogProps.onClose());
    expect(result.current.dialogProps.isOpen).toBe(false);
  });
});
