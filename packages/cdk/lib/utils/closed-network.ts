import { StackInput } from '../stack-input';

type ClosedNetworkParams = Pick<
  StackInput,
  | 'region'
  | 'hiddenUseCases'
  | 'imageGenerationModelIds'
  | 'videoGenerationModelIds'
  | 'speechToSpeechModelIds'
  | 'ragEnabled'
  | 'agentEnabled'
  | 'searchAgentEnabled'
  | 'searchApiKey'
  | 'agents'
  | 'inlineAgents'
  | 'agentBuilderEnabled'
  | 'createGenericAgentCoreRuntime'
  | 'researchAgentEnabled'
  | 'agentCoreExternalRuntimes'
  | 'agentCoreGatewayArns'
  | 'agentCoreVpcId'
  | 'closedNetworkAdditionalVpcEndpoints'
  | 'mcpEnabled'
  | 'samlAuthEnabled'
  | 'allowedIpV4AddressRanges'
  | 'allowedIpV6AddressRanges'
  | 'allowedCountryCodes'
  | 'hostName'
  | 'domainName'
  | 'closedNetworkCertificateArn'
  | 'closedNetworkDomainName'
  | 'closedNetworkCreateVpcEndpoints'
  | 'closedNetworkCreateTestEnvironment'
  | 'closedNetworkCreateResolverEndpoint'
>;

type ModelIdOrConfig = string | { modelId: string; region: string };

// Interface VPC Endpoints that every closed network deployment needs:
// the browser path (API Gateway, Lambda streaming, Cognito, S3 presigned URLs),
// model calls (Bedrock Runtime / Agent Runtime, which also serves Optimize Prompt)
// and the platform (ECR / CloudWatch Logs for Lambda and Fargate, STS).
export const ALWAYS_REQUIRED_VPC_ENDPOINTS = [
  'ApiGateway',
  'Lambda',
  'CognitoIdp',
  'CognitoIdentity',
  'S3',
  'Bedrock',
  'BedrockAgent',
  'Ecr',
  'EcrDocker',
  'CloudWatchLogs',
  'Sts',
] as const;

export const OPTIONAL_VPC_ENDPOINTS = [
  'Transcribe',
  'TranscribeStreaming',
  'Polly',
  'AgentCore',
  'AgentCoreGateway',
  'BedrockAgentApi',
  'Kendra',
  'Ssm',
] as const;

export type ClosedNetworkVpcEndpointName =
  | (typeof ALWAYS_REQUIRED_VPC_ENDPOINTS)[number]
  | (typeof OPTIONAL_VPC_ENDPOINTS)[number];

const isVisible = (
  params: ClosedNetworkParams,
  useCase: keyof NonNullable<StackInput['hiddenUseCases']>
): boolean => !params.hiddenUseCases?.[useCase];

export const isAgentCoreUsed = (params: ClosedNetworkParams): boolean =>
  params.agentBuilderEnabled ||
  params.createGenericAgentCoreRuntime ||
  params.researchAgentEnabled ||
  (params.agentCoreExternalRuntimes?.length ?? 0) > 0;

/**
 * Interface VPC Endpoints the closed VPC needs for the features that are enabled.
 * Endpoints for disabled features are not created, since each one is billed per AZ.
 */
export const requiredClosedNetworkVpcEndpoints = (
  params: ClosedNetworkParams
): ClosedNetworkVpcEndpointName[] => {
  const optional: Record<(typeof OPTIONAL_VPC_ENDPOINTS)[number], boolean> = {
    // Batch transcription (Transcribe page, Meeting Minutes from a file)
    Transcribe:
      isVisible(params, 'transcribe') || isVisible(params, 'meetingMinutes'),
    // Microphone input (Transcribe, Meeting Minutes, Translate)
    TranscribeStreaming:
      isVisible(params, 'transcribe') ||
      isVisible(params, 'meetingMinutes') ||
      isVisible(params, 'translate'),
    // Read aloud (Translate)
    Polly: isVisible(params, 'translate'),
    AgentCore: isAgentCoreUsed(params),
    // MCP servers in the runtime call an AgentCore Gateway: configured gateways,
    // or the Agent Builder MCP presets that point at one
    AgentCoreGateway:
      (params.agentCoreGatewayArns?.length ?? 0) > 0 ||
      params.agentBuilderEnabled,
    // GetAgentAlias / ListAgentActionGroups for Bedrock Agents
    BedrockAgentApi:
      params.agentEnabled ||
      params.searchAgentEnabled ||
      (params.agents?.length ?? 0) > 0,
    Kendra: params.ragEnabled,
    // The generic and Agent Builder runtimes read their config from SSM
    Ssm: params.agentBuilderEnabled || params.createGenericAgentCoreRuntime,
  };
  const selected: string[] = [
    ...ALWAYS_REQUIRED_VPC_ENDPOINTS,
    ...OPTIONAL_VPC_ENDPOINTS.filter((name) => optional[name]),
  ];
  // Endpoints kept on request, e.g. ones that other workloads in an imported VPC use
  for (const name of params.closedNetworkAdditionalVpcEndpoints ?? []) {
    if (!selected.includes(name)) selected.push(name);
  }
  return selected as ClosedNetworkVpcEndpointName[];
};

const regionOf = (model: ModelIdOrConfig, defaultRegion: string) =>
  typeof model === 'string' ? defaultRegion : model.region;

const modelIdOf = (model: ModelIdOrConfig) =>
  typeof model === 'string' ? model : model.modelId;

export type ClosedNetworkWarning = { id: string; message: string };

/**
 * Settings that are enabled but do not work, or are ignored, in closed network mode.
 * They are reported as CDK warnings at synth time so they show up before deployment.
 */
export const closedNetworkWarnings = (
  params: ClosedNetworkParams,
  modelRegion: string
): ClosedNetworkWarning[] => {
  const warnings: ClosedNetworkWarning[] = [];
  const add = (id: string, message: string) =>
    warnings.push({ id: `genu:closedNetwork:${id}`, message });

  const crossRegion = (models: ModelIdOrConfig[] | undefined) =>
    (models ?? [])
      .filter((m) => regionOf(m, modelRegion) !== params.region)
      .map(modelIdOf);

  const image = crossRegion(params.imageGenerationModelIds);
  if (isVisible(params, 'image') && image.length > 0) {
    add(
      'imageModelRegion',
      `Image generation models outside ${params.region} cannot be reached from the closed VPC and are not shown in the UI: ${image.join(', ')}`
    );
  }
  const video = crossRegion(params.videoGenerationModelIds);
  if (isVisible(params, 'video') && video.length > 0) {
    add(
      'videoModelRegion',
      `Video generation models outside ${params.region} cannot be reached from the closed VPC and are not shown in the UI: ${video.join(', ')}`
    );
  }
  if (
    isVisible(params, 'voiceChat') &&
    (params.speechToSpeechModelIds?.length ?? 0) > 0
  ) {
    add(
      'voiceChat',
      'Voice Chat is not available in closed network mode and is hidden in the UI. Set hiddenUseCases.voiceChat to true to silence this warning.'
    );
  }
  if (isVisible(params, 'webContent')) {
    add(
      'webContent',
      'Web Content Extraction can only fetch pages reachable from the closed VPC (for example, intranet pages), not the internet. Set hiddenUseCases.webContent to true if you do not need it.'
    );
  }
  // Served over HTTP: browsers offer the microphone and the camera only to
  // pages served over HTTPS
  if (
    !(params.closedNetworkCertificateArn && params.closedNetworkDomainName) &&
    (
      ['transcribe', 'meetingMinutes', 'translate', 'videoAnalyzer'] as const
    ).some((useCase) => isVisible(params, useCase))
  ) {
    add(
      'http',
      'GenU is served over HTTP, where browsers do not allow the microphone and the camera: voice input in the chat, microphone and screen audio input for transcription, and Video Analysis do not work. Set closedNetworkCertificateArn and closedNetworkDomainName to serve it over HTTPS.'
    );
  }
  if (params.samlAuthEnabled) {
    add(
      'saml',
      'SAML authentication is not available in closed network mode. Cognito sign-in through a user pool domain cannot be reached through VPC endpoints, and a user pool with a domain cannot be used through the Cognito VPC endpoint, so sign-in may fail for all users.'
    );
  }
  if (params.searchAgentEnabled || params.searchApiKey) {
    add(
      'searchAgent',
      'The search agent calls an external search API and needs internet access, which the closed VPC does not have.'
    );
  }
  if (params.agentBuilderEnabled || params.createGenericAgentCoreRuntime) {
    add(
      'agentCoreInternetTools',
      'AgentCore Runtime runs inside the closed VPC. Tools that need the internet (URL fetch, MCP servers that call external APIs or install packages from npm/PyPI at run time) do not work. MCP servers on your own network, AWS services with VPC endpoints, and the AgentCore Web Search tool (agentBuilderWebSearchEnabled) do.'
    );
  }
  if (params.agentCoreVpcId) {
    add(
      'agentCoreVpcId',
      'agentCoreVpcId / agentCoreSubnetIds are ignored in closed network mode. The AgentCore Runtime uses the closed VPC.'
    );
  }
  const otherRegionRuntimes = (params.agentCoreExternalRuntimes ?? [])
    .filter((r) => r.arn.split(':')[3] && r.arn.split(':')[3] !== params.region)
    .map((r) => r.name);
  if (otherRegionRuntimes.length > 0) {
    add(
      'externalRuntimeRegion',
      `External AgentCore runtimes outside ${params.region} cannot be reached through the closed VPC: ${otherRegionRuntimes.join(', ')}`
    );
  }
  if (params.mcpEnabled) {
    add(
      'mcp',
      'MCP chat servers that call external APIs or download packages at run time do not work without internet access.'
    );
  }
  if (
    params.allowedIpV4AddressRanges ||
    params.allowedIpV6AddressRanges ||
    params.allowedCountryCodes
  ) {
    add(
      'waf',
      'allowedIpV4AddressRanges / allowedIpV6AddressRanges / allowedCountryCodes are ignored in closed network mode (no CloudFront WAF is created). Restrict access with the security groups or your network instead.'
    );
  }
  if (params.hostName || params.domainName) {
    add(
      'customDomain',
      'hostName / domainName are ignored in closed network mode. Use closedNetworkDomainName and closedNetworkCertificateArn instead.'
    );
  }
  if (!params.closedNetworkCreateVpcEndpoints) {
    const endpoints = new Set<string>(
      requiredClosedNetworkVpcEndpoints(params)
    );
    if (params.closedNetworkCreateTestEnvironment) {
      endpoints.add('Ssm');
      endpoints.add('SsmMessages');
      endpoints.add('Ec2Messages');
    }
    add(
      'vpcEndpoints',
      `closedNetworkCreateVpcEndpoints=false. Provide these interface endpoints: ${[...endpoints].join(', ')}. Gateway endpoints: S3, DynamoDB. AWS service names are listed under "VPC Endpoints Created" in docs/en/CLOSED_NETWORK.md.`
    );
  }
  if (params.closedNetworkCreateTestEnvironment) {
    add(
      'testEnvironment',
      !params.closedNetworkCreateVpcEndpoints
        ? 'A Windows EC2 instance is created for testing and billed while it exists (closedNetworkCreateTestEnvironment).'
        : 'A Windows EC2 instance and 3 VPC endpoints are created for testing (closedNetworkCreateTestEnvironment). They are billed while they exist; set it to false when clients reach GenU from your own network.'
    );
  }
  return warnings;
};

type WebModelConfig = { modelId: string; region: string };

/**
 * What the web app is told about use cases and media models. In closed network mode,
 * Voice Chat (no VPC endpoint for its AppSync Events API) is hidden, and image/video models outside the app region
 * (unreachable from the closed VPC) are dropped; the use case is hidden when none remain.
 */
export const closedNetworkWebConfig = ({
  closedNetworkMode,
  region,
  hiddenUseCases,
  imageGenerationModelIds,
  videoGenerationModelIds,
  vpcEndpointNames,
}: {
  closedNetworkMode: boolean;
  region: string;
  hiddenUseCases: NonNullable<StackInput['hiddenUseCases']>;
  imageGenerationModelIds: WebModelConfig[];
  videoGenerationModelIds: WebModelConfig[];
  // Interface VPC Endpoints of the closed VPC
  vpcEndpointNames: string[];
}) => {
  if (!closedNetworkMode) {
    return {
      hiddenUseCases,
      imageGenerationModelIds,
      videoGenerationModelIds,
      voiceInputEnabled: true,
    };
  }
  const image = imageGenerationModelIds.filter((m) => m.region === region);
  const video = videoGenerationModelIds.filter((m) => m.region === region);
  return {
    hiddenUseCases: {
      ...hiddenUseCases,
      voiceChat: true,
      ...(image.length === 0 ? { image: true } : {}),
      ...(video.length === 0 ? { video: true } : {}),
    },
    imageGenerationModelIds: image,
    videoGenerationModelIds: video,
    // Voice input in the chat calls Transcribe, whose endpoint is created only
    // for the Transcribe and Meeting Minutes use cases. Hide the microphone
    // button instead of adding an endpoint to existing deployments.
    voiceInputEnabled: vpcEndpointNames.includes('Transcribe'),
  };
};
