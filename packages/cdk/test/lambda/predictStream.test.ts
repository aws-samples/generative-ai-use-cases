import './fileRoutesEnv';
import { PredictRequest } from 'generative-ai-use-cases';
import { verifyToken } from '../../lambda/utils/auth';

// predictStream registers its handler through the Lambda streaming runtime.
(globalThis as unknown as { awslambda: unknown }).awslambda = {
  streamifyResponse: (f: unknown) => f,
};
jest.mock('uuid', () => ({ v4: () => 'test-uuid' }));
jest.mock('../../lambda/utils/api', () => ({ __esModule: true, default: {} }));
jest.mock('../../lambda/utils/models', () => ({ defaultModel: {} }));
jest.mock('../../lambda/utils/auth');
jest.mock('../../lambda/repository', () => ({ recordTokenUsage: jest.fn() }));
const s3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => ({
  ...jest.requireActual('@aws-sdk/client-s3'),
  S3Client: jest.fn().mockImplementation(() => ({ send: s3Send })),
}));

const invokeWebSearchStream = jest.fn();
jest.mock('../../lambda/utils/webSearchChat', () => ({
  ...jest.requireActual('../../lambda/utils/webSearchChat'),
  invokeWebSearchStream: (...args: unknown[]) => invokeWebSearchStream(...args),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const predictStream = require('../../lambda/predictStream');
const { handler, s3ReferencesAllowed, usageInChunks } = predictStream;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const api = require('../../lambda/utils/api').default;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { recordTokenUsage } = require('../../lambda/repository');

const BUCKET = 'file-bucket';
const video = (uri: string): PredictRequest => ({
  id: 'x',
  idToken: 'token',
  messages: [
    {
      role: 'user',
      content: 'describe',
      extraData: [
        {
          type: 'video',
          name: 'v.mp4',
          source: { type: 's3', mediaType: 'video/mp4', data: uri },
        },
      ],
    },
  ],
});

beforeEach(() => {
  jest.clearAllMocks();
  (verifyToken as jest.Mock).mockResolvedValue({ sub: 'alice' });
});

describe('PredictStream S3 references', () => {
  test.each([
    [`s3://${BUCKET}/users/alice/attachments/u/v.mp4`, true],
    [`s3://${BUCKET}/users/bob/attachments/u/v.mp4`, false],
    // A file from an earlier version
    [`s3://${BUCKET}/0b7e5a1c/v.mp4`, false],
    // Not normalized: must not slip past the owner check.
    [`s3://${BUCKET}//users/bob/videos/j/output.mp4`, false],
    [`s3://${BUCKET}/x/../users/bob/videos/j/output.mp4`, false],
    // Another bucket.
    ['s3://other-bucket/users/alice/attachments/u/v.mp4', false],
  ])('%s -> %s', async (uri, expected) => {
    expect(await s3ReferencesAllowed(video(uri))).toBe(expected);
  });

  test.each([
    [
      `https://${BUCKET}.s3.us-east-1.amazonaws.com/users/alice/attachments/u/a.png`,
      true,
    ],
    [
      `https://${BUCKET}.s3.us-east-1.amazonaws.com/users/bob/attachments/u/a.png`,
      false,
    ],
    // A file from an earlier version
    [`https://${BUCKET}.s3.us-east-1.amazonaws.com/0b7e5a1c/a.png`, false],
  ])('image %s -> %s', async (url, expected) => {
    const request: PredictRequest = {
      id: 'x',
      idToken: 'token',
      messages: [
        {
          role: 'user',
          content: 'look',
          extraData: [
            {
              type: 'image',
              name: 'a.png',
              source: { type: 's3', mediaType: 'image/png', data: url },
            },
          ],
        },
      ],
    };
    expect(await s3ReferencesAllowed(request)).toBe(expected);
  });

  test("another user's document is refused before anything is read", async () => {
    const written: string[] = [];
    const stream = {
      write: (chunk: string) => written.push(chunk),
      end: jest.fn(),
    };
    const request: PredictRequest = {
      id: 'x',
      idToken: 'token',
      messages: [
        {
          role: 'user',
          content: 'summarize',
          extraData: [
            {
              type: 'file',
              name: 'b.pdf',
              source: {
                type: 's3',
                mediaType: 'application/pdf',
                data: `https://${BUCKET}.s3.us-east-1.amazonaws.com/users/bob/attachments/u/b.pdf`,
              },
            },
          ],
        },
      ],
    };

    await handler(request, stream, {});

    expect(written.join('')).toContain('ACCESS_DENIED');
    expect(s3Send).not.toHaveBeenCalled();
    expect(stream.end).toHaveBeenCalled();
  });

  test('refused when the token cannot be verified', async () => {
    (verifyToken as jest.Mock).mockResolvedValue(undefined);
    expect(
      await s3ReferencesAllowed(
        video(`s3://${BUCKET}/users/alice/attachments/u/v.mp4`)
      )
    ).toBe(false);
  });
});

describe('PredictStream usage statistics', () => {
  const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
  const chunks = [
    JSON.stringify({ text: 'Hel' }) + '\n',
    JSON.stringify({ text: 'lo' }) + '\n',
    JSON.stringify({ text: '', metadata: { usage } }) + '\n',
  ];
  const run = async (id: string) => {
    api.bedrock = {
      invokeStream: async function* () {
        yield* chunks;
      },
    };
    const written: string[] = [];
    await handler(
      {
        id,
        idToken: 'token',
        model: { type: 'bedrock', modelId: 'model-a' },
        messages: [{ role: 'user', content: 'hi' }],
      },
      { write: (t: string) => written.push(t), end: jest.fn() },
      {}
    );
    return written;
  };

  // The writer does not save its messages, so nothing else counts it (#1463)
  test('records the usage of the writer', async () => {
    const written = await run('/writer');
    expect(written).toEqual(chunks);
    expect(recordTokenUsage).toHaveBeenCalledTimes(1);
    expect(recordTokenUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'alice',
        modelId: 'model-a',
        usecase: '/writer',
        usage,
      })
    );
  });

  // The chat and the others are counted when their messages are saved
  test('leaves the other use cases to the saved messages', async () => {
    await run('/chat');
    expect(recordTokenUsage).not.toHaveBeenCalled();
  });

  test('records nothing without a verified user', async () => {
    (verifyToken as jest.Mock).mockResolvedValue(undefined);
    await run('/writer');
    expect(recordTokenUsage).not.toHaveBeenCalled();
  });

  test('reads the usage from the chunks', () => {
    expect(usageInChunks(chunks.join(''))).toEqual(usage);
    expect(usageInChunks(chunks[0])).toBeUndefined();
    expect(usageInChunks('not json\n')).toBeUndefined();
  });
});

describe('PredictStream web search chat', () => {
  const originalEnabled = process.env.WEB_SEARCH_ENABLED;
  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.WEB_SEARCH_ENABLED;
    else process.env.WEB_SEARCH_ENABLED = originalEnabled;
  });

  test.each([
    ['/web-search', 'true', 'search'],
    ['/web-search/abc', 'true', 'search'],
    ['/chat', 'true', 'chat'],
    ['/web-search', 'false', 'chat'],
  ])('%s with WEB_SEARCH_ENABLED=%s -> %s', async (id, enabled, expected) => {
    process.env.WEB_SEARCH_ENABLED = enabled;
    api.bedrock = {
      invokeStream: async function* () {
        yield 'chat';
      },
    };
    invokeWebSearchStream.mockImplementation(async function* () {
      yield 'search';
    });
    const written: string[] = [];
    await handler(
      {
        id,
        idToken: 'token',
        model: {
          type: 'bedrock',
          modelId: 'global.anthropic.claude-sonnet-5-5',
        },
        messages: [{ role: 'user', content: 'hi' }],
      },
      { write: (t: string) => written.push(t), end: jest.fn() },
      {}
    );
    expect(written).toEqual([expected]);
  });
});
