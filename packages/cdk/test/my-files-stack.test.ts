import { Match, Template } from 'aws-cdk-lib/assertions';
import * as cdk from 'aws-cdk-lib';
import { processedStackInputSchema } from '../lib/stack-input';
import { createStacks } from '../lib/create-stacks';
import { stackInput } from './stack-input.fixture';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';

const mainTemplate = (myFilesEnabled: boolean) => {
  const app = new cdk.App({
    context: { [BUNDLING_STACKS]: [], [DISABLE_ASSET_STAGING_CONTEXT]: true },
  });
  const params = processedStackInputSchema.parse({
    ...stackInput,
    myFilesEnabled,
  });
  const { generativeAiUseCasesStack } = createStacks(app, params);
  return Template.fromStack(generativeAiUseCasesStack);
};

describe('My Files', () => {
  const bucketsWhenOff = Object.keys(
    mainTemplate(false).findResources('AWS::S3::Bucket')
  ).length;

  test('on: a role for the runtimes to assume, named in their config', () => {
    const template = mainTemplate(true);
    template.hasResourceProperties('AWS::IAM::Role', {
      Description:
        'Assumed by the AgentCore runtimes, scoped per request to one user',
    });
    template.hasResourceProperties('AWS::SSM::Parameter', {
      Value: Match.objectLike({
        'Fn::Join': Match.arrayWith([
          Match.arrayWith([
            Match.stringLikeRegexp('myFilesRoleArn'),
            Match.stringLikeRegexp('myFilesBucket'),
            Match.stringLikeRegexp(
              'myFilesMaxFileSizeMB":1024.*myFilesMaxTotalSizeGB":10'
            ),
          ]),
        ]),
      }),
    });
    // A bucket of their own, apart from the file bucket
    template.resourceCountIs('AWS::S3::Bucket', bucketsWhenOff + 1);
    template.hasOutput('MyFilesEnabled', { Value: 'true' });
  });

  test('off (the default): no role, and the web and API are told', () => {
    const template = mainTemplate(false);
    template.resourcePropertiesCountIs(
      'AWS::IAM::Role',
      {
        Description:
          'Assumed by the AgentCore runtimes, scoped per request to one user',
      },
      0
    );
    expect(Object.keys(template.findResources('AWS::S3::Bucket')).length).toBe(
      bucketsWhenOff
    );
    template.hasOutput('MyFilesEnabled', { Value: 'false' });
  });
});
