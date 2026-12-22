/* eslint-disable i18nhelper/no-jp-string */
import { parseS3ObjectUrl } from '@generative-ai-use-cases/common';
import { ApiInterface, Model } from 'generative-ai-use-cases';

process.env.MODEL_REGION = 'ap-northeast-1';
process.env.BUILTIN_AGENTS_JSON = JSON.stringify([
  { displayName: 'TestAgent', agentId: 'AGENT', aliasId: 'ALIAS' },
]);

const mockSend = jest.fn();
jest.mock('../../../lambda/utils/bedrockClient', () => ({
  initBedrockAgentClient: async () => ({
    send: async () => ({ agentAlias: {}, actionGroupSummaries: [] }),
  }),
  initBedrockAgentRuntimeClient: async () => ({
    send: (...args: unknown[]) => mockSend(...args),
  }),
}));
jest.mock('uuid', () => ({ v4: () => 'uuid' }));
jest.mock('../../../lambda/utils/auth', () => ({
  verifyToken: async () => ({ sub: 'user' }),
}));

type Reference = {
  location?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

let ragChat: ApiInterface;
let agentChat: ApiInterface;
let searchDocuments: (event: object) => Promise<unknown>;
beforeAll(async () => {
  ragChat = (await import('../../../lambda/utils/bedrockKbApi')).default;
  agentChat = (await import('../../../lambda/utils/bedrockAgentApi')).default;
  searchDocuments = (await import('../../../lambda/searchDocumentsForAgent'))
    .handler;
});

const PAGE = { 'x-amz-bedrock-kb-document-page-number': 3 };
const s3Reference = (uri: string): Reference => ({
  location: { type: 'S3', s3Location: { uri } },
  metadata: PAGE,
});

const answer = async (api: ApiInterface, response: object) => {
  mockSend.mockResolvedValue(response);
  const model = { modelId: 'TestAgent', sessionId: 's' } as Model;
  const messages = [{ role: 'user' as const, content: 'q' }];
  let text = '';
  let trace = '';
  for await (const chunk of api.invokeStream(model, messages, 'id')) {
    const parsed = JSON.parse(chunk);
    text += parsed.text ?? '';
    trace += parsed.trace ?? '';
  }
  return { text, trace };
};

const ragFootnote = async (ref: Reference) => {
  const stream = (async function* () {
    yield { output: { text: 'An answer.' } };
    yield { citation: { retrievedReferences: [ref] } };
  })();
  return (await answer(ragChat, { stream })).text;
};

const agentFootnote = async (ref: Reference) => {
  const completion = (async function* () {
    yield {
      chunk: {
        bytes: new TextEncoder().encode('An answer.'),
        attribution: { citations: [{ retrievedReferences: [ref] }] },
      },
    };
  })();
  return (await answer(agentChat, { completion })).text;
};

const agentTrace = async (ref: Reference) => {
  const completion = (async function* () {
    yield {
      trace: {
        trace: {
          orchestrationTrace: {
            observation: {
              knowledgeBaseLookupOutput: { retrievedReferences: [ref] },
            },
          },
        },
      },
    };
  })();
  return (await answer(agentChat, { completion })).trace;
};

const agentSearch = async (ref: Reference) => {
  mockSend.mockResolvedValue({ retrievalResults: [ref] });
  const { results } = (await searchDocuments({ query: 'q' })) as {
    results: { title: string; url: string }[];
  };
  return `[${results[0].title}](${results[0].url})`;
};

const readLink = (markdown: string) => {
  const link = /\[([^[\]]+)\]\(([^\s()]+)\)\s*$/.exec(markdown);
  if (!link) throw new Error(`Not a complete link: ${markdown}`);
  const [uri, anchor] = link[2].split('#');
  return { title: link[1], uri, anchor, key: parseS3ObjectUrl(uri)?.key };
};

const paths = [
  ['RAG chat footnote', ragFootnote, '(3 page)'],
  ['Agent Builder search', agentSearch, ''],
  ['Bedrock Agent footnote', agentFootnote, '(p.3)'],
  ['Bedrock Agent trace', agentTrace, '(p.3)'],
] as const;

const keys = [
  'docs/plain.pdf',
  'plain.pdf',
  'docs/日本語/規程.pdf',
  'docs/全角　スペース/規程 (改訂).pdf',
  'docs/my file.pdf',
  'docs/HR Policies/leave.pdf',
  'docs/C#/intro.pdf',
  'docs/a#1.pdf',
  'docs/100%club/a.pdf',
  'docs/100%club.pdf',
  'docs/100%/a.pdf',
  'docs/what?/a.pdf',
  'docs/what?.pdf',
  'docs/a)1.pdf',
  'docs/(old) plans/a.pdf',
  'docs/a+b/c+d.pdf',
  'docs/literal%20name/a%20b.pdf',
  'docs//empty/a.pdf',
  '/leading/a.pdf',
  'a.pdf/a.pdf',
  "docs/it's & co;=,@$!*/a.pdf",
];
const fileName = (key: string) => key.split('/').pop() as string;

describe.each(paths)('%s (#1964)', (_, linkOf, pageLabel) => {
  const isRag = linkOf === ragFootnote || linkOf === agentSearch;
  const titleOf = (key: string) =>
    (isRag ? fileName(key).replace(/\.pdf$/, '') : fileName(key)) + pageLabel;

  test.each(keys)('opens s3://bucket/%s', async (key) => {
    const link = readLink(await linkOf(s3Reference(`s3://bucket/${key}`)));
    expect(link).toMatchObject({
      key,
      title: titleOf(key),
      anchor: 'page=3',
    });
  });
});

describe('RAG chat footnote of an https URL', () => {
  const encode = (key: string) =>
    key.split('/').map(encodeURIComponent).join('/');
  const hosts = [
    'https://bucket.s3.ap-northeast-1.amazonaws.com/',
    'https://s3.ap-northeast-1.amazonaws.com/bucket/',
  ];
  // A literal %20 in an unencoded URL cannot be told from an encoded space
  const names = keys.filter((key) => !key.includes('%20'));

  test.each(hosts.flatMap((host) => names.map((key) => [host, key])))(
    'opens %s%s, encoded or not',
    async (host, key) => {
      const encoded = readLink(
        await ragFootnote(s3Reference(host + encode(key)))
      );
      const raw = readLink(await ragFootnote(s3Reference(host + key)));
      expect(encoded.key).toBe(key);
      expect(encoded.title).toContain(fileName(key).replace(/\.pdf$/, ''));
      expect(raw).toEqual(encoded);
    }
  );

  test('keeps an encoded percent sign that is part of the name', async () => {
    const link = await ragFootnote(s3Reference(`${hosts[0]}docs/a%2520b.pdf`));
    expect(readLink(link).key).toBe('docs/a%20b.pdf');
  });

  test('keeps the query and encoding of a page outside S3', async () => {
    const page = 'https://example.com/My%20Docs/view?id=a/b&lang=ja';
    const link = readLink(await ragFootnote(s3Reference(page)));
    expect(link.uri).toBe(page);
  });
});

test('a source known only by its metadata opens too', async () => {
  const link = await ragFootnote({
    metadata: {
      'x-amz-bedrock-kb-source-uri': 's3://bucket/docs/100%club/a b.pdf',
    },
  });
  expect(readLink(link).key).toBe('docs/100%club/a b.pdf');
});

test('a web page in the Bedrock Agent trace keeps its URL', async () => {
  const url = 'https://example.com/My%20Docs/view?id=a%20b';
  const trace = await agentTrace({
    location: { type: 'WEB', webLocation: { url } },
  });
  expect(readLink(trace).uri).toBe(url);
});
