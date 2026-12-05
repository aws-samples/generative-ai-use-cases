import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { ResearchAgentCore } from '../lib/construct/research-agent-core';

const synth = (
  props: Partial<ConstructorParameters<typeof ResearchAgentCore>[2]>
) => {
  const app = new cdk.App();
  const stack = new cdk.Stack(app, 'ResearchStack', {
    env: { account: '123456789012', region: 'ap-northeast-1' },
  });
  new ResearchAgentCore(stack, 'ResearchAgentCore', { env: 'test', ...props });
  return Template.fromStack(stack);
};

describe('ResearchAgentCore web search', () => {
  test('lets the runtime call AgentCore Web Search when enabled', () => {
    const template = synth({
      webSearchEnabled: true,
      webSearchExcludeDomains: ['excluded.example.com'],
    });

    template.hasResourceProperties(
      'AWS::IAM::Policy',
      Match.objectLike({
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Sid: 'AllowWebSearch',
              Action: 'bedrock-agentcore:InvokeWebSearch',
              Resource: {
                'Fn::Join': [
                  '',
                  Match.arrayWith([
                    Match.stringLikeRegexp(':tool/web-search.v1$'),
                  ]),
                ],
              },
            }),
          ]),
        },
      })
    );
    template.hasResourceProperties(
      'AWS::BedrockAgentCore::Runtime',
      Match.objectLike({
        EnvironmentVariables: Match.objectLike({
          WEB_SEARCH_ENABLED: 'true',
          WEB_SEARCH_EXCLUDE_DOMAINS: '["excluded.example.com"]',
        }),
      })
    );
  });

  test('works without an API key for Brave Search or Tavily', () => {
    const template = synth({ webSearchEnabled: true });

    const runtime = Object.values(
      template.findResources('AWS::BedrockAgentCore::Runtime')
    )[0];
    const variables = runtime.Properties.EnvironmentVariables;
    expect(variables.WEB_SEARCH_ENABLED).toBe('true');
    expect(variables.WEB_SEARCH_EXCLUDE_DOMAINS).toBeUndefined();
    expect(variables.BRAVE_API_KEY).toBeUndefined();
  });

  test('does not allow web search when disabled', () => {
    const template = JSON.stringify(synth({}).toJSON());

    expect(template).not.toContain('bedrock-agentcore:InvokeWebSearch');
    expect(template).not.toContain('WEB_SEARCH_ENABLED');
  });
});
