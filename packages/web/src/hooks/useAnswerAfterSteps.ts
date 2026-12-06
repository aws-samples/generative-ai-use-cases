import { useEffect, useRef } from 'react';

/**
 * Whether the answer is being written after the latest step of the trace.
 * Some agents write a line of the answer before calling a tool, so having
 * any answer is not enough: the answer has to grow after the trace last did.
 * When the trace and the answer change at once (an agent that sends its
 * notes and its report together), the answer counts as written after them.
 */
const useAnswerAfterSteps = (trace?: string, content?: string): boolean => {
  const length = content?.length ?? 0;
  // What the last render saw, and the answer's length when the trace last
  // changed; a saved answer shown as it is starts with its own length
  const last = useRef({ trace, length, lengthAtLastStep: length });
  // A step can also take text out of the answer (a note written before the
  // call), so the answer is measured from the shorter of the two
  const lengthAtLastStep =
    trace === last.current.trace
      ? last.current.lengthAtLastStep
      : Math.min(last.current.length, length);

  useEffect(() => {
    last.current = { trace, length, lengthAtLastStep };
  });

  return length > lengthAtLastStep;
};

export default useAnswerAfterSteps;
