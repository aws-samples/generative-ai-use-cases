import { Stack, StackProps, CfnOutput, Duration } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import {
  Auth,
  Api,
  Web,
  Database,
  Rag,
  Transcribe,
  CommonWebAcl,
  SpeechToSpeech,
  McpApi,
  AgentCore,
  UseCaseBuilder,
} from './construct';
import { loadMCPConfig, extractSafeMCPConfig } from './utils/mcp-config-loader';
import { CfnWebACLAssociation } from 'aws-cdk-lib/aws-wafv2';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import { ProcessedStackInput } from './stack-input';
import { expireUserFiles } from './utils/file-expiration';
import {
  InterfaceVpcEndpoint,
  IVpc,
  ISecurityGroup,
  SecurityGroup,
} from 'aws-cdk-lib/aws-ec2';
import { Bucket } from 'aws-cdk-lib/aws-s3';
import { AgentCoreStack } from './agent-core-stack';
import { ResearchAgentCoreStack } from './research-agent-core-stack';
import { ClosedNetworkStack } from './closed-network-stack';
import {
  closedNetworkWebConfig,
  requiredClosedNetworkVpcEndpoints,
} from './utils/closed-network';
import * as path from 'path';
import { StackOutputs } from './construct/stack-outputs';
import { REMOTE_OUTPUT_KEYS } from './remote-output-keys';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import {
  ArnPrincipal,
  Effect,
  PolicyStatement,
  Role,
} from 'aws-cdk-lib/aws-iam';
import {
  AGENT_OUTPUT_CREATE_ONLY_CONDITION,
  AGENT_OUTPUT_KEY_PATTERN,
  MY_FILE_KEY_PATTERN,
  agentCoreRuntimeConfigParameterName,
} from '../consts';

export interface GenerativeAiUseCasesStackProps extends StackProps {
  readonly params: ProcessedStackInput;
  // RAG Knowledge Base
  readonly knowledgeBaseId?: string;
  readonly knowledgeBaseDataSourceBucketName?: string;
  // Agent
  readonly agentStack?: Stack;
  // Agent Core
  readonly createGenericAgentCoreRuntime?: boolean;
  readonly agentBuilderEnabled?: boolean;
  readonly agentCoreStack?: AgentCoreStack;
  // Research Agent Core
  readonly researchAgentEnabled?: boolean;
  readonly researchAgentCoreStack?: ResearchAgentCoreStack;
  // Video Generation
  readonly videoBucketRegionMap: Record<string, string>;
  // Guardrail
  readonly guardrailIdentifier?: string;
  readonly guardrailVersion?: string;
  // WAF
  readonly webAclId?: string;
  // Custom Domain
  readonly cert?: ICertificate;
  // Image build environment
  readonly isSageMakerStudio: boolean;
  // Closed network
  readonly vpc?: IVpc;
  readonly apiGatewayVpcEndpoint?: InterfaceVpcEndpoint;
  readonly webBucket?: Bucket;
  // ALB origin / web URL are read from this stack via StackOutputs
  // (no Fn::ImportValue, so no export-in-use deadlock when the
  // custom domain is toggled).
  readonly closedNetworkStack?: ClosedNetworkStack;
}

export class GenerativeAiUseCasesStack extends Stack {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;

  constructor(
    scope: Construct,
    id: string,
    props: GenerativeAiUseCasesStackProps
  ) {
    super(scope, id, props);
    process.env.overrideWarningsEnabled = 'false';

    const params = props.params;

    // Values from other stacks are read with StackOutputs (no exports, read
    // again on every deploy)
    let agentsJson: string | undefined;

    if (params.agentEnabled && props.agentStack) {
      const agentOutputs = new StackOutputs(this, 'AgentStackOutputs', {
        stack: props.agentStack,
        outputKeys: [REMOTE_OUTPUT_KEYS.AGENTS],
      });
      agentsJson = agentOutputs.get(REMOTE_OUTPUT_KEYS.AGENTS);
    }

    let genericRuntimeArn: string | undefined;
    let genericRuntimeName: string | undefined;
    let agentBuilderRuntimeArn: string | undefined;
    let agentBuilderRuntimeName: string | undefined;
    let researchRuntimeArn: string | undefined;
    let researchRuntimeName: string | undefined;

    // Runtime info from the AgentCore stack (may be in another Region)
    if (params.createGenericAgentCoreRuntime || params.agentBuilderEnabled) {
      const outputKeys: string[] = [
        ...(params.createGenericAgentCoreRuntime
          ? [
              REMOTE_OUTPUT_KEYS.GENERIC_AGENT_CORE_RUNTIME_ARN,
              REMOTE_OUTPUT_KEYS.GENERIC_AGENT_CORE_RUNTIME_NAME,
            ]
          : []),
        ...(params.agentBuilderEnabled
          ? [
              REMOTE_OUTPUT_KEYS.AGENT_BUILDER_AGENT_CORE_RUNTIME_ARN,
              REMOTE_OUTPUT_KEYS.AGENT_BUILDER_AGENT_CORE_RUNTIME_NAME,
            ]
          : []),
      ];
      const agentCoreOutputs = new StackOutputs(this, 'AgentCoreStackOutputs', {
        stack: props.agentCoreStack!,
        outputKeys,
      });

      if (params.createGenericAgentCoreRuntime) {
        genericRuntimeArn = agentCoreOutputs.get(
          REMOTE_OUTPUT_KEYS.GENERIC_AGENT_CORE_RUNTIME_ARN
        );
        genericRuntimeName = agentCoreOutputs.get(
          REMOTE_OUTPUT_KEYS.GENERIC_AGENT_CORE_RUNTIME_NAME
        );
      }

      if (params.agentBuilderEnabled) {
        agentBuilderRuntimeArn = agentCoreOutputs.get(
          REMOTE_OUTPUT_KEYS.AGENT_BUILDER_AGENT_CORE_RUNTIME_ARN
        );
        agentBuilderRuntimeName = agentCoreOutputs.get(
          REMOTE_OUTPUT_KEYS.AGENT_BUILDER_AGENT_CORE_RUNTIME_NAME
        );
      }
    }

    // Runtime info from the Research AgentCore stack
    if (params.researchAgentEnabled) {
      const researchOutputs = new StackOutputs(
        this,
        'ResearchAgentCoreStackOutputs',
        {
          stack: props.researchAgentCoreStack!,
          outputKeys: [
            REMOTE_OUTPUT_KEYS.RESEARCH_AGENT_CORE_RUNTIME_ARN,
            REMOTE_OUTPUT_KEYS.RESEARCH_AGENT_CORE_RUNTIME_NAME,
          ],
        }
      );

      researchRuntimeArn = researchOutputs.get(
        REMOTE_OUTPUT_KEYS.RESEARCH_AGENT_CORE_RUNTIME_ARN
      );
      researchRuntimeName = researchOutputs.get(
        REMOTE_OUTPUT_KEYS.RESEARCH_AGENT_CORE_RUNTIME_NAME
      );
    }

    // Common security group for saving ENI in Closed network mode
    let securityGroups: ISecurityGroup[] | undefined = undefined;
    if (props.vpc) {
      securityGroups = [
        new SecurityGroup(this, 'LambdaSeurityGroup', {
          vpc: props.vpc,
          description: 'GenU Lambda Security Group',
          allowAllOutbound: true,
        }),
      ];
    }

    // Auth
    const auth = new Auth(this, 'Auth', {
      selfSignUpEnabled: params.selfSignUpEnabled,
      allowedIpV4AddressRanges: params.allowedIpV4AddressRanges,
      allowedIpV6AddressRanges: params.allowedIpV6AddressRanges,
      allowedSignUpEmailDomains: params.allowedSignUpEmailDomains,
      samlAuthEnabled: params.samlAuthEnabled,
    });

    // Database
    const database = new Database(this, 'Database');

    let useCaseBuilder: UseCaseBuilder | undefined;
    if (params.useCaseBuilderEnabled || params.agentBuilderEnabled) {
      useCaseBuilder = new UseCaseBuilder(this, 'UseCaseBuilder');
    }

    // RAG (if enabled)
    let rag: Rag | undefined;
    if (params.ragEnabled) {
      rag = new Rag(this, 'Rag', {
        envSuffix: params.env,
        kendraIndexLanguage: params.kendraIndexLanguage,
        kendraIndexArnInCdkContext: params.kendraIndexArn,
        kendraDataSourceBucketName: params.kendraDataSourceBucketName,
        kendraIndexScheduleEnabled: params.kendraIndexScheduleEnabled,
        kendraIndexScheduleCreateCron: params.kendraIndexScheduleCreateCron,
        kendraIndexScheduleDeleteCron: params.kendraIndexScheduleDeleteCron,
        userPoolProviderUrl: auth.userPool.userPoolProviderUrl,
        vpc: props.vpc,
        securityGroups,
      });
    }

    // Transcribe
    const transcribe = new Transcribe(this, 'Transcribe', {
      userPool: auth.userPool,
      idPool: auth.idPool,
      allowedIpV4AddressRanges: params.allowedIpV4AddressRanges,
      allowedIpV6AddressRanges: params.allowedIpV6AddressRanges,
      vpc: props.vpc,
      securityGroups,
    });

    // SpeechToSpeech (for bidirectional communication)
    const speechToSpeech = new SpeechToSpeech(this, 'SpeechToSpeech', {
      envSuffix: params.env,
      userPool: auth.userPool,
      speechToSpeechModelIds: params.speechToSpeechModelIds,
      crossAccountBedrockRoleArn: params.crossAccountBedrockRoleArn,
      vpc: props.vpc,
      securityGroups,
    });

    // API
    const api = new Api(this, 'API', {
      modelRegion: params.modelRegion,
      modelIds: params.modelIds,
      imageGenerationModelIds: params.imageGenerationModelIds,
      videoGenerationModelIds: params.videoGenerationModelIds,
      videoBucketRegionMap: props.videoBucketRegionMap,
      endpointNames: params.endpointNames,
      customAgents: params.agents,
      queryDecompositionEnabled: params.queryDecompositionEnabled,
      ragKnowledgeBaseStorageType: params.ragKnowledgeBaseStorageType,
      rerankingModelId: params.rerankingModelId,
      crossAccountBedrockRoleArn: params.crossAccountBedrockRoleArn,
      myFilesEnabled: params.myFilesEnabled,
      myFilesMaxFileSizeMB: params.myFilesMaxFileSizeMB,
      myFilesMaxTotalSizeGB: params.myFilesMaxTotalSizeGB,
      userPool: auth.userPool,
      idPool: auth.idPool,
      userPoolClient: auth.client,
      table: database.table,
      statsTable: database.statsTable,
      knowledgeBaseId: params.ragKnowledgeBaseId || props.knowledgeBaseId,
      agentDocumentSearchEnabled:
        params.agentBuilderEnabled &&
        params.ragKnowledgeBaseEnabled &&
        !!props.agentCoreStack?.runtimeRole,
      agents: agentsJson,
      guardrailIdentify: props.guardrailIdentifier,
      guardrailVersion: props.guardrailVersion,
      vpc: props.vpc,
      securityGroups,
      apiGatewayVpcEndpoint: props.apiGatewayVpcEndpoint,
      additionalApiGatewayVpcEndpoints:
        params.closedNetworkApiGatewayVpcEndpointIds?.map((vpcEndpointId) =>
          InterfaceVpcEndpoint.fromInterfaceVpcEndpointAttributes(
            this,
            `ApiGatewayVpcEndpoint-${vpcEndpointId}`,
            { vpcEndpointId, port: 443 }
          )
        ),
      // RAG Kendra
      kendraIndexId: rag?.kendraIndexId,
      kendraIndexLanguage: rag?.kendraIndexLanguage,
      // Use Case Builder / Agent Builder
      useCaseBuilderTable: useCaseBuilder?.useCaseBuilderTable,
      useCaseIdIndexName: useCaseBuilder?.useCaseIdIndexName,
      agentBuilderRuntimeArn,
      // Transcribe
      audioBucket: transcribe.audioBucket,
      transcriptBucket: transcribe.transcriptBucket,
      // Speech to Speech
      speechToSpeechTaskFunctionArn:
        speechToSpeech.speechToSpeechTaskFunctionArn,
      speechToSpeechModelIds: params.speechToSpeechModelIds,
      // IP restrictions
      allowedIpV4AddressRanges: params.allowedIpV4AddressRanges ?? undefined,
      allowedIpV6AddressRanges: params.allowedIpV6AddressRanges ?? undefined,
      // Knowledge Base data source bucket
      knowledgeBaseDataSourceBucketName:
        props.knowledgeBaseDataSourceBucketName,
      dataSourceBucketName: rag?.dataSourceBucketName,
      dataSourcePrefix: rag?.dataSourcePrefix,
    });

    // Delete files users added or generated after the configured days
    expireUserFiles(params.fileExpirationDays, api.fileBucket, [
      transcribe.audioBucket,
      transcribe.transcriptBucket,
    ]);

    // AgentCore runtimes store output files in the file bucket under the
    // caller's prefix. Their stack is deployed before this one, so the user
    // pool (to verify the caller's id token) and the bucket are published in
    // an SSM parameter that the runtimes read at request time.
    const agentCoreRuntimeRole = props.agentCoreStack?.runtimeRole;
    if (agentCoreRuntimeRole) {
      // The users' own files. The runtime role itself gets no access to them:
      // for each request the runtime assumes this role with a session policy
      // that names the verified caller's prefix, so even code running in the
      // runtime can reach only that user's files.
      let myFilesRole: Role | undefined;
      const myFilesBucket = api.myFilesBucket;
      if (myFilesBucket) {
        myFilesRole = new Role(this, 'AgentCoreMyFilesRole', {
          assumedBy: new ArnPrincipal(agentCoreRuntimeRole.roleArn),
          description:
            'Assumed by the AgentCore runtimes, scoped per request to one user',
          maxSessionDuration: Duration.hours(1),
        });
        myFilesRole.addToPolicy(
          new PolicyStatement({
            effect: Effect.ALLOW,
            actions: ['s3:GetObject', 's3:PutObject'],
            resources: [myFilesBucket.arnForObjects(MY_FILE_KEY_PATTERN)],
          })
        );
        myFilesRole.addToPolicy(
          new PolicyStatement({
            effect: Effect.ALLOW,
            actions: ['s3:ListBucket'],
            resources: [myFilesBucket.bucketArn],
            conditions: { StringLike: { 's3:prefix': [MY_FILE_KEY_PATTERN] } },
          })
        );
      }

      new StringParameter(this, 'AgentCoreRuntimeConfig', {
        parameterName: agentCoreRuntimeConfigParameterName(params.env),
        stringValue: this.toJsonString({
          userPoolId: auth.userPool.userPoolId,
          userPoolClientId: auth.client.userPoolClientId,
          fileBucket: api.fileBucket.bucketName,
          fileBucketRegion: this.region,
          ...(api.agentDocumentSearchFunction && {
            documentSearchFunction: api.agentDocumentSearchFunction.functionArn,
          }),
          // The role, and the limits that agents' writes count against too
          ...(myFilesRole && myFilesBucket
            ? {
                myFilesRoleArn: myFilesRole.roleArn,
                myFilesBucket: myFilesBucket.bucketName,
                myFilesMaxFileSizeMB: params.myFilesMaxFileSizeMB,
                myFilesMaxTotalSizeGB: params.myFilesMaxTotalSizeGB,
              }
            : {}),
        }),
      });
      // Agents search documents through this function with the caller's id
      // token (#1870)
      api.agentDocumentSearchFunction?.addPermission('AgentCoreRuntimeInvoke', {
        principal: new ArnPrincipal(agentCoreRuntimeRole.roleArn),
        action: 'lambda:InvokeFunction',
      });
      api.fileBucket.addToResourcePolicy(
        new PolicyStatement({
          effect: Effect.ALLOW,
          principals: [new ArnPrincipal(agentCoreRuntimeRole.roleArn)],
          actions: ['s3:PutObject'],
          resources: [api.fileBucket.arnForObjects(AGENT_OUTPUT_KEY_PATTERN)],
          conditions: AGENT_OUTPUT_CREATE_ONLY_CONDITION,
        })
      );
    }

    // WAF
    if (
      params.allowedIpV4AddressRanges ||
      params.allowedIpV6AddressRanges ||
      params.allowedCountryCodes
    ) {
      const regionalWaf = new CommonWebAcl(this, 'RegionalWaf', {
        scope: 'REGIONAL',
        allowedIpV4AddressRanges: params.allowedIpV4AddressRanges,
        allowedIpV6AddressRanges: params.allowedIpV6AddressRanges,
        allowedCountryCodes: params.allowedCountryCodes,
      });
      new CfnWebACLAssociation(this, 'ApiWafAssociation', {
        resourceArn: api.api.deploymentStage.stageArn,
        webAclArn: regionalWaf.webAclArn,
      });
      new CfnWebACLAssociation(this, 'UserPoolWafAssociation', {
        resourceArn: auth.userPool.userPoolArn,
        webAclArn: regionalWaf.webAclArn,
      });
    }

    // Load MCP configuration for Web frontend
    const mcpServers = loadMCPConfig(
      path.join(
        __dirname,
        '../lambda-python/generic-agent-core-runtime/mcp-configs/agent-builder/mcp.json'
      )
    );
    const safeMCPConfig = extractSafeMCPConfig(mcpServers);

    // MCP
    let mcpEndpoint: string | null = null;
    if (params.mcpEnabled) {
      const mcpApi = new McpApi(this, 'McpApi', {
        idPool: auth.idPool,
        isSageMakerStudio: props.isSageMakerStudio,
        vpc: props.vpc,
        securityGroups,
      });
      mcpEndpoint = mcpApi.endpoint;
    }

    // Create AgentCore construct for external runtimes and permissions
    if (
      params.agentCoreExternalRuntimes.length > 0 ||
      genericRuntimeArn ||
      agentBuilderRuntimeArn ||
      researchRuntimeArn
    ) {
      new AgentCore(this, 'AgentCore', {
        agentCoreExternalRuntimes: params.agentCoreExternalRuntimes,
        idPool: auth.idPool,
        genericRuntimeArn,
        agentBuilderRuntimeArn,
        researchRuntimeArn,
      });
    }

    // Web Frontend
    // In closed network mode, hide what cannot work there and drop unreachable models
    const webConfig = closedNetworkWebConfig({
      closedNetworkMode: params.closedNetworkMode,
      region: this.region,
      hiddenUseCases: params.hiddenUseCases,
      imageGenerationModelIds: api.imageGenerationModelIds,
      videoGenerationModelIds: api.videoGenerationModelIds,
      vpcEndpointNames: params.closedNetworkMode
        ? requiredClosedNetworkVpcEndpoints(params)
        : [],
    });
    const web = new Web(this, 'Api', {
      // Auth
      userPoolId: auth.userPool.userPoolId,
      userPoolClientId: auth.client.userPoolClientId,
      idPoolId: auth.idPool.identityPoolId,
      selfSignUpEnabled: params.selfSignUpEnabled,
      samlAuthEnabled: params.samlAuthEnabled,
      samlCognitoDomainName: params.samlCognitoDomainName,
      samlCognitoFederatedIdentityProviderName:
        params.samlCognitoFederatedIdentityProviderName,
      // Backend
      apiEndpointUrl: api.api.url,
      predictStreamFunctionArn: api.predictStreamFunction.functionArn,
      ragEnabled: params.ragEnabled,
      ragKnowledgeBaseEnabled: params.ragKnowledgeBaseEnabled,
      ragKnowledgeBaseStorageType: params.ragKnowledgeBaseStorageType,
      agentEnabled: params.agentEnabled || params.agents.length > 0,
      flows: params.flows,
      flowStreamFunctionArn: api.invokeFlowFunction.functionArn,
      optimizePromptFunctionArn: api.optimizePromptFunction.functionArn,
      webAclId: props.webAclId,
      modelRegion: api.modelRegion,
      modelIds: api.modelIds,
      imageGenerationModelIds: webConfig.imageGenerationModelIds,
      videoGenerationModelIds: webConfig.videoGenerationModelIds,
      endpointNames: api.endpointNames,
      builtinAgentsJson: agentsJson || '[]',
      customAgentsJson: JSON.stringify(params.agents),
      inlineAgents: params.inlineAgents,
      useCaseBuilderEnabled: params.useCaseBuilderEnabled,
      myFilesEnabled: params.myFilesEnabled,
      speechToSpeechNamespace: speechToSpeech.namespace,
      speechToSpeechEventApiEndpoint: speechToSpeech.eventApiEndpoint,
      speechToSpeechModelIds: params.speechToSpeechModelIds,
      mcpEnabled: params.mcpEnabled,
      mcpEndpoint,
      mcpServersConfig: safeMCPConfig,
      agentCoreEnabled:
        params.createGenericAgentCoreRuntime ||
        params.agentCoreExternalRuntimes.length > 0,
      agentCoreGenericRuntime: genericRuntimeArn
        ? {
            name: genericRuntimeName || 'GenericAgentCoreRuntime',
            arn: genericRuntimeArn,
            description: 'Generic Agent Core Runtime for custom agents',
          }
        : undefined,
      agentBuilderEnabled: params.agentBuilderEnabled,
      agentBuilderWebSearchEnabled: params.agentBuilderWebSearchEnabled,
      agentCoreAgentBuilderRuntime: agentBuilderRuntimeArn
        ? {
            name: agentBuilderRuntimeName || 'AgentBuilderAgentCoreRuntime',
            arn: agentBuilderRuntimeArn,
            description: 'Agent Core Runtime for AgentBuilder',
          }
        : undefined,
      agentCoreExternalRuntimes: params.agentCoreExternalRuntimes,
      agentCoreRegion: params.agentCoreRegion,
      researchAgentEnabled: params.researchAgentEnabled,
      researchAgentRuntime: researchRuntimeArn
        ? {
            name: researchRuntimeName || 'ResearchAgentCoreRuntime',
            arn: researchRuntimeArn,
            description: 'Research Agent Core Runtime with Claude Agent SDK',
          }
        : undefined,
      // Frontend
      hiddenUseCases: webConfig.hiddenUseCases,
      voiceInputEnabled: webConfig.voiceInputEnabled,
      // Custom Domain
      cert: props.cert,
      hostName: params.hostName,
      domainName: params.domainName,
      hostedZoneId: params.hostedZoneId,
      // Closed network
      webBucket: props.webBucket,
      // Branding
      brandingConfig: params.brandingConfig,
    });

    // Update API handler with web URL for CORS.
    // In closed network mode, web.webUrl is a placeholder ('CLOSED_NETWORK_MODE')
    // because the real URL is owned by ClosedNetworkStack. Read it via
    // StackOutputs (no Fn::ImportValue, read on every deploy) and allow both
    // the ALB DNS origin and the custom domain so an ALB-DNS test env can move
    // to a domain with a single deploy and no CORS gap during the transition.
    let allowedOrigins: string[] = [web.webUrl];
    let displayWebUrl = web.webUrl;
    if (props.closedNetworkStack) {
      const closedNetworkOutputs = new StackOutputs(
        this,
        'ClosedNetworkStackOutputs',
        {
          stack: props.closedNetworkStack,
          outputKeys: [
            REMOTE_OUTPUT_KEYS.CLOSED_NETWORK_ALB_ORIGIN,
            REMOTE_OUTPUT_KEYS.CLOSED_NETWORK_WEB_URL,
          ],
        }
      );
      const albOrigin = closedNetworkOutputs.get(
        REMOTE_OUTPUT_KEYS.CLOSED_NETWORK_ALB_ORIGIN
      );
      const closedWebUrl = closedNetworkOutputs.get(
        REMOTE_OUTPUT_KEYS.CLOSED_NETWORK_WEB_URL
      );
      allowedOrigins = [albOrigin, closedWebUrl];
      displayWebUrl = closedWebUrl;
    }
    // Opt-in extra origins (local development). Empty by default, so the API
    // only answers the deployed frontend unless a developer asks otherwise.
    allowedOrigins = [...allowedOrigins, ...params.allowedDevOrigins];
    api.apiHandler.addEnvironment('ALLOWED_ORIGINS', allowedOrigins.join(','));

    // Cfn Outputs
    new CfnOutput(this, 'Region', {
      value: this.region,
    });

    new CfnOutput(this, 'WebUrl', {
      value: displayWebUrl,
    });

    new CfnOutput(this, 'ApiEndpoint', {
      value: api.api.url,
    });

    new CfnOutput(this, 'UserPoolId', { value: auth.userPool.userPoolId });

    new CfnOutput(this, 'UserPoolClientId', {
      value: auth.client.userPoolClientId,
    });

    new CfnOutput(this, 'IdPoolId', { value: auth.idPool.identityPoolId });

    new CfnOutput(this, 'PredictStreamFunctionArn', {
      value: api.predictStreamFunction.functionArn,
    });

    new CfnOutput(this, 'OptimizePromptFunctionArn', {
      value: api.optimizePromptFunction.functionArn,
    });

    new CfnOutput(this, 'InvokeFlowFunctionArn', {
      value: api.invokeFlowFunction.functionArn,
    });

    new CfnOutput(this, 'Flows', {
      value: Buffer.from(JSON.stringify(params.flows)).toString('base64'),
    });

    new CfnOutput(this, 'RagEnabled', {
      value: params.ragEnabled.toString(),
    });

    new CfnOutput(this, 'RagKnowledgeBaseEnabled', {
      value: params.ragKnowledgeBaseEnabled.toString(),
    });

    new CfnOutput(this, 'RagKnowledgeBaseStorageType', {
      value: params.ragKnowledgeBaseStorageType,
    });

    new CfnOutput(this, 'AgentEnabled', {
      value: (params.agentEnabled || params.agents.length > 0).toString(),
    });

    new CfnOutput(this, 'SelfSignUpEnabled', {
      value: params.selfSignUpEnabled.toString(),
    });

    new CfnOutput(this, 'ModelRegion', {
      value: api.modelRegion,
    });

    new CfnOutput(this, 'ModelIds', {
      value: JSON.stringify(api.modelIds),
    });

    new CfnOutput(this, 'ImageGenerateModelIds', {
      value: JSON.stringify(webConfig.imageGenerationModelIds),
    });

    new CfnOutput(this, 'VideoGenerateModelIds', {
      value: JSON.stringify(webConfig.videoGenerationModelIds),
    });

    new CfnOutput(this, 'EndpointNames', {
      value: JSON.stringify(api.endpointNames),
    });

    new CfnOutput(this, 'SamlAuthEnabled', {
      value: params.samlAuthEnabled.toString(),
    });

    new CfnOutput(this, 'SamlCognitoDomainName', {
      value: params.samlCognitoDomainName ?? '',
    });

    new CfnOutput(this, 'SamlCognitoFederatedIdentityProviderName', {
      value: params.samlCognitoFederatedIdentityProviderName ?? '',
    });

    new CfnOutput(this, 'Agents', {
      value: Buffer.from(JSON.stringify(api.agents)).toString('base64'),
    });

    new CfnOutput(this, 'InlineAgents', {
      value: params.inlineAgents.toString(),
    });

    new CfnOutput(this, 'UseCaseBuilderEnabled', {
      value: params.useCaseBuilderEnabled.toString(),
    });

    new CfnOutput(this, 'MyFilesEnabled', {
      value: params.myFilesEnabled.toString(),
    });

    new CfnOutput(this, 'HiddenUseCases', {
      value: JSON.stringify(webConfig.hiddenUseCases),
    });

    new CfnOutput(this, 'VoiceInputEnabled', {
      value: webConfig.voiceInputEnabled.toString(),
    });

    new CfnOutput(this, 'SpeechToSpeechNamespace', {
      value: speechToSpeech.namespace,
    });

    new CfnOutput(this, 'SpeechToSpeechEventApiEndpoint', {
      value: speechToSpeech.eventApiEndpoint,
    });

    new CfnOutput(this, 'SpeechToSpeechModelIds', {
      value: JSON.stringify(params.speechToSpeechModelIds),
    });

    new CfnOutput(this, 'McpEnabled', {
      value: params.mcpEnabled.toString(),
    });

    new CfnOutput(this, 'McpEndpoint', {
      value: mcpEndpoint ?? '',
    });

    new CfnOutput(this, 'AgentCoreEnabled', {
      value: (
        params.createGenericAgentCoreRuntime ||
        params.agentCoreExternalRuntimes.length > 0
      ).toString(),
    });

    new CfnOutput(this, 'AgentCoreGenericRuntime', {
      value: genericRuntimeArn
        ? JSON.stringify({
            name: genericRuntimeName || 'GenericAgentCoreRuntime',
            arn: genericRuntimeArn,
          })
        : 'null',
    });

    new CfnOutput(this, 'AgentCoreAgentBuilderEnabled', {
      value: params.agentBuilderEnabled.toString(),
    });

    new CfnOutput(this, 'AgentCoreAgentBuilderRuntime', {
      value: agentBuilderRuntimeArn
        ? JSON.stringify({
            name: agentBuilderRuntimeName || 'AgentBuilderAgentCoreRuntime',
            arn: agentBuilderRuntimeArn,
          })
        : 'null',
    });

    new CfnOutput(this, 'AgentCoreExternalRuntimes', {
      value: JSON.stringify(params.agentCoreExternalRuntimes),
    });

    new CfnOutput(this, 'McpServersConfig', {
      value: safeMCPConfig,
    });

    // Additional outputs for backend development
    new CfnOutput(this, 'TableName', {
      value: database.table.tableName,
    });

    new CfnOutput(this, 'StatsTableName', {
      value: database.statsTable.tableName,
    });

    new CfnOutput(this, 'BucketName', {
      value: api.fileBucket.bucketName,
    });

    new CfnOutput(this, 'QueryDecompositionEnabled', {
      value: params.queryDecompositionEnabled.toString(),
    });

    new CfnOutput(this, 'RerankingModelId', {
      value: params.rerankingModelId ?? '',
    });

    if (useCaseBuilder?.useCaseBuilderTable) {
      new CfnOutput(this, 'UseCaseTableName', {
        value: useCaseBuilder.useCaseBuilderTable.tableName,
      });

      new CfnOutput(this, 'UseCaseIdIndexName', {
        value: useCaseBuilder.useCaseIdIndexName,
      });
    }

    if (transcribe?.audioBucket) {
      new CfnOutput(this, 'AudioBucketName', {
        value: transcribe.audioBucket.bucketName,
      });
    }

    if (transcribe?.transcriptBucket) {
      new CfnOutput(this, 'TranscriptBucketName', {
        value: transcribe.transcriptBucket.bucketName,
      });
    }

    if (params.ragEnabled && rag?.kendraIndexId) {
      new CfnOutput(this, 'IndexId', {
        value: rag.kendraIndexId,
      });
    }

    this.userPool = auth.userPool;
    this.userPoolClient = auth.client;

    this.exportValue(this.userPool.userPoolId);
    this.exportValue(this.userPoolClient.userPoolClientId);
  }
}
