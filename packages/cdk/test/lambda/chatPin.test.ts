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
import { listPinnedChats, setChatPinned } from '../../lambda/repository';

beforeEach(() => {
  mockSend.mockReset();
});

describe('setChatPinned', () => {
  it('sets the attribute to pin a chat', async () => {
    mockSend.mockResolvedValueOnce({ Attributes: { pinned: true } });
    await setChatPinned('user#u-1', '100', true);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.Key).toEqual({ id: 'user#u-1', createdDate: '100' });
    expect(input.UpdateExpression).toBe('set pinned = :pinned');
    expect(input.ExpressionAttributeValues).toEqual({ ':pinned': true });
  });

  it('removes the attribute to unpin it', async () => {
    mockSend.mockResolvedValueOnce({ Attributes: {} });
    await setChatPinned('user#u-1', '100', false);
    const input = mockSend.mock.calls[0][0].input;
    expect(input.UpdateExpression).toBe('remove pinned');
    expect(input.ExpressionAttributeValues).toBeUndefined();
  });

  // A chat deleted between the lookup and the update is not created again
  it('only updates a chat that still exists', async () => {
    mockSend.mockRejectedValueOnce(
      new ConditionalCheckFailedException({
        message: 'The conditional request failed',
        $metadata: {},
      })
    );
    await expect(setChatPinned('user#u-1', '100', true)).resolves.toBeNull();
    expect(mockSend.mock.calls[0][0].input.ConditionExpression).toBe(
      'attribute_exists(id)'
    );
  });

  it('passes other errors on', async () => {
    mockSend.mockRejectedValueOnce(new Error('throttled'));
    await expect(setChatPinned('user#u-1', '100', true)).rejects.toThrow(
      'throttled'
    );
  });
});

describe('listPinnedChats', () => {
  // A pinned chat can be old, so every page of the user's chats is read
  it('reads every page of the user’s chats', async () => {
    mockSend
      .mockResolvedValueOnce({
        Items: [{ chatId: 'chat#new', pinned: true }],
        LastEvaluatedKey: { id: 'page-2' },
      })
      .mockResolvedValueOnce({
        Items: [{ chatId: 'chat#old', pinned: true }],
      });

    const chats = await listPinnedChats('u-1');

    expect(chats.map((c) => c.chatId)).toEqual(['chat#new', 'chat#old']);
    const first = mockSend.mock.calls[0][0].input;
    expect(first.ExpressionAttributeValues).toEqual({
      ':id': 'user#u-1',
      ':pinned': true,
    });
    expect(mockSend.mock.calls[1][0].input.ExclusiveStartKey).toEqual({
      id: 'page-2',
    });
  });
});
