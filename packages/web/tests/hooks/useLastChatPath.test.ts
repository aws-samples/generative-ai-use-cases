import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useLastChatPath, {
  useLastChatPathState,
} from '../../src/hooks/useLastChatPath';

describe('useLastChatPath', () => {
  it('leads to the use case itself when no chat was opened there', () => {
    const { result } = renderHook(() => useLastChatPath('/agent-core'));
    expect(result.current).toBe('/agent-core');
  });

  it('leads back to the chat last opened, until the user goes back to the list', () => {
    const { result } = renderHook(() => useLastChatPath('/agent-builder'));

    act(() =>
      useLastChatPathState
        .getState()
        .remember('/agent-builder', '/agent-builder/a1')
    );
    expect(result.current).toBe('/agent-builder/a1');

    act(() =>
      useLastChatPathState
        .getState()
        .remember('/agent-builder', '/agent-builder/a2')
    );
    expect(result.current).toBe('/agent-builder/a2');

    act(() => useLastChatPathState.getState().forget('/agent-builder'));
    expect(result.current).toBe('/agent-builder');
  });

  it('keeps each use case apart', () => {
    act(() =>
      useLastChatPathState
        .getState()
        .remember('/agent-builder', '/agent-builder/a1')
    );
    const { result } = renderHook(() => useLastChatPath('/agent-core'));
    expect(result.current).toBe('/agent-core');
  });
});
