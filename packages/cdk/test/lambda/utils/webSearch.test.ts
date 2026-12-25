const mockSend = jest.fn();
jest.mock('@aws-sdk/client-bedrock-agentcore', () => ({
  ...jest.requireActual('@aws-sdk/client-bedrock-agentcore'),
  BedrockAgentCoreClient: jest.fn(() => ({ send: mockSend })),
}));

import { invokeWebSearch } from '../../../lambda/utils/webSearch';

beforeEach(() => mockSend.mockReset());

describe('invokeWebSearch', () => {
  test('shortens the query to what the API accepts and sends no empty filter', async () => {
    mockSend.mockResolvedValue({ results: [{ url: 'https://a' }] });
    expect(await invokeWebSearch('q'.repeat(300), 5, [])).toEqual([
      { url: 'https://a' },
    ]);
    expect(mockSend.mock.calls[0][0].input).toEqual({
      webSearchId: 'web-search.v1',
      searchQuery: 'q'.repeat(200),
      maxResults: 5,
    });
  });

  test('excludes the given domains', async () => {
    mockSend.mockResolvedValue({ results: undefined });
    expect(await invokeWebSearch('q', 5, ['example.com'])).toEqual([]);
    expect(mockSend.mock.calls[0][0].input.filters).toEqual({
      domainFilter: { exclude: ['example.com'] },
    });
  });
});
