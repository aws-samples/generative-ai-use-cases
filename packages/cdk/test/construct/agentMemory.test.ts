import { App, Stack } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import {
  AGENT_MEMORY_NAMESPACES,
  GenericAgentCore,
} from '../../lib/construct/generic-agent-core';
import { stackInputSchema } from '../../lib/stack-input';

const templateOf = (agentMemoryEnabled: boolean) => {
  const stack = new Stack(new App(), 'TestStack', {
    env: { account: '123456789012', region: 'ap-northeast-1' },
  });
  new GenericAgentCore(stack, 'AgentCore', {
    env: 'dev',
    createAgentBuilderRuntime: true,
    mainRegion: 'ap-northeast-1',
    agentMemoryEnabled,
    agentMemoryExpirationDays: 60,
  });
  return Template.fromStack(stack);
};

describe('Agent Builder memory', () => {
  it('creates no memory unless asked', () => {
    templateOf(false).resourceCountIs('AWS::BedrockAgentCore::Memory', 0);
  });

  it('creates one memory with the two kinds the runtime reads', () => {
    const template = templateOf(true);
    template.resourceCountIs('AWS::BedrockAgentCore::Memory', 1);
    const [memory] = Object.values(
      template.findResources('AWS::BedrockAgentCore::Memory')
    );
    expect(memory.Properties.EventExpiryDuration).toBe(60);
    const strategies = memory.Properties.MemoryStrategies;
    expect(strategies).toHaveLength(2);
    const namespaces = JSON.stringify(strategies);
    for (const ns of Object.values(AGENT_MEMORY_NAMESPACES)) {
      expect(namespaces).toContain(ns);
    }
  });

  it('lets the facts and preferences expire as the conversations do', () => {
    const [memory] = Object.values(
      templateOf(true).findResources('AWS::BedrockAgentCore::Memory')
    );
    const [facts, preferences] = memory.Properties.MemoryStrategies;
    expect(
      facts.SemanticMemoryStrategy.RecordExpirySpecification
        .RecordExpiryDurationDays
    ).toBe(60);
    expect(
      preferences.UserPreferenceMemoryStrategy.RecordExpirySpecification
        .RecordExpiryDurationDays
    ).toBe(60);
  });

  it('keeps the facts and preferences at least as long as AgentCore allows', () => {
    const base = {
      agentBuilderEnabled: true,
      agentCoreMemoryEnabled: true,
    };
    expect(
      stackInputSchema.safeParse({ ...base, agentCoreMemoryExpirationDays: 30 })
        .success
    ).toBe(false);
    expect(
      stackInputSchema.safeParse({ ...base, agentCoreMemoryExpirationDays: 31 })
        .success
    ).toBe(true);
  });

  it('tells the Agent Builder runtime which memory to use', () => {
    templateOf(true).hasResourceProperties('AWS::BedrockAgentCore::Runtime', {
      EnvironmentVariables: Match.objectLike({
        AGENT_MEMORY_ID: Match.anyValue(),
      }),
    });
  });

  it('lets the runtime write, read and delete memory', () => {
    const actions = JSON.stringify(
      templateOf(true).findResources('AWS::IAM::Policy')
    );
    for (const action of [
      'bedrock-agentcore:CreateEvent',
      'bedrock-agentcore:RetrieveMemoryRecords',
      'bedrock-agentcore:DeleteMemoryRecord',
      'bedrock-agentcore:BatchDeleteMemoryRecords',
      'bedrock-agentcore:DeleteEvent',
      'bedrock-agentcore:ListSessions',
    ]) {
      expect(actions).toContain(action);
    }
  });
});

describe('Agent Builder memory parameters', () => {
  it('refuses memory without the Agent Builder', () => {
    const result = stackInputSchema.safeParse({
      agentBuilderEnabled: false,
      agentCoreMemoryEnabled: true,
    });
    expect(result.success).toBe(false);
  });

  it('accepts memory with the Agent Builder', () => {
    const result = stackInputSchema.safeParse({
      agentBuilderEnabled: true,
      agentCoreMemoryEnabled: true,
    });
    expect(result.success).toBe(true);
  });
});
