import { useMemo } from 'react';

/**
 * Whether the answer is being written after the latest step of the trace.
 * Some agents write a line of the answer before calling a tool, so having
 * any answer is not enough: the answer has to grow after the trace last did.
 */
const useAnswerAfterSteps = (trace?: string, content?: string): boolean => {
  const length = content?.length ?? 0;
  const lengthAtLastStep = useMemo(
    () => length,
    // Taken when the trace changes, not when the answer does
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trace]
  );
  return length > lengthAtLastStep;
};

export default useAnswerAfterSteps;
