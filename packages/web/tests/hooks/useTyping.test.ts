import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useTyping from '../../src/hooks/useTyping';

vi.mock('../../src/hooks/useUserSetting', () => ({
  default: () => ({ settingTypingAnimation: true }),
}));

// Each step is a timer set after the previous render
const runSteps = (count: number) => {
  for (let i = 0; i < count; i++) {
    act(() => {
      vi.advanceTimersByTime(10);
    });
  }
};

describe('useTyping', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a short text little by little', () => {
    const { result } = renderHook(() => useTyping(true));
    act(() => result.current.setTypingTextInput('a'.repeat(20)));

    runSteps(1);
    expect(result.current.typingTextOutput.length).toBeGreaterThan(0);
    expect(result.current.typingTextOutput.length).toBeLessThan(20);

    runSteps(30);
    expect(result.current.typingTextOutput).toBe('a'.repeat(20));
  });

  it('takes larger steps when it is far behind the stream', () => {
    const { result } = renderHook(() => useTyping(true));
    act(() => result.current.setTypingTextInput('a'.repeat(20000)));

    // 10 characters a step would show only 1,000 characters here
    runSteps(100);
    expect(result.current.typingTextOutput.length).toBeGreaterThan(19000);
  });

  it('shows the rest soon after the output ends', () => {
    const { result, rerender } = renderHook(({ typing }) => useTyping(typing), {
      initialProps: { typing: true },
    });
    act(() => result.current.setTypingTextInput('a'.repeat(5000)));
    runSteps(1);
    rerender({ typing: false });

    runSteps(100);
    expect(result.current.typingTextOutput).toBe('a'.repeat(5000));
  });
});
