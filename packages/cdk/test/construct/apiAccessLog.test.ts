import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';
import { processedStackInputSchema } from '../../lib/stack-input';
import { createStacks } from '../../lib/create-stacks';
import { stackInput } from '../stack-input.fixture';

describe('API Gateway access logs', () => {
  it('go to a log group kept for a year', () => {
    const app = new App({
      context: {
        [BUNDLING_STACKS]: [],
        [DISABLE_ASSET_STAGING_CONTEXT]: true,
      },
    });
    const { generativeAiUseCasesStack } = createStacks(
      app,
      processedStackInputSchema.parse(stackInput)
    );
    const template = Template.fromStack(generativeAiUseCasesStack);

    const stage = Object.values(
      template.findResources('AWS::ApiGateway::Stage')
    )[0].Properties;
    expect(stage.AccessLogSetting.DestinationArn).toBeDefined();
    // Each request is logged with the Cognito user and the API it called
    for (const field of [
      '$context.authorizer.claims.sub',
      '$context.identity.sourceIp',
      '$context.httpMethod',
      '$context.resourcePath',
      '$context.status',
    ]) {
      expect(stage.AccessLogSetting.Format).toContain(field);
    }

    const logGroups = Object.entries(
      template.findResources('AWS::Logs::LogGroup')
    ).filter(([id]) => id.includes('ApiAccessLog'));
    expect(logGroups).toHaveLength(1);
    expect(logGroups[0][1].Properties.RetentionInDays).toBe(365);
  });
});
