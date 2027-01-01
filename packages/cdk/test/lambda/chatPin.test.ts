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
  deleteChat,
  listPinnedChats,
  setChatPinned,
} from '../../lambda/repository';

const conditionFailed = () =>
  new ConditionalCheckFailedException({
    message: 'The conditional request failed',
    $metadata: {},
  });

const PINS_KEY = { id: 'pin#user#u-1', createdDate: 'pins' };

beforeEach(() => {
  mockSend.mockReset();
});

describe('setChatPinned', () => {
  it('adds the chat to the pins record', async () => {
    mockSend.mockResolvedValueOnce({});
    await setChatPinned('u-1', '100', true);

    expect(mockSend).toHaveBeenCalledTimes(1);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key).toEqual(PINS_KEY);
    expect(input.UpdateExpression).toBe('SET #chats.#createdDate = :pinnedAt');
    expect(input.ConditionExpression).toBe('attribute_exists(#chats)');
    expect(input.ExpressionAttributeNames['#createdDate']).toBe('100');
  });

  it('creates the pins record with the first pin', async () => {
    mockSend.mockRejectedValueOnce(conditionFailed()).mockResolvedValueOnce({});
    await setChatPinned('u-1', '100', true);

    expect(mockSend).toHaveBeenCalledTimes(2);
    const input = mockSend.mock.calls[1][0].input;
    expect(input.Key).toEqual(PINS_KEY);
    expect(input.UpdateExpression).toBe('SET #chats = :chats');
    expect(input.ConditionExpression).toBe('attribute_not_exists(#chats)');
    expect(Object.keys(input.ExpressionAttributeValues[':chats'])).toEqual([
      '100',
    ]);
  });

  it('adds to the record another request created in the meantime', async () => {
    mockSend
      .mockRejectedValueOnce(conditionFailed())
      .mockRejectedValueOnce(conditionFailed())
      .mockResolvedValueOnce({});
    await setChatPinned('u-1', '100', true);

    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(mockSend.mock.calls[2][0].input.UpdateExpression).toBe(
      'SET #chats.#createdDate = :pinnedAt'
    );
  });

  it('removes the chat from the pins record to unpin it', async () => {
    mockSend.mockResolvedValueOnce({});
    await setChatPinned('u-1', '100', false);

    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key).toEqual(PINS_KEY);
    expect(input.UpdateExpression).toBe('REMOVE #chats.#createdDate');
    expect(input.ExpressionAttributeNames['#createdDate']).toBe('100');
  });

  it('does nothing to unpin when the user has no pins', async () => {
    mockSend.mockRejectedValueOnce(conditionFailed());
    await expect(setChatPinned('u-1', '100', false)).resolves.toBeUndefined();
  });

  it('passes other errors on', async () => {
    mockSend.mockRejectedValueOnce(new Error('throttled'));
    await expect(setChatPinned('u-1', '100', true)).rejects.toThrow(
      'throttled'
    );
  });
});

describe('listPinnedChats', () => {
  it('reads the pins record and only the pinned chats', async () => {
    mockSend
      .mockResolvedValueOnce({ Item: { chats: { '100': '5', '200': '9' } } })
      .mockResolvedValueOnce({
        Responses: {
          'test-table': [
            { chatId: 'chat#a', createdDate: '100' },
            { chatId: 'chat#b', createdDate: '200' },
          ],
        },
      });

    const chats = await listPinnedChats('u-1');

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(mockSend.mock.calls[0][0].input.Key).toEqual(PINS_KEY);
    // Read right after a pin or unpin, so both reads are strongly consistent
    expect(mockSend.mock.calls[0][0].input.ConsistentRead).toBe(true);
    expect(
      mockSend.mock.calls[1][0].input.RequestItems['test-table'].ConsistentRead
    ).toBe(true);
    expect(
      mockSend.mock.calls[1][0].input.RequestItems['test-table'].Keys
    ).toEqual([
      { id: 'user#u-1', createdDate: '200' },
      { id: 'user#u-1', createdDate: '100' },
    ]);
    // The most recently pinned first, marked as pinned
    expect(chats).toEqual([
      { chatId: 'chat#b', createdDate: '200', pinned: true },
      { chatId: 'chat#a', createdDate: '100', pinned: true },
    ]);
  });

  it('reads nothing more when the user has no pins', async () => {
    mockSend.mockResolvedValueOnce({});
    expect(await listPinnedChats('u-1')).toEqual([]);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('leaves out a pin whose chat is gone', async () => {
    mockSend
      .mockResolvedValueOnce({ Item: { chats: { '100': '5', '200': '9' } } })
      .mockResolvedValueOnce({
        Responses: { 'test-table': [{ chatId: 'chat#a', createdDate: '100' }] },
      });

    const chats = await listPinnedChats('u-1');
    expect(chats.map((c) => c.chatId)).toEqual(['chat#a']);
  });

  it('reads the keys DynamoDB left unprocessed', async () => {
    mockSend
      .mockResolvedValueOnce({ Item: { chats: { '100': '5', '200': '9' } } })
      .mockResolvedValueOnce({
        Responses: { 'test-table': [{ chatId: 'chat#b', createdDate: '200' }] },
        UnprocessedKeys: {
          'test-table': { Keys: [{ id: 'user#u-1', createdDate: '100' }] },
        },
      })
      .mockResolvedValueOnce({
        Responses: { 'test-table': [{ chatId: 'chat#a', createdDate: '100' }] },
      });

    const chats = await listPinnedChats('u-1');
    expect(chats.map((c) => c.chatId)).toEqual(['chat#b', 'chat#a']);
  });
});

describe('deleteChat', () => {
  it('removes the deleted chat from the pins', async () => {
    mockSend
      // findChatById
      .mockResolvedValueOnce({
        Items: [{ id: 'user#u-1', createdDate: '100', chatId: 'chat#c-1' }],
      })
      // DeleteCommand (chat)
      .mockResolvedValueOnce({})
      // removePin
      .mockResolvedValueOnce({})
      // setChatFolder (take it out of its folder)
      .mockResolvedValueOnce({})
      // listMessages
      .mockResolvedValueOnce({ Items: [] });

    await deleteChat('u-1', 'c-1');

    const removed = mockSend.mock.calls[2][0].input;
    expect(removed.Key).toEqual(PINS_KEY);
    expect(removed.UpdateExpression).toBe('REMOVE #chats.#createdDate');
    expect(removed.ExpressionAttributeNames['#createdDate']).toBe('100');
  });
});
