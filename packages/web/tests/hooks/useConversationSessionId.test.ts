import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import useConversationSessionId from '../../src/hooks/useConversationSessionId';

describe('useConversationSessionId', () => {
  it('gives the conversation a session as soon as the page is shown', () => {
    const { result } = renderHook(() => useConversationSessionId('/a'));
    expect(result.current.sessionId).not.toBe('');
  });

  it('keeps the session when the page is left and shown again', () => {
    const first = renderHook(() => useConversationSessionId('/b'));
    const sessionId = first.result.current.sessionId;
    first.unmount();

    const again = renderHook(() => useConversationSessionId('/b'));
    expect(again.result.current.sessionId).toBe(sessionId);
  });

  it('gives each conversation its own session', () => {
    const b = renderHook(() => useConversationSessionId('/c'));
    const c = renderHook(() => useConversationSessionId('/d'));
    expect(b.result.current.sessionId).not.toBe(c.result.current.sessionId);
  });

  it('starts a new session when the conversation is started over', () => {
    const { result } = renderHook(() => useConversationSessionId('/e'));
    const sessionId = result.current.sessionId;
    act(() => result.current.renewSessionId());
    expect(result.current.sessionId).not.toBe(sessionId);

    const again = renderHook(() => useConversationSessionId('/e'));
    expect(again.result.current.sessionId).toBe(result.current.sessionId);
  });
});
