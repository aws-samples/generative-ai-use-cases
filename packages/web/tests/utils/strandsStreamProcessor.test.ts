import { describe, expect, it } from 'vitest';
import { StrandsStreamProcessor } from '../../src/utils/strandsUtils';
import { parseTrace } from '../../src/utils/traceSteps';

// The events the research agent sends: its text comes as deltas with no
// block of its own, each tool call as a start, a delta and a stop
const text = (t: string) => ({ contentBlockDelta: { delta: { text: t } } });
const toolCall = (name: string, input: string) => [
  { contentBlockStart: { start: { toolUse: { name, toolUseId: name } } } },
  { contentBlockDelta: { delta: { toolUse: { input } } } },
  { contentBlockStop: {} },
];

const run = (events: object[]) => {
  const processor = new StrandsStreamProcessor();
  processor.setResearchAgent(true);
  let trace = '';
  let answer = '';
  for (const event of events) {
    const result = processor.processEvent(JSON.stringify({ event }));
    trace += result?.trace ?? '';
    answer += result?.text ?? '';
  }
  return { trace, answer };
};

describe('StrandsStreamProcessor for the research agent', () => {
  it('keeps each note before the tool call that follows it', () => {
    const { trace, answer } = run([
      { messageStart: { role: 'assistant' } },
      text('The plan first.\n'),
      text('```json\n{"steps":[1]}\n```\n'),
      ...toolCall('web_search', '{"query":"a"}'),
      text('One more source.\n'),
      ...toolCall('WebFetch', '{"url":"https://aws.amazon.com/"}'),
      text('<final_report>The report.</final_report>\n'),
      { contentBlockStop: {} },
    ]);

    expect(parseTrace(trace)).toEqual([
      {
        kind: 'note',
        text: 'The plan first.\n```json\n{"steps":[1]}\n```',
      },
      {
        kind: 'step',
        tool: 'web_search',
        input: '{"query":"a"}',
        closed: true,
      },
      { kind: 'note', text: 'One more source.' },
      {
        kind: 'step',
        tool: 'WebFetch',
        input: '{"url":"https://aws.amazon.com/"}',
        closed: true,
      },
    ]);
    expect(answer).toBe('The report.');
  });

  it('leaves a final report that comes before a tool call to the end', () => {
    const { trace, answer } = run([
      { messageStart: { role: 'assistant' } },
      text('<final_report>Draft'),
      ...toolCall('web_search', '{"query":"a"}'),
      text(' done.</final_report>\n'),
      { contentBlockStop: {} },
    ]);
    expect(answer).toBe('Draft done.');
    expect(trace).not.toContain('final_report');
  });
});
