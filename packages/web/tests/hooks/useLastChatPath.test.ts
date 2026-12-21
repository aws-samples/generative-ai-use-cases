import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const router = vi.hoisted(() => ({
  pathname: '/agent-core/a1',
  navigate: vi.fn(),
}));
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: router.pathname }),
  useNavigate: () => router.navigate,
}));

import useLastChatPath, {
  useLastChatPathState,
  useRememberChatPath,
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

describe('useRememberChatPath', () => {
  it('remembers the page once it is a chat, and forgets it on the way back to the list', () => {
    const { result: link } = renderHook(() => useLastChatPath('/agent-core'));
    const { result: back, rerender } = renderHook(
      ({ active }) => useRememberChatPath('/agent-core', active),
      { initialProps: { active: false } }
    );
    expect(link.current).toBe('/agent-core');

    rerender({ active: true });
    expect(link.current).toBe('/agent-core/a1');

    act(() => back.current());
    expect(link.current).toBe('/agent-core');
    expect(router.navigate).toHaveBeenCalledWith('/agent-core');
  });
});
