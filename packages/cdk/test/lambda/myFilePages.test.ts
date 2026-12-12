import './fileRoutesEnv';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { listObjectPages } from '../../lambda/utils/myFiles';
import { deleteHandler as deleteFolderHandler } from '../../lambda/myFileFolders';
import { invokeHandler } from './api/testApp';

const mockS3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({ send: mockS3Send })),
  };
});

// Two pages of a listing, joined by a continuation token
const twoPages = () =>
  mockS3Send
    .mockResolvedValueOnce({
      Contents: [{ Key: 'users/alice/files/p/a.txt' }],
      NextContinuationToken: 'next',
    })
    .mockResolvedValueOnce({
      Contents: [{ Key: 'users/alice/files/p/b.txt' }],
    });

beforeEach(() => mockS3Send.mockReset());

describe('listObjectPages', () => {
  it('follows the continuation token to the last page', async () => {
    twoPages();
    const pages = [];
    for await (const objects of listObjectPages(
      new S3Client({}),
      'users/alice/files/p/'
    )) {
      pages.push(objects.map((o) => o.Key));
    }
    expect(pages).toEqual([
      ['users/alice/files/p/a.txt'],
      ['users/alice/files/p/b.txt'],
    ]);
    expect(mockS3Send.mock.calls[1][0].input.ContinuationToken).toBe('next');
  });
});

describe('DELETE /file/mine/folder', () => {
  it('deletes everything in the folder, page by page', async () => {
    // Listings get the pages in turn; deletes answer with nothing
    const pages = [
      {
        Contents: [{ Key: 'users/alice/files/p/a.txt' }],
        NextContinuationToken: 'next',
      },
      { Contents: [{ Key: 'users/alice/files/p/b.txt' }] },
    ];
    mockS3Send.mockImplementation(async (command) =>
      command instanceof ListObjectsV2Command ? pages.shift() : {}
    );
    const res = await invokeHandler(deleteFolderHandler, {
      user: 'alice',
      sub: 'alice',
      query: { path: 'p' },
    });
    expect(res.statusCode).toBe(204);
    const deleted = mockS3Send.mock.calls
      .map(([command]) => command.input.Delete?.Objects)
      .filter(Boolean);
    expect(deleted).toEqual([
      [{ Key: 'users/alice/files/p/a.txt' }],
      [{ Key: 'users/alice/files/p/b.txt' }],
    ]);
  });
});
