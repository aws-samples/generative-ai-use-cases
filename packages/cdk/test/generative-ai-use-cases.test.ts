import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import * as cdk from 'aws-cdk-lib';
import {
  processedStackInputSchema,
  stackInputSchema,
} from '../lib/stack-input';
import { createStacks } from '../lib/create-stacks';
import { stackInput } from './stack-input.fixture';
import {
  BUNDLING_STACKS,
  DISABLE_ASSET_STAGING_CONTEXT,
} from 'aws-cdk-lib/cx-api';

const appContext = {
  [BUNDLING_STACKS]: [],
  [DISABLE_ASSET_STAGING_CONTEXT]: true,
};

describe('GenerativeAiUseCases', () => {
  test('matches the snapshot', () => {
    const app = new cdk.App({
      context: appContext,
    });

    const params = processedStackInputSchema.parse(stackInput);

    const {
      cloudFrontWafStack,
      ragKnowledgeBaseStack,
      agentStack,
      agentCoreStack,
      guardrailStack,
      generativeAiUseCasesStack,
      dashboardStack,
    } = createStacks(app, params);

    // Create Templates
    if (
      !cloudFrontWafStack ||
      !ragKnowledgeBaseStack ||
      !agentStack ||
      !agentCoreStack ||
      !guardrailStack ||
      !generativeAiUseCasesStack ||
      !dashboardStack
    ) {
      throw new Error('Not all stacks are created');
    }
    const cloudFrontWafTemplate = Template.fromStack(cloudFrontWafStack);
    const ragKnowledgeBaseTemplate = Template.fromStack(ragKnowledgeBaseStack);
    const agentTemplate = Template.fromStack(agentStack);
    const agentCoreTemplate = Template.fromStack(agentCoreStack);
    const guardrailTemplate = Template.fromStack(guardrailStack);
    const generativeAiUseCasesTemplate = Template.fromStack(
      generativeAiUseCasesStack
    );
    const dashboardTemplate = Template.fromStack(dashboardStack);

    // Assert
    expect(cloudFrontWafTemplate.toJSON()).toMatchSnapshot();
    expect(ragKnowledgeBaseTemplate.toJSON()).toMatchSnapshot();
    expect(agentTemplate.toJSON()).toMatchSnapshot();
    expect(agentCoreTemplate.toJSON()).toMatchSnapshot();
    expect(guardrailTemplate.toJSON()).toMatchSnapshot();
    expect(generativeAiUseCasesTemplate.toJSON()).toMatchSnapshot();
    expect(dashboardTemplate.toJSON()).toMatchSnapshot();
  });

  test('matches the snapshot (closed network mode)', () => {
    const app = new cdk.App({
      context: appContext,
    });

    const params = processedStackInputSchema.parse({
      ...stackInput,
      closedNetworkMode: true,
      closedNetworkApiGatewayVpcEndpointIds: ['vpce-0123456789abcdef0'],
    });

    const {
      closedNetworkStack,
      ragKnowledgeBaseStack,
      agentStack,
      agentCoreStack,
      guardrailStack,
      generativeAiUseCasesStack,
      dashboardStack,
    } = createStacks(app, params);

    // Create Templates
    if (
      !closedNetworkStack ||
      !ragKnowledgeBaseStack ||
      !agentStack ||
      !agentCoreStack ||
      !guardrailStack ||
      !generativeAiUseCasesStack ||
      !dashboardStack
    ) {
      throw new Error('Not all stacks are created');
    }
    const closedNetworkTemplate = Template.fromStack(closedNetworkStack);
    const ragKnowledgeBaseTemplate = Template.fromStack(ragKnowledgeBaseStack);
    const agentTemplate = Template.fromStack(agentStack);
    const agentCoreTemplate = Template.fromStack(agentCoreStack);
    const guardrailTemplate = Template.fromStack(guardrailStack);
    const generativeAiUseCasesTemplate = Template.fromStack(
      generativeAiUseCasesStack
    );
    const dashboardTemplate = Template.fromStack(dashboardStack);

    // Assert
    expect(closedNetworkTemplate.toJSON()).toMatchSnapshot();
    expect(ragKnowledgeBaseTemplate.toJSON()).toMatchSnapshot();
    expect(agentTemplate.toJSON()).toMatchSnapshot();
    expect(agentCoreTemplate.toJSON()).toMatchSnapshot();
    expect(guardrailTemplate.toJSON()).toMatchSnapshot();
    expect(generativeAiUseCasesTemplate.toJSON()).toMatchSnapshot();
    expect(dashboardTemplate.toJSON()).toMatchSnapshot();
  });

  test('warns about models that reached end of life without failing the deployment', () => {
    const app = new cdk.App({ context: appContext });
    const { generativeAiUseCasesStack } = createStacks(
      app,
      processedStackInputSchema.parse(stackInput)
    );
    if (!generativeAiUseCasesStack) throw new Error('Stack is not created');

    const annotations = Annotations.fromStack(generativeAiUseCasesStack);
    // The fixture lists a text, an image, a video and a speech-to-speech model
    // that Bedrock has retired. Each warning names the parameter to edit.
    for (const [modelId, parameter, state] of [
      [
        'anthropic.claude-3-sonnet-20240229-v1:0',
        'modelIds',
        'reached end of life on',
      ],
      [
        'stability.stable-diffusion-xl-v1',
        'imageGenerationModelIds',
        'is no longer offered',
      ],
      [
        'amazon.nova-reel-v1:0',
        'videoGenerationModelIds',
        'reached end of life on',
      ],
      [
        'amazon.nova-sonic-v1:0',
        'speechToSpeechModelIds',
        'reached end of life on',
      ],
    ]) {
      expect(
        annotations.findWarning(
          '*',
          Match.stringLikeRegexp(
            `\\(${modelId}\\) in ${parameter} ${state} .* remove it from ${parameter}`
          )
        )
      ).toHaveLength(1);
    }
    expect(annotations.findError('*', Match.anyValue())).toHaveLength(0);
  });

  test('tagKey functionality', () => {
    // Test with custom tagKey
    const appWithCustomTag = new cdk.App({
      context: appContext,
    });
    const paramsWithCustomTag = processedStackInputSchema.parse({
      ...stackInput,
      tagKey: 'CustomTag',
      tagValue: 'custom-value',
    });

    const stacksWithCustomTag = createStacks(
      appWithCustomTag,
      paramsWithCustomTag
    );

    // Test without tagKey (should use default)
    const appWithoutTagKey = new cdk.App({
      context: appContext,
    });
    const paramsWithoutTagKey = processedStackInputSchema.parse({
      ...stackInput,
      tagKey: null,
      tagValue: 'default-value',
    });

    const stacksWithoutTagKey = createStacks(
      appWithoutTagKey,
      paramsWithoutTagKey
    );

    // Assert that both scenarios create stacks successfully
    expect(stacksWithCustomTag.generativeAiUseCasesStack).toBeDefined();
    expect(stacksWithoutTagKey.generativeAiUseCasesStack).toBeDefined();

    // Test that RagKnowledgeBaseStack is created properly with custom tagKey
    if (stacksWithCustomTag.ragKnowledgeBaseStack) {
      const customTagTemplate = Template.fromStack(
        stacksWithCustomTag.ragKnowledgeBaseStack
      );
      // Check that custom resource uses the custom tag key
      customTagTemplate.hasResourceProperties('Custom::ApplyTags', {
        tag: {
          key: 'CustomTag',
          value: 'custom-value',
        },
      });
    }
  });

  test('matches the snapshot (AgentCore with VPC)', () => {
    const app = new cdk.App();

    // Simulate parameter.ts computed: isAgentCoreNetworkPrivate is derived
    // from VPC/Subnet being both provided. Do not set it manually here.
    const vpcInput = {
      ...stackInput,
      agentCoreVpcId: 'vpc-12345678',
      agentCoreSubnetIds: ['subnet-12345678', 'subnet-87654321'],
    };
    const params = processedStackInputSchema.parse({
      ...vpcInput,
      isAgentCoreNetworkPrivate: !!(
        vpcInput.agentCoreVpcId &&
        vpcInput.agentCoreSubnetIds &&
        vpcInput.agentCoreSubnetIds.length > 0
      ),
    });

    const {
      cloudFrontWafStack,
      ragKnowledgeBaseStack,
      agentStack,
      agentCoreStack,
      guardrailStack,
      generativeAiUseCasesStack,
      dashboardStack,
    } = createStacks(app, params);

    // Create Templates
    if (
      !cloudFrontWafStack ||
      !ragKnowledgeBaseStack ||
      !agentStack ||
      !agentCoreStack ||
      !guardrailStack ||
      !generativeAiUseCasesStack ||
      !dashboardStack
    ) {
      throw new Error('Not all stacks are created');
    }
    const agentCoreTemplate = Template.fromStack(agentCoreStack);

    // Assert
    expect(agentCoreTemplate.toJSON()).toMatchSnapshot();
  });

  test('matches the snapshot (AgentBuilder with web search)', () => {
    const app = new cdk.App();

    const params = processedStackInputSchema.parse({
      ...stackInput,
      agentBuilderEnabled: true,
      agentBuilderWebSearchEnabled: true,
      agentBuilderWebSearchExcludeDomains: ['excluded.example.com'],
    });

    const { agentCoreStack } = createStacks(app, params);

    if (!agentCoreStack) {
      throw new Error('AgentCore stack is not created');
    }
    const agentCoreTemplate = Template.fromStack(agentCoreStack);

    // Assert: the runtime calls InvokeWebSearch directly, without a gateway
    agentCoreTemplate.resourceCountIs('AWS::BedrockAgentCore::Gateway', 0);
    agentCoreTemplate.hasResourceProperties(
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
    agentCoreTemplate.hasResourceProperties(
      'AWS::BedrockAgentCore::Runtime',
      Match.objectLike({
        AgentRuntimeName: Match.stringLikeRegexp('^GenUAgentBuilderRuntime'),
        EnvironmentVariables: Match.objectLike({
          WEB_SEARCH_ENABLED: 'true',
          WEB_SEARCH_EXCLUDE_DOMAINS: '["excluded.example.com"]',
        }),
      })
    );
    expect(agentCoreTemplate.toJSON()).toMatchSnapshot();
  });

  test('web search is not allowed when disabled', () => {
    const app = new cdk.App();

    const params = processedStackInputSchema.parse({
      ...stackInput,
      agentBuilderEnabled: true,
      agentBuilderWebSearchEnabled: false,
    });

    const { agentCoreStack } = createStacks(app, params);

    if (!agentCoreStack) {
      throw new Error('AgentCore stack is not created');
    }
    const agentCoreTemplate = Template.fromStack(agentCoreStack);

    const template = JSON.stringify(agentCoreTemplate.toJSON());
    expect(template).not.toContain('bedrock-agentcore:InvokeWebSearch');
    expect(template).not.toContain('WEB_SEARCH_ENABLED');
  });

  test('AgentCore VPC config requires both vpcId and subnetIds', () => {
    // Only vpcId is provided -> must fail
    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        agentCoreVpcId: 'vpc-12345678',
        agentCoreSubnetIds: null,
      })
    ).toThrow();

    // Only subnetIds is provided -> must fail
    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        agentCoreVpcId: null,
        agentCoreSubnetIds: ['subnet-12345678'],
      })
    ).toThrow();

    // Both provided -> must pass
    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        agentCoreVpcId: 'vpc-12345678',
        agentCoreSubnetIds: ['subnet-12345678'],
      })
    ).not.toThrow();

    // Neither provided -> must pass (PUBLIC mode)
    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        agentCoreVpcId: null,
        agentCoreSubnetIds: null,
      })
    ).not.toThrow();
  });

  test('allowedDevOrigins is appended to the API CORS allow list', () => {
    const app = new cdk.App({ context: appContext });
    const params = processedStackInputSchema.parse({
      ...stackInput,
      allowedDevOrigins: ['http://localhost:5173'],
    });

    const { generativeAiUseCasesStack } = createStacks(app, params);
    if (!generativeAiUseCasesStack) {
      throw new Error('Stack was not created');
    }

    const template = Template.fromStack(generativeAiUseCasesStack);
    const functions = template.findResources('AWS::Lambda::Function');
    const allowedOrigins = Object.values(functions)
      .map(
        (fn) =>
          (
            fn.Properties?.Environment?.Variables as
              | Record<string, unknown>
              | undefined
          )?.ALLOWED_ORIGINS
      )
      .filter((value): value is { 'Fn::Join': unknown[] } => Boolean(value));

    // The deployed web URL is a token, so only the literal part is asserted:
    // the dev origin must be joined onto the CloudFront origin, not replace it.
    expect(allowedOrigins).toHaveLength(1);
    expect(JSON.stringify(allowedOrigins[0])).toContain(
      ',http://localhost:5173'
    );
  });

  test.each([
    { hostName: 'genai', fqdn: 'genai.example.com' },
    { hostName: null, fqdn: 'example.com' },
    { hostName: '', fqdn: 'example.com' },
  ])(
    'custom domain with hostName $hostName is served at $fqdn',
    ({ hostName, fqdn }) => {
      const app = new cdk.App({ context: appContext });
      const params = processedStackInputSchema.parse({
        ...stackInput,
        hostName,
        domainName: 'example.com',
        hostedZoneId: 'Z0000000000000000000',
      });

      const { cloudFrontWafStack, generativeAiUseCasesStack } = createStacks(
        app,
        params
      );
      if (!cloudFrontWafStack || !generativeAiUseCasesStack) {
        throw new Error('Stack was not created');
      }

      Template.fromStack(cloudFrontWafStack).hasResourceProperties(
        'AWS::CertificateManager::Certificate',
        { DomainName: fqdn }
      );
      const template = Template.fromStack(generativeAiUseCasesStack);
      template.hasResourceProperties('AWS::Route53::RecordSet', {
        Name: `${fqdn}.`,
        Type: 'A',
      });
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({ Aliases: [fqdn] }),
      });
    }
  );

  test('a managed knowledge base needs no vector store', () => {
    const app = new cdk.App();
    const params = processedStackInputSchema.parse({
      ...stackInput,
      ragKnowledgeBaseEnabled: true,
      ragKnowledgeBaseStorageType: 'managed',
    });

    const { ragKnowledgeBaseStack, generativeAiUseCasesStack } = createStacks(
      app,
      params
    );
    if (!ragKnowledgeBaseStack || !generativeAiUseCasesStack) {
      throw new Error('Stack was not created');
    }
    const template = Template.fromStack(ragKnowledgeBaseStack);

    template.hasResourceProperties('AWS::Bedrock::KnowledgeBase', {
      KnowledgeBaseConfiguration: {
        Type: 'MANAGED',
        ManagedKnowledgeBaseConfiguration: { EmbeddingModelType: 'MANAGED' },
      },
      StorageConfiguration: Match.absent(),
    });
    template.hasResourceProperties('AWS::Bedrock::DataSource', {
      DataSourceConfiguration: {
        Type: 'MANAGED_KNOWLEDGE_BASE_CONNECTOR',
        ManagedKnowledgeBaseConnectorConfiguration: {
          ConnectorParameters: Match.objectLike({
            type: 'S3',
            connectionConfiguration: Match.objectLike({
              bucketOwnerAccountId: Match.anyValue(),
            }),
            filterConfiguration: { inclusionPrefixes: ['docs/'] },
          }),
          // Synced by hand unless the deployment asks for a schedule
          SyncSchedule: Match.absent(),
        },
      },
    });
    // The documents, and each sample metadata file written without its
    // boolean attributes
    const deployment = Object.values(
      template.findResources('Custom::CDKBucketDeployment')
    )[0] as { Properties: { SourceObjectKeys: unknown[] } };
    expect(deployment.Properties.SourceObjectKeys).toHaveLength(3);

    template.resourceCountIs('AWS::OpenSearchServerless::Collection', 0);
    template.resourceCountIs('AWS::S3Vectors::VectorBucket', 0);

    // Both the API (Retrieve) and the streaming function (the RAG chat)
    // query it as a managed knowledge base
    const functions = Template.fromStack(
      generativeAiUseCasesStack
    ).findResources('AWS::Lambda::Function');
    const managedFunctions = Object.keys(functions).filter(
      (id) =>
        (
          functions[id].Properties?.Environment?.Variables as
            | Record<string, unknown>
            | undefined
        )?.KNOWLEDGE_BASE_MANAGED === 'true'
    );
    expect(managedFunctions.some((id) => id.includes('ApiHandler'))).toBe(true);
    expect(managedFunctions.some((id) => id.includes('PredictStream'))).toBe(
      true
    );
  });

  test('a managed knowledge base can sync daily', () => {
    const app = new cdk.App();
    const params = processedStackInputSchema.parse({
      ...stackInput,
      ragKnowledgeBaseEnabled: true,
      ragKnowledgeBaseStorageType: 'managed',
      ragKnowledgeBaseSyncSchedule: 'daily',
    });
    const { ragKnowledgeBaseStack } = createStacks(app, params);
    if (!ragKnowledgeBaseStack) {
      throw new Error('Stack was not created');
    }
    Template.fromStack(ragKnowledgeBaseStack).hasResourceProperties(
      'AWS::Bedrock::DataSource',
      {
        DataSourceConfiguration: {
          ManagedKnowledgeBaseConnectorConfiguration: Match.objectLike({
            SyncSchedule: { Daily: {} },
          }),
        },
      }
    );
  });

  test('a managed knowledge base rejects the settings of a vector store', () => {
    for (const setting of [
      'ragKnowledgeBaseAdvancedParsing',
      'ragKnowledgeBaseBinaryVector',
      'ragKnowledgeBaseStandbyReplicas',
    ]) {
      expect(() =>
        stackInputSchema.parse({
          ...stackInput,
          ragKnowledgeBaseEnabled: true,
          ragKnowledgeBaseStorageType: 'managed',
          [setting]: true,
        })
      ).toThrow(/ragKnowledgeBaseStorageType=managed/);
    }
  });

  test('allowedDevOrigins rejects values that are not origins', () => {
    // The API handler compares the Origin header exactly, so a path or a
    // trailing slash would silently never match.
    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        allowedDevOrigins: ['http://localhost:5173/'],
      })
    ).toThrow();

    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        allowedDevOrigins: ['localhost:5173'],
      })
    ).toThrow();

    expect(() =>
      stackInputSchema.parse({
        ...stackInput,
        allowedDevOrigins: ['http://localhost:5173', 'https://example.com'],
      })
    ).not.toThrow();
  });
  test('the opensearch collection can be put in a NextGen collection group', () => {
    const app = new cdk.App();
    const params = processedStackInputSchema.parse({
      ...stackInput,
      ragKnowledgeBaseEnabled: true,
      ragKnowledgeBaseOpenSearchNextGen: true,
    });
    const { ragKnowledgeBaseStack } = createStacks(app, params);
    if (!ragKnowledgeBaseStack) {
      throw new Error('Stack was not created');
    }
    const template = Template.fromStack(ragKnowledgeBaseStack);

    // Scales to zero when idle; NextGen requires standby replicas on the group
    template.hasResourceProperties(
      'AWS::OpenSearchServerless::CollectionGroup',
      {
        Name: 'generative-ai-use-cases-jp',
        Generation: 'NEXTGEN',
        StandbyReplicas: 'ENABLED',
        CapacityLimits: Match.objectLike({
          MinIndexingCapacityInOcu: 0,
          MinSearchCapacityInOcu: 0,
        }),
      }
    );
    template.hasResourceProperties('AWS::OpenSearchServerless::Collection', {
      Name: 'generative-ai-use-cases-jp',
      Type: 'VECTORSEARCH',
      CollectionGroupName: 'generative-ai-use-cases-jp',
      StandbyReplicas: Match.absent(),
    });
    // The index is created without an engine, which NextGen rejects
    template.hasResourceProperties('Custom::OssIndex', { nextGen: true });
  });

  test('the Classic collection stays as it was', () => {
    const app = new cdk.App();
    const params = processedStackInputSchema.parse({
      ...stackInput,
      ragKnowledgeBaseEnabled: true,
    });
    const { ragKnowledgeBaseStack } = createStacks(app, params);
    if (!ragKnowledgeBaseStack) {
      throw new Error('Stack was not created');
    }
    const template = Template.fromStack(ragKnowledgeBaseStack);
    template.resourceCountIs('AWS::OpenSearchServerless::CollectionGroup', 0);
    template.hasResourceProperties('AWS::OpenSearchServerless::Collection', {
      Name: 'generative-ai-use-cases-jp',
      CollectionGroupName: Match.absent(),
      StandbyReplicas: 'DISABLED',
    });
    template.hasResourceProperties('Custom::OssIndex', {
      nextGen: Match.absent(),
    });
  });

  test('NextGen is only for the opensearch storage type', () => {
    const app = new cdk.App();
    const params = processedStackInputSchema.parse({
      ...stackInput,
      ragKnowledgeBaseEnabled: true,
      ragKnowledgeBaseStorageType: 's3vectors',
      ragKnowledgeBaseOpenSearchNextGen: true,
    });
    expect(() => createStacks(app, params)).toThrow(
      /ragKnowledgeBaseOpenSearchNextGen is only for the opensearch storage type/
    );
  });
});
