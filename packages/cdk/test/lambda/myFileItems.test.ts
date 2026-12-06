import './fileRoutesEnv';
import { deleteHandler, downloadHandler } from '../../lambda/myFileItems';
import { invokeHandler } from './api/testApp';

const mockS3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({ send: mockS3Send })),
  };
});
jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: async (
    _client: unknown,
    command: { input: { Bucket: string; Key: string } }
  ) => `signed:${command.input.Bucket}/${command.input.Key}`,
}));

const call = (
  handler: typeof downloadHandler,
  path: string | undefined,
  sub = 'alice'
) =>
  invokeHandler(handler, {
    user: sub,
    sub,
    query: path === undefined ? {} : { path },
  });

beforeEach(() => mockS3Send.mockReset());

describe('one of the caller’s files, named by its path', () => {
  it('signs a download in the My Files bucket under the caller’s prefix', async () => {
    const res = await call(downloadHandler, 'project/a.csv');
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(
      'signed:my-files-bucket/users/alice/files/project/a.csv'
    );
  });

  it('never leaves the caller’s files, whatever the path', async () => {
    const res = await call(downloadHandler, '../../bob/files/secret.txt');
    expect(res.body).toBe(
      'signed:my-files-bucket/users/alice/files/bob/files/secret.txt'
    );
  });

  it('deletes only under the caller’s prefix', async () => {
    mockS3Send.mockResolvedValue({});
    const res = await call(deleteHandler, 'memo.txt');
    expect(res.statusCode).toBe(204);
    expect(mockS3Send.mock.calls[0][0].input).toEqual({
      Bucket: 'my-files-bucket',
      Key: 'users/alice/files/memo.txt',
    });
  });

  it('needs a path', async () => {
    expect((await call(downloadHandler, undefined)).statusCode).toBe(400);
    expect((await call(deleteHandler, '..')).statusCode).toBe(400);
    expect(mockS3Send).not.toHaveBeenCalled();
  });
});
