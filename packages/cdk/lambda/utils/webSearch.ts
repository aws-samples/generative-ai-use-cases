import {
  BedrockAgentCoreClient,
  InvokeWebSearchCommand,
  WebSearchResult,
} from '@aws-sdk/client-bedrock-agentcore';

// The API accepts a query of up to 200 characters
export const MAX_QUERY_LENGTH = 200;

const client = new BedrockAgentCoreClient({
  region: process.env.MODEL_REGION,
});

/** Search the web with AgentCore Web Search, leaving out the pages of `excludeDomains` */
export const invokeWebSearch = async (
  query: string,
  maxResults: number,
  excludeDomains: string[]
): Promise<WebSearchResult[]> => {
  const response = await client.send(
    new InvokeWebSearchCommand({
      webSearchId: 'web-search.v1',
      searchQuery: query.slice(0, MAX_QUERY_LENGTH),
      maxResults,
      ...(excludeDomains.length > 0
        ? { filters: { domainFilter: { exclude: excludeDomains } } }
        : {}),
    })
  );
  return response.results ?? [];
};
