import { App, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';
import {
  AgentCoreGuardrail,
  GenericAgentCore,
} from '../../lib/construct/generic-agent-core';
import {
  processedStackInputSchema,
  stackInputSchema,
} from '../../lib/stack-input';
import { createStacks } from '../../lib/create-stacks';
import { stackInput } from '../stack-input.fixture';

const templateOf = (guardrail?: AgentCoreGuardrail) => {
  const stack = new Stack(new App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });
  new GenericAgentCore(stack, 'AgentCore', {
    env: '',
    mainRegion: 'us-east-1',
    createGenericRuntime: true,
    createAgentBuilderRuntime: true,
    guardrail,
  });
  return Template.fromStack(stack);
};

const runtimeEnvironments = (template: Template) =>
  Object.values(template.findResources('AWS::BedrockAgentCore::Runtime')).map(
    (r) => r.Properties.EnvironmentVariables
  );

describe('Guardrail on the AgentCore agents', () => {
  it('passes nothing to the runtimes without a guardrail', () => {
    const template = templateOf();
    for (const env of runtimeEnvironments(template)) {
      expect(env.GUARDRAIL_IDENTIFIER).toBeUndefined();
      expect(env.GUARDRAIL_VERSION).toBeUndefined();
    }
    expect(JSON.stringify(template.toJSON())).not.toContain(
      'bedrock:ApplyGuardrail'
    );
  });

  it('gives both runtimes the guardrail and the permission to apply it', () => {
    const template = templateOf({
      identifier: 'abc123',
      version: 'DRAFT',
      region: 'ap-northeast-1',
    });
    const envs = runtimeEnvironments(template);
    expect(envs).toHaveLength(2);
    for (const env of envs) {
      expect(env.GUARDRAIL_IDENTIFIER).toBe('abc123');
      expect(env.GUARDRAIL_VERSION).toBe('DRAFT');
    }
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: 'BedrockApplyGuardrail',
            Action: 'bedrock:ApplyGuardrail',
            Resource:
              'arn:aws:bedrock:ap-northeast-1:123456789012:guardrail/abc123',
          }),
        ]),
      },
    });
  });

  it('requires guardrailEnabled', () => {
    expect(() =>
      stackInputSchema.parse({
        guardrailEnabled: false,
        agentCoreGuardrailEnabled: true,
      })
    ).toThrow('agentCoreGuardrailEnabled requires guardrailEnabled=true');
  });

  it('wires the guardrail from modelRegion to the runtimes in agentCoreRegion', () => {
    const app = new App({
      context: {
        [BUNDLING_STACKS]: [],
        [DISABLE_ASSET_STAGING_CONTEXT]: true,
      },
    });
    const params = processedStackInputSchema.parse({
      ...stackInput,
      guardrailEnabled: true,
      agentCoreGuardrailEnabled: true,
      modelRegion: 'ap-northeast-1',
      agentCoreRegion: 'us-east-1',
    });
    const { agentCoreStack } = createStacks(app, params);
    const envs = runtimeEnvironments(Template.fromStack(agentCoreStack!));
    expect(envs).toHaveLength(2);
    for (const env of envs) {
      expect(env.GUARDRAIL_IDENTIFIER).toBeDefined();
      expect(env.GUARDRAIL_VERSION).toBe('DRAFT');
    }
  });

  it('leaves the runtimes alone when only guardrailEnabled is on', () => {
    const app = new App({
      context: {
        [BUNDLING_STACKS]: [],
        [DISABLE_ASSET_STAGING_CONTEXT]: true,
      },
    });
    const params = processedStackInputSchema.parse({
      ...stackInput,
      guardrailEnabled: true,
    });
    const { agentCoreStack } = createStacks(app, params);
    for (const env of runtimeEnvironments(
      Template.fromStack(agentCoreStack!)
    )) {
      expect(env.GUARDRAIL_IDENTIFIER).toBeUndefined();
    }
  });
});
