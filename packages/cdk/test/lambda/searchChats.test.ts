const mockSend = jest.fn();

jest.mock('@aws-sdk/lib-dynamodb', () => ({
  ...jest.requireActual('@aws-sdk/lib-dynamodb'),
  DynamoDBDocumentClient: { from: () => ({ send: mockSend }) },
}));

import { router } from '../../lambda/api/routes/chats';
import { callApi, createTestApp } from './api/testApp';

const app = createTestApp('/chats', router);
const user = 'owner';
const chat = { chatId: 'chat#mine', title: 'Notes', createdDate: '42' };
const chatKey = { id: 'user#owner', createdDate: '42' };
const messageKey = { id: 'chat#mine', createdDate: '100#0' };

const search = (body: unknown) =>
  callApi(app, { method: 'POST', path: '/chats/search', user, body });

beforeEach(() => mockSend.mockReset());

it('returns a literal, case-insensitive match from an owned chat', async () => {
  mockSend.mockResolvedValueOnce({ Items: [chat] }).mockResolvedValueOnce({
    Items: [
      { role: 'system', content: 'C++ hidden instruction' },
      { role: 'assistant', content: 'We picked C++ for the project.' },
    ],
  });

  const response = await search({ query: 'c++', userId: 'someone-else' });

  expect(response.statusCode).toBe(200);
  expect(JSON.parse(response.body)).toEqual({
    matches: [
      {
        chatId: chat.chatId,
        title: chat.title,
        excerpt: {
          source: 'message',
          before: 'We picked ',
          match: 'C++',
          after: ' for the project.',
        },
      },
    ],
  });
  expect(
    mockSend.mock.calls.map(
      ([command]) => command.input.ExpressionAttributeValues
    )
  ).toEqual([{ ':id': 'user#owner' }, { ':id': 'chat#mine' }]);
});

it('highlights title matches without reading their messages', async () => {
  mockSend.mockResolvedValueOnce({ Items: [chat] });
  const response = await search({ query: 'notes' });
  expect(JSON.parse(response.body).matches).toEqual([
    {
      chatId: chat.chatId,
      title: chat.title,
      excerpt: { source: 'title', before: '', match: 'Notes', after: '' },
    },
  ]);
  expect(mockSend).toHaveBeenCalledTimes(1);
});

it('continues a long chat at its message cursor when the read budget is reached', async () => {
  for (let i = 0; i < 10; i++) {
    mockSend
      .mockResolvedValueOnce({ Items: [chat], LastEvaluatedKey: chatKey })
      .mockResolvedValueOnce({ Items: [], LastEvaluatedKey: messageKey });
  }

  const first = await search({ query: 'decision' });
  const { cursor } = JSON.parse(first.body);
  expect(first.statusCode).toBe(200);
  expect(mockSend).toHaveBeenCalledTimes(20);
  expect(cursor.messagePosition).toEqual({
    chatDate: '42',
    afterMessage: '100#0',
  });

  mockSend
    .mockResolvedValueOnce({ Items: [chat] })
    .mockResolvedValueOnce({ Items: [{ role: 'user', content: 'decision' }] });
  const second = await search({ query: 'decision', cursor });

  expect(second.statusCode).toBe(200);
  expect(JSON.parse(second.body).matches).toHaveLength(1);
  expect(mockSend.mock.calls[21][0].input.ExclusiveStartKey).toEqual(
    messageKey
  );
});

it('rejects an invalid cursor before querying DynamoDB', async () => {
  const response = await search({
    query: 'hello',
    cursor: { afterChat: 'other user' },
  });
  expect(response.statusCode).toBe(400);
  expect(mockSend).not.toHaveBeenCalled();
});
