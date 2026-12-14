import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';
import { processedStackInputSchema } from '../../lib/stack-input';
import { createStacks } from '../../lib/create-stacks';
import { stackInput } from '../stack-input.fixture';

const synth = (overrides: Record<string, unknown> = {}) => {
  const app = new App({
    context: {
      [BUNDLING_STACKS]: [],
      [DISABLE_ASSET_STAGING_CONTEXT]: true,
    },
  });
  const { generativeAiUseCasesStack } = createStacks(
    app,
    processedStackInputSchema.parse({ ...stackInput, ...overrides })
  );
  return Template.fromStack(generativeAiUseCasesStack);
};

// The role API Gateway writes logs with, one per account and Region (#1949)
const cloudWatchRoles = (template: Template) =>
  Object.values(template.findResources('AWS::IAM::Role')).filter((role) =>
    JSON.stringify(role.Properties.ManagedPolicyArns ?? []).includes(
      'AmazonAPIGatewayPushToCloudWatchLogs'
    )
  );

describe('API Gateway CloudWatch role', () => {
  it('stays with the account setting when the stack is deleted', () => {
    const template = synth();

    const roles = cloudWatchRoles(template);
    expect(roles).toHaveLength(1);
    expect(roles[0].DeletionPolicy).toBe('Retain');
    expect(roles[0].UpdateReplacePolicy).toBe('Retain');

    const accounts = Object.values(
      template.findResources('AWS::ApiGateway::Account')
    );
    expect(accounts).toHaveLength(1);
    expect(accounts[0].DeletionPolicy).toBe('Retain');
  });

  it('leaves the other resources to be deleted with the stack', () => {
    const template = synth();
    const logGroups = Object.entries(
      template.findResources('AWS::Logs::LogGroup')
    ).filter(([id]) => id.includes('ApiAccessLog'));
    expect(logGroups[0][1].DeletionPolicy).toBe('Delete');
  });

  it('is not set when apiGatewayCloudWatchRoleEnabled is false', () => {
    const template = synth({ apiGatewayCloudWatchRoleEnabled: false });

    expect(cloudWatchRoles(template)).toHaveLength(0);
    template.resourceCountIs('AWS::ApiGateway::Account', 0);
    // The access logs are still configured on the stage
    const stage = Object.values(
      template.findResources('AWS::ApiGateway::Stage')
    )[0].Properties;
    expect(stage.AccessLogSetting.DestinationArn).toBeDefined();
  });
});
