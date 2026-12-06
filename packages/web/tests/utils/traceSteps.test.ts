import { describe, it, expect } from 'vitest';
import {
  countSteps,
  describeStep,
  detailLink,
  hasSteps,
  parseTrace,
  toolName,
} from '../../src/utils/traceSteps';

describe('parseTrace', () => {
  it('reads tool calls as steps and the text between them as notes', () => {
    const trace =
      '\nCheck the official announcement first.\n\n```mcp__agentcore-web-search__web_search\n{"query": "AgentCore"}\n```\n' +
      '\nThe numbers differ, so look at one more source.\n\n```mcp__aws-knowledge-mcp-server__aws___read_documentation\n{"url": "https://docs';
    expect(parseTrace(trace)).toEqual([
      { kind: 'note', text: 'Check the official announcement first.' },
      {
        kind: 'step',
        tool: 'mcp__agentcore-web-search__web_search',
        input: '{"query": "AgentCore"}',
        closed: true,
      },
      {
        kind: 'note',
        text: 'The numbers differ, so look at one more source.',
      },
      {
        kind: 'step',
        tool: 'mcp__aws-knowledge-mcp-server__aws___read_documentation',
        input: '{"url": "https://docs',
        closed: false,
      },
    ]);
  });

  it('reads a note that runs straight into the next tool call', () => {
    // As the research agent writes its trace
    expect(
      parseTrace(
        'Search the pricing first.```web_search\n{"query":"S3"}\n```\n'
      )
    ).toEqual([
      { kind: 'note', text: 'Search the pricing first.' },
      {
        kind: 'step',
        tool: 'web_search',
        input: '{"query":"S3"}',
        closed: true,
      },
    ]);
  });

  it('reads a saved trace of tool calls written one after another', () => {
    const items = parseTrace('```time\n{}\n```\n```time\n{}\n```\n');
    expect(items.filter((i) => i.kind === 'step')).toHaveLength(2);
  });

  it('reads a tool call that runs straight on from the text before it', () => {
    expect(
      parseTrace('Check the official page.```web_search\n{"query":"x"}\n```\n')
    ).toEqual([
      { kind: 'note', text: 'Check the official page.' },
      {
        kind: 'step',
        tool: 'web_search',
        input: '{"query":"x"}',
        closed: true,
      },
    ]);
  });

  it('keeps a code example in the notes rather than reading it as a step', () => {
    const items = parseTrace(
      'For example:\n```python\nprint(1)\n```\nThen search.\n```web_search\n{"query":"y"}\n```\n'
    );
    expect(items.filter((i) => i.kind === 'step')).toEqual([
      {
        kind: 'step',
        tool: 'web_search',
        input: '{"query":"y"}',
        closed: true,
      },
    ]);
    expect(items[0]).toEqual({
      kind: 'note',
      text: 'For example:\n```python\nprint(1)\n```\nThen search.',
    });
  });

  it('leaves backticks inside a tool input alone', () => {
    const input = '{"code": "s = \'```\'; print(s)"}';
    expect(parseTrace('```execute_code\n' + input + '\n```\n')).toEqual([
      { kind: 'step', tool: 'execute_code', input, closed: true },
    ]);
  });

  it('keeps a JSON example in the notes rather than reading it as a step', () => {
    const items = parseTrace(
      'The result looks like:\n```json\n{"id":1}\n```\nso I will search.```web_search\n{"query":"x"}\n```\n'
    );
    expect(items.filter((i) => i.kind === 'step')).toEqual([
      {
        kind: 'step',
        tool: 'web_search',
        input: '{"query":"x"}',
        closed: true,
      },
    ]);
    expect(items[0]).toEqual({
      kind: 'note',
      text: 'The result looks like:\n```json\n{"id":1}\n```\nso I will search.',
    });
  });

  it('reads a tool call that runs straight on from the fence of a code block', () => {
    // A note that ends with a code block, then the next call with no line
    // break between them
    const items = parseTrace(
      'Plan:\n```json\n[{"step":1}]\n``````tavily_search\n{"query":"a"}\n```\n'
    );
    expect(items).toEqual([
      { kind: 'note', text: 'Plan:\n```json\n[{"step":1}]\n```' },
      {
        kind: 'step',
        tool: 'tavily_search',
        input: '{"query":"a"}',
        closed: true,
      },
    ]);
  });

  it('reads a tool named like a language in another case as a step', () => {
    // The research agent's Bash tool, next to a bash example in its notes
    const items = parseTrace(
      '```Bash\n{"command":"ls"}\n```\nFor example:\n```bash\nls\n```\n'
    );
    expect(items).toEqual([
      { kind: 'step', tool: 'Bash', input: '{"command":"ls"}', closed: true },
      { kind: 'note', text: 'For example:\n```bash\nls\n```' },
    ]);
  });

  it('reads a tool call after a code block that was never closed', () => {
    const items = parseTrace(
      'For example:\n```python\nprint(1)\n```web_search\n{"query":"y"}\n```\n'
    );
    expect(items).toEqual([
      { kind: 'note', text: 'For example:\n```python\nprint(1)' },
      {
        kind: 'step',
        tool: 'web_search',
        input: '{"query":"y"}',
        closed: true,
      },
    ]);
  });

  it('finds no steps in a trace without tool calls', () => {
    expect(hasSteps(parseTrace('Thinking about the question'))).toBe(false);
    expect(hasSteps(parseTrace(''))).toBe(false);
  });
});

describe('describeStep', () => {
  it('names the tool without its MCP server', () => {
    expect(
      toolName('mcp__aws-knowledge-mcp-server__aws___search_documentation')
    ).toBe('aws___search_documentation');
    expect(toolName('web_search')).toBe('web_search');
  });

  it('describes common tools in plain words with what they worked on', () => {
    expect(
      describeStep(
        'mcp__agentcore-web-search__web_search',
        '{"query":"Hokkaido tourism"}'
      )
    ).toEqual({ key: 'web_search', detail: 'Hokkaido tourism' });
    expect(
      describeStep(
        'mcp__aws-knowledge-mcp-server__aws___search_documentation',
        '{"search_phrase":"AgentCore Browser"}'
      )
    ).toEqual({ key: 'search_aws_docs', detail: 'AgentCore Browser' });
    expect(describeStep('ToolSearch', '{"query":"select:x"}')).toEqual({
      key: 'prepare_tools',
    });
    expect(
      describeStep('WebFetch', '{"url":"https://aws.amazon.com/s3/pricing/"}')
    ).toEqual({
      key: 'read_page',
      detail: 'https://aws.amazon.com/s3/pricing/',
    });
  });

  it('finds the page the AWS documentation tool reads', () => {
    expect(
      describeStep(
        'mcp__aws-knowledge-mcp-server__aws___read_documentation',
        '{"requests": [{"url": "https://aws.amazon.com/s3/pricing/", "max_length": 10000}]}'
      )
    ).toEqual({
      key: 'read_aws_docs',
      detail: 'https://aws.amazon.com/s3/pricing/',
    });
  });

  it('shows the first page of a tool that reads several', () => {
    expect(
      describeStep(
        'mcp__tavily-remote-mcp__tavily_extract',
        '{"urls":["https://aws.amazon.com/s3/","https://aws.amazon.com/ec2/"]}'
      )
    ).toEqual({ key: 'read_page', detail: 'https://aws.amazon.com/s3/' });
  });

  it('does not read a tool as reading a page only because its name has extract', () => {
    expect(describeStep('extract_text', '{"file":"a.pdf"}').key).toBe('other');
  });

  it('falls back to the tool name and its first text argument', () => {
    expect(describeStep('mcp__x__lookup_order', '{"order_id":"A-1"}')).toEqual({
      key: 'other',
      tool: 'lookup_order',
      detail: 'A-1',
    });
  });

  it('copes with input that is still streaming in', () => {
    expect(describeStep('web_search', '{"query": "Hok')).toEqual({
      key: 'web_search',
      detail: undefined,
    });
  });
});

describe('detailLink', () => {
  it('reads a web address as its host and the whole address', () => {
    expect(detailLink('https://aws.amazon.com/new/?a=1')).toEqual({
      href: 'https://aws.amazon.com/new/?a=1',
      host: 'aws.amazon.com',
    });
  });

  it('leaves other text and other kinds of address alone', () => {
    expect(detailLink('AgentCore pricing')).toBeUndefined();
    expect(detailLink('javascript:alert(1)')).toBeUndefined();
    expect(detailLink(undefined)).toBeUndefined();
  });
});

describe('countSteps', () => {
  it('counts the steps without getting the tools ready', () => {
    const items = parseTrace(
      '```ToolSearch\n{"query":"select:x"}\n```\n' +
        'A note.\n' +
        '```web_search\n{"query":"a"}\n```\n' +
        '```ToolSearch\n{"query":"select:y"}\n```\n' +
        '```web_search\n{"query":"b"}\n```\n'
    );
    expect(countSteps(items)).toBe(2);
  });
});
