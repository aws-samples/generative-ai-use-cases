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

const ev = (event: object) => JSON.stringify({ event });
const textEvent = (t: string) =>
  ev({ contentBlockDelta: { delta: { text: t } } });
const textStart = () => ev({ contentBlockStart: { start: { text: '' } } });
const stop = () => ev({ contentBlockStop: {} });
const toolStart = (name: string) =>
  ev({ contentBlockStart: { start: { toolUse: { name, toolUseId: 't1' } } } });
const toolInput = (input: string) =>
  ev({ contentBlockDelta: { delta: { toolUse: { input } } } });

const runEvents = (p: StrandsStreamProcessor, events: string[]) => {
  let content = '';
  let trace = '';
  for (const e of events) {
    const r = p.processEvent(e);
    if (!r) continue;
    content += r.text;
    trace += r.trace ?? '';
  }
  return { content, trace };
};

describe('StrandsStreamProcessor: research agent without report tags', () => {
  it('gives its last text as the answer, not as a note, when no report tags came', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content, trace } = runEvents(p, [
      textStart(),
      textEvent('Plan: search'),
      stop(),
      toolStart('web_search'),
      toolInput('{"query":"x"}'),
      stop(),
      textStart(),
      textEvent('Final findings without tags'),
      stop(),
      ev({ messageStop: { stopReason: 'end_turn' } }),
    ]);
    expect(trace).toContain('Plan: search');
    expect(trace).toContain('web_search');
    expect(trace).not.toContain('Final findings');
    expect(content).toBe('');
    expect(p.finish()).toEqual({ text: 'Final findings without tags' });
  });

  it('gives its last text as the answer when the notes come before tool calls', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content, trace } = runEvents(p, [
      textEvent('Plan: search'),
      toolStart('web_search'),
      toolInput('{"query":"x"}'),
      stop(),
      textEvent('Final findings without tags'),
      stop(),
      ev({ messageStop: { stopReason: 'end_turn' } }),
    ]);
    expect(parseTrace(trace)[0]).toEqual({
      kind: 'note',
      text: 'Plan: search',
    });
    expect(trace).not.toContain('Final findings');
    expect(content).toBe('');
    expect(p.finish()).toEqual({ text: 'Final findings without tags' });
  });

  it('gives the report as the answer and nothing more when the report came', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content } = runEvents(p, [
      textStart(),
      textEvent('<final_report>Report</final_report>'),
      stop(),
    ]);
    expect(content).toBe('Report');
    expect(p.finish()).toBeNull();
  });

  it('keeps a note after the report in the trace', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content } = runEvents(p, [
      textStart(),
      textEvent('<final_report>Report</final_report>'),
      stop(),
      textStart(),
      textEvent('Done.'),
      stop(),
    ]);
    expect(content).toBe('Report');
    expect(p.finish()).toEqual({ text: '', trace: 'Done.' });
  });
});

describe('StrandsStreamProcessor: other agents', () => {
  it('shows the text as it comes and leaves nothing for the end', () => {
    const p = new StrandsStreamProcessor();
    const { content } = runEvents(p, [textStart(), textEvent('Hello'), stop()]);
    expect(content).toBe('Hello\n');
    expect(p.finish()).toBeNull();
  });
});
