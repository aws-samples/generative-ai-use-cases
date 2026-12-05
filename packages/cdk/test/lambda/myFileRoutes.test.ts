import './fileRoutesEnv';
import { handler as uploadUrlHandler } from '../../lambda/getMyFileUploadSignedUrl';
import { invokeHandler } from './api/testApp';

const GB = 1024 * 1024 * 1024;
// The defaults: 1024 MB a file, 10 GB altogether
const MAX_MY_FILE_SIZE = GB;
const MAX_MY_FILES_TOTAL_SIZE = 10 * GB;

const mockS3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({ send: mockS3Send })),
  };
});
const mockGetSignedUrl = jest.fn(
  async (
    _client: unknown,
    command: {
      input: { Bucket?: string; Key: string; ContentLength?: number };
    },
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _options?: unknown
  ) => `signed:${command.input.Key}:${command.input.ContentLength}`
);
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: (...args: Parameters<typeof mockGetSignedUrl>) =>
    mockGetSignedUrl(...args),
}));

const upload = (body: unknown) =>
  invokeHandler(uploadUrlHandler, { user: 'alice', sub: 'alice', body });

beforeEach(() => {
  delete process.env.MY_FILES_MAX_FILE_SIZE_MB;
  delete process.env.MY_FILES_MAX_TOTAL_SIZE_GB;
  mockS3Send.mockReset();
  mockGetSignedUrl.mockClear();
});

describe('POST /file/mine/url', () => {
  it('signs an upload of exactly the given size into the caller’s files', async () => {
    mockS3Send.mockResolvedValueOnce({ Contents: [] });
    const res = await upload({ filename: 'project/a.csv', size: 10 });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('signed:users/alice/files/project/a.csv:10');
    // My Files have a bucket of their own, apart from the file bucket
    expect(mockGetSignedUrl.mock.calls[0][1].input.Bucket).toBe(
      'my-files-bucket'
    );
    expect(mockGetSignedUrl.mock.calls[0][2]).toMatchObject({
      signableHeaders: new Set(['content-length']),
    });
  });

  it('refuses a file over the size limit', async () => {
    const res = await upload({ filename: 'a.bin', size: MAX_MY_FILE_SIZE + 1 });
    expect(res.statusCode).toBe(413);
    expect(JSON.parse(res.body)).toEqual({
      reason: 'fileTooLarge',
      limit: MAX_MY_FILE_SIZE,
    });
  });

  it('takes the limits from the deployment', async () => {
    process.env.MY_FILES_MAX_FILE_SIZE_MB = '5120';
    process.env.MY_FILES_MAX_TOTAL_SIZE_GB = '1024';
    mockS3Send.mockResolvedValueOnce({
      Contents: [{ Key: 'users/alice/files/big.bin', Size: 100 * GB }],
    });
    expect((await upload({ filename: 'a.bin', size: 5 * GB })).statusCode).toBe(
      200
    );
    const res = await upload({ filename: 'b.bin', size: 5 * GB + 1 });
    expect(JSON.parse(res.body)).toEqual({
      reason: 'fileTooLarge',
      limit: 5 * GB,
    });
  });

  it('refuses an upload that would go over the user’s total', async () => {
    mockS3Send.mockResolvedValueOnce({
      Contents: [
        { Key: 'users/alice/files/big.bin', Size: MAX_MY_FILES_TOTAL_SIZE - 5 },
      ],
    });
    const res = await upload({ filename: 'a.csv', size: 10 });
    expect(res.statusCode).toBe(413);
    expect(JSON.parse(res.body)).toEqual({
      reason: 'quotaExceeded',
      limit: MAX_MY_FILES_TOTAL_SIZE,
    });
  });

  it('does not count the file the upload replaces', async () => {
    mockS3Send.mockResolvedValueOnce({
      Contents: [
        { Key: 'users/alice/files/a.csv', Size: MAX_MY_FILES_TOTAL_SIZE },
      ],
    });
    const res = await upload({ filename: 'a.csv', size: 10 });
    expect(res.statusCode).toBe(200);
  });

  it('needs a name and a size', async () => {
    expect((await upload({ size: 1 })).statusCode).toBe(400);
    expect((await upload({ filename: 'a.csv' })).statusCode).toBe(400);
  });
});
