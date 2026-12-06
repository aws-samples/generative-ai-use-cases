import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import useAnswerAfterSteps from '../../src/hooks/useAnswerAfterSteps';

const step = '```web_search\n{"query":"x"}\n```\n';

describe('useAnswerAfterSteps', () => {
  it('is false while the agent is on a step, even with a line of answer before it', () => {
    const { result, rerender } = renderHook(
      ({ trace, content }) => useAnswerAfterSteps(trace, content),
      { initialProps: { trace: '', content: 'Let me check.' } }
    );
    rerender({ trace: step, content: 'Let me check.' });
    expect(result.current).toBe(false);
  });

  it('is true once the answer grows after the latest step', () => {
    const { result, rerender } = renderHook(
      ({ trace, content }) => useAnswerAfterSteps(trace, content),
      { initialProps: { trace: step, content: 'Let me check.' } }
    );
    rerender({ trace: step, content: 'Let me check.\nThe answer is 42.' });
    expect(result.current).toBe(true);
    // a new step: the agent is on it again
    rerender({
      trace: step + step,
      content: 'Let me check.\nThe answer is 42.',
    });
    expect(result.current).toBe(false);
  });

  it('is true when the notes and the answer arrive at once', () => {
    // The research agent sends its notes and its report together
    const { result, rerender } = renderHook(
      ({ trace, content }) => useAnswerAfterSteps(trace, content),
      { initialProps: { trace: step, content: '' } }
    );
    rerender({ trace: step + 'Done looking.', content: 'The report.' });
    expect(result.current).toBe(true);
  });

  it('is false for a saved answer shown as it is', () => {
    const { result } = renderHook(() => useAnswerAfterSteps(step, 'Done.'));
    expect(result.current).toBe(false);
  });
});
