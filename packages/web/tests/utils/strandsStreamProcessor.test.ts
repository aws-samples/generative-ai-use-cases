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

// What a Strands agent's processed events add up to: the answer, the trace,
// and the text moved from the answer to the trace, as the chat applies them
const runStrands = (events: object[]) => {
  const processor = new StrandsStreamProcessor();
  let trace = '';
  let answer = '';
  for (const event of events) {
    const result = processor.processEvent(JSON.stringify({ event }));
    if (result?.moveToTrace && answer.endsWith(result.moveToTrace)) {
      answer = answer.slice(0, -result.moveToTrace.length);
      trace += `${result.moveToTrace.trim()}\n`;
    }
    trace += result?.trace ?? '';
    answer += result?.text ?? '';
  }
  return { trace, answer };
};

describe('StrandsStreamProcessor for a Strands agent', () => {
  it('moves the text written before a tool call from the answer to the notes', () => {
    const { trace, answer } = runStrands([
      { messageStart: { role: 'assistant' } },
      text('Let me check '),
      text('the docs.'),
      { contentBlockStop: {} },
      ...toolCall('search_documentation', '{"search_phrase":"S3"}'),
      { messageStart: { role: 'assistant' } },
      text('S3 Vectors stores vectors.'),
      { contentBlockStop: {} },
    ]);

    expect(parseTrace(trace)).toEqual([
      { kind: 'note', text: 'Let me check the docs.' },
      {
        kind: 'step',
        tool: 'search_documentation',
        input: '{"search_phrase":"S3"}',
        closed: true,
      },
    ]);
    expect(answer).toBe('S3 Vectors stores vectors.\n');
  });

  it('moves nothing when the call comes first', () => {
    const processor = new StrandsStreamProcessor();
    const [start] = toolCall('time', '{}');
    const result = processor.processEvent(JSON.stringify({ event: start }));
    expect(result).toEqual({ text: '', trace: '```time\n' });
  });
});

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
