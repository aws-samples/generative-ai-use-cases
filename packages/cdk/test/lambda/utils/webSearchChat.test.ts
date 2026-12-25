import { StreamingChunk, UnrecordedMessage } from 'generative-ai-use-cases';

const mockSend = jest.fn();
jest.mock('../../../lambda/utils/bedrockClient', () => ({
  initBedrockRuntimeClient: jest.fn(async () => ({ send: mockSend })),
}));
const mockSearch = jest.fn();
jest.mock('../../../lambda/utils/webSearch', () => ({
  MAX_QUERY_LENGTH: 200,
  invokeWebSearch: (...args: unknown[]) => mockSearch(...args),
}));

const MODEL_ID = 'global.anthropic.claude-sonnet-5-5';
const model = {
  type: 'bedrock' as const,
  modelId: MODEL_ID,
  region: 'ap-northeast-1',
};
const messages: UnrecordedMessage[] = [
  { role: 'system', content: 'You are a helpful assistant.' },
  { role: 'user', content: 'What is the tuna price today?' },
];

const originalEnv = process.env;
beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  process.env = {
    ...originalEnv,
    WEB_SEARCH_ENABLED: 'true',
    MODEL_REGION: 'ap-northeast-1',
    MODEL_IDS: JSON.stringify([
      { modelId: MODEL_ID, region: 'ap-northeast-1' },
    ]),
  };
});
afterAll(() => {
  process.env = originalEnv;
});

const load = () => import('../../../lambda/utils/webSearchChat');

// A ConverseStream response that writes `text` and then, if given, asks for searches
const streamOf = (text: string, queries: string[] = []) => ({
  stream: (async function* () {
    if (text) {
      yield { contentBlockStart: { contentBlockIndex: 0, start: {} } };
      yield { contentBlockDelta: { contentBlockIndex: 0, delta: { text } } };
    }
    for (const [i, query] of queries.entries()) {
      const index = i + 1;
      yield {
        contentBlockStart: {
          contentBlockIndex: index,
          start: { toolUse: { toolUseId: `t${index}`, name: 'web_search' } },
        },
      };
      yield {
        contentBlockDelta: {
          contentBlockIndex: index,
          delta: { toolUse: { input: JSON.stringify({ query }) } },
        },
      };
    }
    yield {
      messageStop: { stopReason: queries.length > 0 ? 'tool_use' : 'end_turn' },
    };
    yield {
      metadata: {
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      },
    };
  })(),
});

const run = async (msgs = messages) => {
  const { invokeWebSearchStream } = await load();
  const chunks: StreamingChunk[] = [];
  for await (const c of invokeWebSearchStream(model, msgs, {
    genu: 'genu',
  })) {
    chunks.push(JSON.parse(c));
  }
  return chunks;
};
const textOf = (chunks: StreamingChunk[]) => chunks.map((c) => c.text).join('');

describe('isWebSearchRequest', () => {
  it('takes only /web-search requests on Claude when enabled', async () => {
    const { isWebSearchRequest } = await load();
    expect(isWebSearchRequest(model, '/web-search')).toBe(true);
    expect(isWebSearchRequest(model, '/web-search/abc')).toBe(true);
    expect(isWebSearchRequest(model, '/chat')).toBe(false);
    expect(isWebSearchRequest(model, '/web-searching')).toBe(false);
    expect(
      isWebSearchRequest(
        { ...model, modelId: 'global.amazon.nova-2-lite-v1:0' },
        '/web-search'
      )
    ).toBe(false);
    process.env.WEB_SEARCH_ENABLED = 'false';
    expect(isWebSearchRequest(model, '/web-search')).toBe(false);
  });
});

describe('invokeWebSearchStream', () => {
  it('answers without searching when the model does not ask', async () => {
    mockSend.mockResolvedValueOnce(streamOf('Hello!'));
    const chunks = await run();
    expect(textOf(chunks)).toBe('Hello!');
    expect(mockSearch).not.toHaveBeenCalled();
    expect(chunks.at(-1)?.stopReason).toBe('end_turn');
    // The request carried the tool and the search instructions
    const input = mockSend.mock.calls[0][0].input;
    expect(input.toolConfig.tools[0].toolSpec.name).toBe('web_search');
    expect(JSON.stringify(input.system)).toContain('web_search_instructions');
    expect(input.requestMetadata).toEqual({ genu: 'genu' });
  });

  it('searches, sends the results back and lists only the cited sources', async () => {
    mockSend
      .mockResolvedValueOnce(streamOf('', ['tuna price']))
      .mockResolvedValueOnce(streamOf('About 2,000 yen per kg[^1].'));
    mockSearch.mockResolvedValueOnce([
      {
        title: 'Tuna market',
        url: 'https://example.com/a',
        publishedAt: new Date('2026-11-17T00:00:00Z'),
        text: 'Price ¥2,053/kg',
      },
      { title: 'Other', url: 'https://example.com/b', text: 'unrelated' },
    ]);
    const chunks = await run();

    expect(mockSearch).toHaveBeenCalledWith('tuna price', 5, []);
    expect(chunks.some((c) => c.trace?.includes('tuna price'))).toBe(true);
    // The second call carries the tool use and its result
    const second = mockSend.mock.calls[1][0].input.messages;
    expect(second.at(-2).content[0].toolUse.input).toEqual({
      query: 'tuna price',
    });
    expect(second.at(-1).content[0].toolResult.content[0].text).toContain(
      'https://example.com/a'
    );
    // Footnotes: only result 1, which the answer cites
    const text = textOf(chunks);
    expect(text).toContain(
      '[^1]: [Tuna market](https://example.com/a) (2026-11-17)'
    );
    expect(text).not.toContain('example.com/b');
    // Usage of both calls goes to the browser
    expect(chunks.filter((c) => c.metadata).length).toBe(2);
  });

  it('stops searching at the limit and tells the model so', async () => {
    mockSend
      .mockResolvedValueOnce(streamOf('', ['a', 'b', 'c', 'd', 'e', 'f']))
      .mockResolvedValueOnce(streamOf('Done.'));
    mockSearch.mockResolvedValue([]);
    await run();
    expect(mockSearch).toHaveBeenCalledTimes(5);
    const results = mockSend.mock.calls[1][0].input.messages.at(-1).content;
    expect(results[5].toolResult.status).toBe('error');
    expect(results[5].toolResult.content[0].text).toContain('limit');
  });

  it('leaves out the excluded domains in every search', async () => {
    process.env.WEB_SEARCH_EXCLUDE_DOMAINS = '["example.com"]';
    mockSend
      .mockResolvedValueOnce(streamOf('', ['news']))
      .mockResolvedValueOnce(streamOf('Done.'));
    mockSearch.mockResolvedValue([]);
    await run();
    expect(mockSearch).toHaveBeenCalledWith('news', 5, ['example.com']);
  });

  it('keeps answering when the search fails', async () => {
    mockSend
      .mockResolvedValueOnce(streamOf('', ['news']))
      .mockResolvedValueOnce(streamOf('I could not search the web.'));
    mockSearch.mockRejectedValueOnce(new Error('Web search failed (500)'));
    const chunks = await run();
    const results = mockSend.mock.calls[1][0].input.messages.at(-1).content;
    expect(results[0].toolResult.status).toBe('error');
    expect(textOf(chunks)).toContain('could not search');
    expect(chunks.at(-1)?.stopReason).toBe('end_turn');
  });

  it('tells the model to answer on the last call, and ends with an error if it does not', async () => {
    mockSend.mockImplementation(async () => streamOf('', ['again']));
    mockSearch.mockResolvedValue([]);
    const chunks = await run();
    expect(mockSend).toHaveBeenCalledTimes(4);
    const last = mockSend.mock.calls[3][0].input.messages;
    expect(JSON.stringify(last)).toContain('Do not search again');
    expect(chunks.at(-1)?.stopReason).toBe('error');
  });

  it('reports a Bedrock error with an error code', async () => {
    mockSend.mockRejectedValueOnce(
      Object.assign(new Error('Too many requests'), {
        name: 'ThrottlingException',
      })
    );
    const chunks = await run();
    expect(chunks.at(-1)?.stopReason).toBe('error');
  });
});

describe('footnotes and results', () => {
  it('numbers results once per URL and keeps the extract short', async () => {
    const { registerResults } = await load();
    const sources: { n: number; title: string; url: string }[] = [];
    registerResults([{ title: 'A', url: 'https://a', text: 'x' }], sources);
    const second = registerResults(
      [
        { title: 'A again', url: 'https://a', text: 'y' },
        { title: 'B', url: 'https://b', text: 'z' },
      ],
      sources
    );
    expect(sources.map((s) => s.n)).toEqual([1, 2]);
    expect(second).toContain('number="1"');
    expect(second).toContain('number="2"');
    expect(second).not.toContain('Published');
    const first = registerResults(
      [{ title: 'A', url: 'https://a', text: 'x'.repeat(3000) }],
      []
    );
    expect(first).toContain(`\n${'x'.repeat(2000)}\n`);
  });

  it('keeps the link of a source whose title or URL has brackets', async () => {
    const { footnotes } = await load();
    expect(
      footnotes('Claim[^1].', [
        { n: 1, title: '[PDF] A', url: 'https://a/b_(c)' },
      ])
    ).toContain('[^1]: [PDF  A](https://a/b_%28c%29)');
  });

  it('ignores citations of numbers that were never given', async () => {
    const { footnotes } = await load();
    expect(
      footnotes('Claim[^9].', [{ n: 1, title: 'A', url: 'https://a' }])
    ).toBe('');
  });
});

describe('FootnoteDefinitionFilter', () => {
  const runFilter = async (parts: string[]) => {
    const { FootnoteDefinitionFilter } = await load();
    const f = new FootnoteDefinitionFilter();
    return parts.map((p) => f.push(p)).join('') + f.flush();
  };

  it('drops the definitions the model writes, however they are split', async () => {
    expect(
      await runFilter([
        'Answer[^1].\n\n[',
        '^1',
        ']: https://x\n[^2]: http',
        's://y',
      ])
    ).toBe('Answer[^1].\n\n');
  });

  it('keeps text that only starts like a footnote', async () => {
    expect(await runFilter(['[^1] is cited', ' here.\n', '[link](u)'])).toBe(
      '[^1] is cited here.\n[link](u)'
    );
  });

  it('streams ordinary text without holding it back', async () => {
    const { FootnoteDefinitionFilter } = await load();
    const f = new FootnoteDefinitionFilter();
    expect(f.push('Hello')).toBe('Hello');
    expect(f.push(' world')).toBe(' world');
  });
});
