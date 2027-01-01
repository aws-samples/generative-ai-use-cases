const mockSend = jest.fn();

jest.mock('@aws-sdk/lib-dynamodb', () => {
  const actual = jest.requireActual('@aws-sdk/lib-dynamodb');
  return {
    ...actual,
    DynamoDBDocumentClient: {
      ...actual.DynamoDBDocumentClient,
      from: () => ({ send: mockSend }),
    },
  };
});

process.env.TABLE_NAME = 'test-table';
process.env.STATS_TABLE_NAME = 'test-stats-table';

import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  createChatFolder,
  deleteChat,
  deleteChatFolder,
  listChatFolders,
  normalizeFolderName,
  renameChatFolder,
  setChatFolder,
} from '../../lambda/repository';

const conditionFailed = () =>
  new ConditionalCheckFailedException({
    message: 'The conditional request failed',
    $metadata: {},
  });

const FOLDERS_KEY = { id: 'folder#user#u-1', createdDate: 'folders' };

beforeEach(() => {
  mockSend.mockReset();
});

describe('normalizeFolderName', () => {
  it('trims the name', () => {
    expect(normalizeFolderName('  Plans ')).toBe('Plans');
  });

  it('refuses an empty, too long or missing name', () => {
    expect(normalizeFolderName('   ')).toBeNull();
    expect(normalizeFolderName('a'.repeat(101))).toBeNull();
    expect(normalizeFolderName(undefined)).toBeNull();
    expect(normalizeFolderName(3)).toBeNull();
  });
});

describe('createChatFolder', () => {
  it('adds the folder to the folders record', async () => {
    mockSend.mockResolvedValueOnce({});
    const folder = await createChatFolder('u-1', 'Plans');

    expect(mockSend).toHaveBeenCalledTimes(1);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key).toEqual(FOLDERS_KEY);
    expect(input.UpdateExpression).toBe('SET #folders.#folderId = :folder');
    expect(input.ConditionExpression).toBe('attribute_exists(#folders)');
    expect(input.ExpressionAttributeNames['#folderId']).toBe(folder.folderId);
    expect(input.ExpressionAttributeValues[':folder']).toEqual({
      name: 'Plans',
      createdAt: folder.createdAt,
    });
    expect(folder.name).toBe('Plans');
  });

  it('creates the folders record with the first folder', async () => {
    mockSend.mockRejectedValueOnce(conditionFailed()).mockResolvedValueOnce({});
    const folder = await createChatFolder('u-1', 'Plans');

    expect(mockSend).toHaveBeenCalledTimes(2);
    const input = mockSend.mock.calls[1][0].input;
    expect(input.UpdateExpression).toBe(
      'SET #folders = :folders, #chats = :chats'
    );
    expect(input.ConditionExpression).toBe('attribute_not_exists(#folders)');
    expect(Object.keys(input.ExpressionAttributeValues[':folders'])).toEqual([
      folder.folderId,
    ]);
    expect(input.ExpressionAttributeValues[':chats']).toEqual({});
  });

  it('adds to the record another request created in the meantime', async () => {
    mockSend
      .mockRejectedValueOnce(conditionFailed())
      .mockRejectedValueOnce(conditionFailed())
      .mockResolvedValueOnce({});
    await createChatFolder('u-1', 'Plans');

    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(mockSend.mock.calls[2][0].input.UpdateExpression).toBe(
      'SET #folders.#folderId = :folder'
    );
  });
});

describe('renameChatFolder', () => {
  it('renames an existing folder', async () => {
    mockSend.mockResolvedValueOnce({
      Attributes: { folders: { f1: { name: 'New', createdAt: '5' } } },
    });
    const folder = await renameChatFolder('u-1', 'f1', 'New');

    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key).toEqual(FOLDERS_KEY);
    expect(input.UpdateExpression).toBe('SET #folders.#folderId.#name = :name');
    expect(input.ConditionExpression).toBe(
      'attribute_exists(#folders.#folderId)'
    );
    expect(folder).toEqual({ folderId: 'f1', name: 'New', createdAt: '5' });
  });

  it('returns null for a folder the user does not have', async () => {
    mockSend.mockRejectedValueOnce(conditionFailed());
    expect(await renameChatFolder('u-1', 'f9', 'New')).toBeNull();
  });
});

describe('setChatFolder', () => {
  it('puts a chat in an existing folder', async () => {
    mockSend.mockResolvedValueOnce({});
    expect(await setChatFolder('u-1', '100', 'f1')).toBe(true);

    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key).toEqual(FOLDERS_KEY);
    expect(input.UpdateExpression).toBe('SET #chats.#createdDate = :folderId');
    expect(input.ConditionExpression).toBe(
      'attribute_exists(#folders.#folderId)'
    );
    expect(input.ExpressionAttributeNames['#createdDate']).toBe('100');
    expect(input.ExpressionAttributeValues[':folderId']).toBe('f1');
  });

  it('refuses a folder the user does not have', async () => {
    mockSend.mockRejectedValueOnce(conditionFailed());
    expect(await setChatFolder('u-1', '100', 'f9')).toBe(false);
  });

  it('takes a chat out of its folder', async () => {
    mockSend.mockResolvedValueOnce({});
    expect(await setChatFolder('u-1', '100', null)).toBe(true);

    const input = mockSend.mock.calls[0][0].input;
    expect(input.UpdateExpression).toBe('REMOVE #chats.#createdDate');
    expect(input.ExpressionAttributeNames['#createdDate']).toBe('100');
  });

  it('does nothing to take a chat out when the user has no folders', async () => {
    mockSend.mockRejectedValueOnce(conditionFailed());
    expect(await setChatFolder('u-1', '100', null)).toBe(true);
  });

  it('passes other errors on', async () => {
    mockSend.mockRejectedValueOnce(new Error('throttled'));
    await expect(setChatFolder('u-1', '100', 'f1')).rejects.toThrow(
      'throttled'
    );
  });
});

describe('deleteChatFolder', () => {
  it('removes the folder and takes its chats out, keeping the others', async () => {
    mockSend
      .mockResolvedValueOnce({
        Item: {
          folders: {
            f1: { name: 'A', createdAt: '1' },
            f2: { name: 'B', createdAt: '2' },
          },
          chats: { '100': 'f1', '200': 'f2', '300': 'f1' },
        },
      })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({});

    expect(await deleteChatFolder('u-1', 'f1')).toBe(true);

    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(mockSend.mock.calls[0][0].input.ConsistentRead).toBe(true);
    const removeFolder = mockSend.mock.calls[1][0].input;
    expect(removeFolder.UpdateExpression).toBe('REMOVE #folders.#folderId');
    expect(removeFolder.ExpressionAttributeNames['#folderId']).toBe('f1');
    const removeChats = mockSend.mock.calls[2][0].input;
    expect(removeChats.UpdateExpression).toBe('REMOVE #chats.#c0, #chats.#c1');
    expect(removeChats.ExpressionAttributeNames).toEqual({
      '#chats': 'chats',
      '#c0': '100',
      '#c1': '300',
    });
    // Only if they are still in the deleted folder
    expect(removeChats.ConditionExpression).toBe(
      '#chats.#c0 = :folderId AND #chats.#c1 = :folderId'
    );
  });

  it('does not stop when a chat was moved in the meantime', async () => {
    mockSend
      .mockResolvedValueOnce({
        Item: {
          folders: { f1: { name: 'A', createdAt: '1' } },
          chats: { '100': 'f1' },
        },
      })
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(conditionFailed());

    expect(await deleteChatFolder('u-1', 'f1')).toBe(true);
  });

  it('returns false for a folder the user does not have', async () => {
    mockSend.mockResolvedValueOnce({});
    expect(await deleteChatFolder('u-1', 'f9')).toBe(false);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });
});

describe('listChatFolders', () => {
  it('lists the folders oldest first, each with its chats', async () => {
    mockSend
      .mockResolvedValueOnce({
        Item: {
          folders: {
            f2: { name: 'Later', createdAt: '20' },
            f1: { name: 'Earlier', createdAt: '10' },
          },
          chats: { '100': 'f1', '200': 'f2', '300': 'f1' },
        },
      })
      .mockResolvedValueOnce({
        Responses: {
          'test-table': [
            { chatId: 'chat#a', createdDate: '100' },
            { chatId: 'chat#b', createdDate: '200' },
            { chatId: 'chat#c', createdDate: '300' },
          ],
        },
      });

    const folders = await listChatFolders('u-1');

    expect(mockSend.mock.calls[0][0].input.Key).toEqual(FOLDERS_KEY);
    expect(mockSend.mock.calls[0][0].input.ConsistentRead).toBe(true);
    expect(
      mockSend.mock.calls[1][0].input.RequestItems['test-table'].ConsistentRead
    ).toBe(true);
    expect(folders.map((f) => [f.name, f.chats.map((c) => c.chatId)])).toEqual([
      ['Earlier', ['chat#a', 'chat#c']],
      ['Later', ['chat#b']],
    ]);
  });

  it('reads nothing more when the user has no folders', async () => {
    mockSend.mockResolvedValueOnce({});
    expect(await listChatFolders('u-1')).toEqual([]);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('leaves out chats that are gone and chats of a deleted folder', async () => {
    mockSend
      .mockResolvedValueOnce({
        Item: {
          folders: { f1: { name: 'A', createdAt: '1' } },
          chats: { '100': 'f1', '200': 'f1', '300': 'gone' },
        },
      })
      .mockResolvedValueOnce({
        Responses: { 'test-table': [{ chatId: 'chat#a', createdDate: '100' }] },
      });

    const folders = await listChatFolders('u-1');
    // The chat of the deleted folder is not read at all
    expect(
      mockSend.mock.calls[1][0].input.RequestItems['test-table'].Keys
    ).toEqual([
      { id: 'user#u-1', createdDate: '100' },
      { id: 'user#u-1', createdDate: '200' },
    ]);
    expect(folders[0].chats.map((c) => c.chatId)).toEqual(['chat#a']);
  });
});

describe('deleteChat', () => {
  it('takes the deleted chat out of its folder', async () => {
    mockSend
      // findChatById
      .mockResolvedValueOnce({
        Items: [{ id: 'user#u-1', createdDate: '100', chatId: 'chat#c-1' }],
      })
      // DeleteCommand (chat)
      .mockResolvedValueOnce({})
      // removePin
      .mockResolvedValueOnce({})
      // setChatFolder
      .mockResolvedValueOnce({})
      // listMessages
      .mockResolvedValueOnce({ Items: [] });

    await deleteChat('u-1', 'c-1');

    const removed = mockSend.mock.calls[3][0].input;
    expect(removed.Key).toEqual(FOLDERS_KEY);
    expect(removed.UpdateExpression).toBe('REMOVE #chats.#createdDate');
    expect(removed.ExpressionAttributeNames['#createdDate']).toBe('100');
  });
});
