import { describe, it, expect } from 'vitest';
import { StrandsStreamProcessor } from '../../src/utils/strandsUtils';

const ev = (event: object) => JSON.stringify({ event });
const text = (t: string) => ev({ contentBlockDelta: { delta: { text: t } } });
const textStart = () => ev({ contentBlockStart: { start: { text: '' } } });
const stop = () => ev({ contentBlockStop: {} });
const toolStart = (name: string) =>
  ev({ contentBlockStart: { start: { toolUse: { name, toolUseId: 't1' } } } });
const toolInput = (input: string) =>
  ev({ contentBlockDelta: { delta: { toolUse: { input } } } });

const run = (p: StrandsStreamProcessor, events: string[]) => {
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

describe('StrandsStreamProcessor: research agent', () => {
  it('gives its last text as the answer, not as a note, when no report tags came', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content, trace } = run(p, [
      textStart(),
      text('Plan: search'),
      stop(),
      toolStart('web_search'),
      toolInput('{"query":"x"}'),
      stop(),
      textStart(),
      text('Final findings without tags'),
      stop(),
      ev({ messageStop: { stopReason: 'end_turn' } }),
    ]);
    expect(trace).toContain('Plan: search');
    expect(trace).toContain('web_search');
    expect(trace).not.toContain('Final findings');
    expect(content).toBe('');
    expect(p.finish()).toEqual({ text: 'Final findings without tags' });
  });

  it('gives the report as the answer and nothing more when the report came', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content } = run(p, [
      textStart(),
      text('<final_report>Report</final_report>'),
      stop(),
    ]);
    expect(content).toBe('Report');
    expect(p.finish()).toBeNull();
  });

  it('keeps a note after the report in the trace', () => {
    const p = new StrandsStreamProcessor();
    p.setResearchAgent(true);
    const { content } = run(p, [
      textStart(),
      text('<final_report>Report</final_report>'),
      stop(),
      textStart(),
      text('Done.'),
      stop(),
    ]);
    expect(content).toBe('Report');
    expect(p.finish()).toEqual({ text: '', trace: 'Done.' });
  });
});

describe('StrandsStreamProcessor: other agents', () => {
  it('shows the text as it comes and leaves nothing for the end', () => {
    const p = new StrandsStreamProcessor();
    const { content } = run(p, [textStart(), text('Hello'), stop()]);
    expect(content).toBe('Hello\n');
    expect(p.finish()).toBeNull();
  });
});
