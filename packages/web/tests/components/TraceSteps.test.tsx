import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { text?: string; tool?: string }) =>
      options?.text !== undefined ? `“${options.text}”` : key,
  }),
}));

// The notes go through the Markdown renderer, tested on its own
vi.mock('../../src/components/Markdown', () => ({
  default: ({ children }: { children: string }) => (
    <div data-testid="note-markdown">{children}</div>
  ),
}));

import TraceSteps from '../../src/components/TraceSteps';
import { TraceItem } from '../../src/utils/traceSteps';

const items: TraceItem[] = [
  {
    kind: 'step',
    tool: 'ToolSearch',
    input: '{"query":"select:x"}',
    closed: true,
  },
  {
    kind: 'step',
    tool: 'mcp__agentcore-web-search__web_search',
    input: '{"query":"AgentCore pricing"}',
    closed: true,
  },
  { kind: 'note', text: 'Check the official page.' },
  {
    kind: 'step',
    tool: 'WebFetch',
    input: '{"url":"https://aws.amazon.com/bedrock/agentcore/pricing/?trk=x"}',
    closed: false,
  },
];

describe('TraceSteps', () => {
  it('shows the query in quotes and a web address as a link to its host', () => {
    render(<TraceSteps items={items} loading />);
    expect(screen.getByText('“AgentCore pricing”')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'aws.amazon.com' });
    expect(link.getAttribute('href')).toBe(
      'https://aws.amazon.com/bedrock/agentcore/pricing/?trk=x'
    );
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('marks the last step as running until the answer is being written', () => {
    const { rerender } = render(<TraceSteps items={items} loading />);
    expect(screen.getAllByText('trace_step.running')).toHaveLength(1);
    // the answer has started: every step is done
    rerender(<TraceSteps items={items} loading answering />);
    expect(screen.queryByText('trace_step.running')).toBeNull();
    // the run is over
    rerender(<TraceSteps items={items} loading={false} />);
    expect(screen.queryByText('trace_step.running')).toBeNull();
  });

  it('marks the last step as running even when its input has all arrived', () => {
    // the research agent sends a tool call's input in one piece, and the
    // tool runs after that
    const closed = items.map((item) =>
      item.kind === 'step' ? { ...item, closed: true } : item
    );
    render(<TraceSteps items={closed} loading />);
    expect(screen.getAllByText('trace_step.running')).toHaveLength(1);
  });

  it('keeps the input closed until its button is pressed', () => {
    render(<TraceSteps items={items} />);
    expect(screen.queryByText('{"query":"AgentCore pricing"}')).toBeNull();
    const buttons = screen.getAllByRole('button', { name: 'trace_step.input' });
    fireEvent.click(buttons[0]);
    expect(screen.getByText('{"query":"AgentCore pricing"}')).toBeTruthy();
    expect(buttons[0].getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the tool preparation quietly, without an input button', () => {
    render(<TraceSteps items={items} />);
    expect(screen.getByText('trace_step.prepare_tools')).toBeTruthy();
    // web search and the page read have inputs; the preparation does not
    expect(
      screen.getAllByRole('button', { name: 'trace_step.input' })
    ).toHaveLength(2);
  });

  it('shows the notes between the steps, as Markdown', () => {
    render(<TraceSteps items={items} />);
    expect(screen.getByTestId('note-markdown').textContent).toBe(
      'Check the official page.'
    );
  });
});
