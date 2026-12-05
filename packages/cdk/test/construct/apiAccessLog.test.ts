import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';
import {
  processedStackInputSchema,
  stackInputSchema,
} from '../../lib/stack-input';
import { createStacks } from '../../lib/create-stacks';
import { stackInput } from '../stack-input.fixture';

const templateOf = (overrides: Record<string, unknown>) => {
  const app = new App({
    context: {
      [BUNDLING_STACKS]: [],
      [DISABLE_ASSET_STAGING_CONTEXT]: true,
    },
  });
  const params = processedStackInputSchema.parse({
    ...stackInput,
    ...overrides,
  });
  const { generativeAiUseCasesStack } = createStacks(app, params);
  return Template.fromStack(generativeAiUseCasesStack);
};

const stage = (template: Template) =>
  Object.values(template.findResources('AWS::ApiGateway::Stage'))[0].Properties;

describe('API Gateway access logs', () => {
  it('are off by default', () => {
    expect(stage(templateOf({})).AccessLogSetting).toBeUndefined();
  });

  it('go to a log group kept for the given days', () => {
    const template = templateOf({
      apiAccessLogEnabled: true,
      apiAccessLogRetentionDays: 90,
    });
    const setting = stage(template).AccessLogSetting;
    expect(setting.DestinationArn).toBeDefined();
    // Each request is logged with the Cognito user and the API it called
    for (const field of [
      '$context.authorizer.claims.sub',
      '$context.identity.sourceIp',
      '$context.httpMethod',
      '$context.resourcePath',
      '$context.status',
    ]) {
      expect(setting.Format).toContain(field);
    }
    const logGroups = Object.values(
      template.findResources('AWS::Logs::LogGroup')
    ).filter((g) => g.Properties.RetentionInDays === 90);
    expect(logGroups).toHaveLength(1);
  });

  it('accept only the retention periods of CloudWatch Logs', () => {
    const parse = (days: number) =>
      stackInputSchema.safeParse({ apiAccessLogRetentionDays: days }).success;
    expect(parse(365)).toBe(true);
    expect(parse(3653)).toBe(true);
    expect(parse(100)).toBe(false);
    expect(parse(0)).toBe(false);
  });
});
