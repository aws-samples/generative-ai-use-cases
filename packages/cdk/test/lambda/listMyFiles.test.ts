import './fileRoutesEnv';
import { ListObjectsV2CommandInput } from '@aws-sdk/client-s3';
import {
  handler,
  MAX_LISTED_FILES,
  MAX_SCANNED_FILES,
} from '../../lambda/listMyFiles';
import { invokeHandler } from './api/testApp';

const mockS3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({ send: mockS3Send })),
  };
});

const BUCKET = 'file-bucket';

type Stored = {
  Key: string;
  Size: number;
  LastModified: Date;
  ETag?: string;
};

/** A bucket that answers ListObjectsV2 from `objects`, `pageSize` at a time. */
const bucket = (objects: Stored[], pageSize = 1000) => {
  mockS3Send.mockImplementation(
    async ({ input }: { input: ListObjectsV2CommandInput }) => {
      const matching = objects
        .filter((o) => o.Key.startsWith(input.Prefix ?? ''))
        .sort((a, b) => a.Key.localeCompare(b.Key));
      const start = Number(input.ContinuationToken ?? 0);
      const size = Math.min(pageSize, input.MaxKeys ?? 1000);
      const end = start + size;
      return {
        Contents: matching.slice(start, end),
        IsTruncated: end < matching.length,
        NextContinuationToken: end < matching.length ? String(end) : undefined,
      };
    }
  );
};

const at = (day: number) => new Date(Date.UTC(2026, 11, day));

const list = async (user: string | null = 'alice') => {
  // null: a request without Cognito claims
  const caller = user ?? undefined;
  const res = await invokeHandler(handler, {
    method: 'GET',
    user: caller,
    sub: caller,
    headers: { authorization: 'token' },
  });
  return {
    statusCode: res.statusCode,
    body: res.statusCode === 200 ? JSON.parse(res.body) : undefined,
  };
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('GET /file/list', () => {
  test('lists the caller attachments and agent outputs, newest first', async () => {
    bucket([
      {
        Key: 'users/alice/attachments/u1/memo.docx',
        Size: 10,
        LastModified: at(1),
      },
      {
        Key: 'users/alice/agent-outputs/u2/report.xlsx',
        Size: 20,
        LastModified: at(3),
      },
      {
        Key: 'users/alice/attachments/u3/photo.png',
        Size: 30,
        LastModified: at(2),
      },
    ]);

    const res = await list();
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      files: [
        {
          uri: `s3://${BUCKET}/users/alice/agent-outputs/u2/report.xlsx`,
          name: 'report.xlsx',
          kind: 'agentOutput',
          size: 20,
          lastModified: at(3).toISOString(),
        },
        {
          uri: `s3://${BUCKET}/users/alice/attachments/u3/photo.png`,
          name: 'photo.png',
          kind: 'attachment',
          size: 30,
          lastModified: at(2).toISOString(),
        },
        {
          uri: `s3://${BUCKET}/users/alice/attachments/u1/memo.docx`,
          name: 'memo.docx',
          kind: 'attachment',
          size: 10,
          lastModified: at(1).toISOString(),
        },
      ],
      truncated: false,
    });
  });

  test('reads only the caller own prefixes', async () => {
    bucket([
      { Key: 'users/bob/attachments/u1/b.png', Size: 1, LastModified: at(1) },
      { Key: 'users/alice/videos/j1/output.mp4', Size: 1, LastModified: at(1) },
      { Key: 'users/alice/media/u1/file.mp3', Size: 1, LastModified: at(1) },
      { Key: 'old-file.png', Size: 1, LastModified: at(1) },
    ]);

    const res = await list();
    expect(res.body.files).toEqual([]);
    const prefixes = mockS3Send.mock.calls.map(
      ([command]) => command.input.Prefix
    );
    expect(prefixes).toEqual([
      'users/alice/attachments/',
      'users/alice/agent-outputs/',
    ]);
    expect(
      mockS3Send.mock.calls.every(([c]) => c.input.Bucket === BUCKET)
    ).toBe(true);
  });

  test('encodes the caller sub in the prefix', async () => {
    bucket([]);
    await list('a/b');
    expect(mockS3Send.mock.calls[0][0].input.Prefix).toBe(
      'users/a%2Fb/attachments/'
    );
  });

  test('follows continuation tokens', async () => {
    bucket(
      [1, 2, 3].map((n) => ({
        Key: `users/alice/attachments/u${n}/f${n}.txt`,
        Size: n,
        LastModified: at(n),
      })),
      2
    );

    const res = await list();
    expect(res.body.files.map((f: { name: string }) => f.name)).toEqual([
      'f3.txt',
      'f2.txt',
      'f1.txt',
    ]);
    expect(res.body.truncated).toBe(false);
  });

  test('shows at most MAX_LISTED_FILES and says there were more', async () => {
    bucket(
      Array.from({ length: MAX_LISTED_FILES + 1 }, (_, n) => ({
        Key: `users/alice/attachments/u${n}/f.txt`,
        Size: 1,
        LastModified: new Date(Date.UTC(2026, 0, 1) + n * 1000),
      }))
    );

    const res = await list();
    expect(res.body.files).toHaveLength(MAX_LISTED_FILES);
    expect(res.body.truncated).toBe(true);
  });

  test('stops reading a kind at MAX_SCANNED_FILES, still reads the other', async () => {
    bucket([
      ...Array.from({ length: MAX_SCANNED_FILES + 1 }, (_, n) => ({
        Key: `users/alice/attachments/u${String(n).padStart(5, '0')}/f.txt`,
        Size: 1,
        LastModified: at(1),
      })),
      {
        Key: 'users/alice/agent-outputs/u1/out.csv',
        Size: 1,
        LastModified: at(2),
      },
    ]);

    const res = await list();
    expect(res.body.truncated).toBe(true);
    expect(res.body.files[0].name).toBe('out.csv');
    const attachmentCalls = mockS3Send.mock.calls.filter(([c]) =>
      c.input.Prefix.endsWith('/attachments/')
    );
    expect(attachmentCalls).toHaveLength(MAX_SCANNED_FILES / 1000);
  });

  test('shows a file attached again once, the newest copy', async () => {
    bucket([
      {
        Key: 'users/alice/attachments/u1/memo.md',
        Size: 5,
        LastModified: at(1),
        ETag: '"aaa"',
      },
      {
        Key: 'users/alice/attachments/u2/memo.md',
        Size: 5,
        LastModified: at(3),
        ETag: '"aaa"',
      },
      // Same name, other content: another file
      {
        Key: 'users/alice/attachments/u3/memo.md',
        Size: 6,
        LastModified: at(2),
        ETag: '"bbb"',
      },
      // Same content as an agent output: kept, so its origin shows
      {
        Key: 'users/alice/agent-outputs/u4/memo.md',
        Size: 5,
        LastModified: at(1),
        ETag: '"aaa"',
      },
    ]);

    const res = await list();
    expect(res.body.files.map((f: { uri: string }) => f.uri)).toEqual([
      `s3://${BUCKET}/users/alice/attachments/u2/memo.md`,
      `s3://${BUCKET}/users/alice/attachments/u3/memo.md`,
      `s3://${BUCKET}/users/alice/agent-outputs/u4/memo.md`,
    ]);
  });

  test('lists nothing for a request without Cognito claims', async () => {
    bucket([]);
    const res = await list(null);
    expect(res.statusCode).toBe(500);
    expect(mockS3Send).not.toHaveBeenCalled();
  });
});
