import { stackInputSchema } from '../lib/stack-input';
import {
  ALWAYS_REQUIRED_VPC_ENDPOINTS,
  closedNetworkWarnings,
  closedNetworkWebConfig,
  requiredClosedNetworkVpcEndpoints,
} from '../lib/utils/closed-network';

const params = (overrides: Record<string, unknown> = {}) =>
  stackInputSchema.parse({
    region: 'ap-northeast-1',
    modelRegion: 'ap-northeast-1',
    closedNetworkMode: true,
    imageGenerationModelIds: [],
    speechToSpeechModelIds: [],
    ...overrides,
  });

const ids = (p: ReturnType<typeof params>) =>
  closedNetworkWarnings(p, p.modelRegion).map((w) => w.id);

describe('closedNetworkCreateVpcEndpoints', () => {
  const reuse = {
    closedNetworkCreateVpcEndpoints: false,
    closedNetworkApiGatewayVpcEndpointIds: ['vpce-123'],
    hiddenUseCases: { transcribe: true, meetingMinutes: true, translate: true },
    closedNetworkAdditionalVpcEndpoints: ['Kendra', 'Ssm'],
  };

  test('defaults to creating endpoints and ignores reuse in open networks', () => {
    expect(params().closedNetworkCreateVpcEndpoints).toBe(true);
    expect(() =>
      params({
        closedNetworkMode: false,
        closedNetworkCreateVpcEndpoints: false,
      })
    ).not.toThrow();
  });

  test.each(
    [undefined, null, [], [''], ['  '], ['vpce-123', ' ']].map((value) => ({
      value,
    }))
  )('rejects invalid IDs $value', ({ value }) => {
    expect(() =>
      params({ ...reuse, closedNetworkApiGatewayVpcEndpointIds: value })
    ).toThrow('closedNetworkApiGatewayVpcEndpointIds');
  });

  test.each([true, false])(
    'reports required endpoints with Windows enabled=%s',
    (windows) => {
      const p = params({
        ...reuse,
        closedNetworkCreateTestEnvironment: windows,
      });
      const warning = closedNetworkWarnings(p, p.modelRegion).find(
        (w) => w.id === 'genu:closedNetwork:vpcEndpoints'
      );
      const expected = [
        ...ALWAYS_REQUIRED_VPC_ENDPOINTS,
        'Kendra',
        'Ssm',
        ...(windows ? ['SsmMessages', 'Ec2Messages'] : []),
      ];
      expect(warning?.message).toContain(
        `interface endpoints: ${expected.join(', ')}. Gateway endpoints: S3, DynamoDB.`
      );
      expect(warning?.message).toContain('docs/en/CLOSED_NETWORK.md');
    }
  );
});

describe('requiredClosedNetworkVpcEndpoints', () => {
  test('skips the endpoints of features that are off', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({
        hiddenUseCases: {
          transcribe: true,
          meetingMinutes: true,
          translate: true,
        },
      })
    );
    expect(endpoints).toEqual([...ALWAYS_REQUIRED_VPC_ENDPOINTS]);
  });

  test('adds the endpoints of features that are on', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({
        ragEnabled: true,
        agentEnabled: true,
        agentBuilderEnabled: true,
      })
    );
    expect(endpoints).toEqual(
      expect.arrayContaining([
        'Transcribe',
        'TranscribeStreaming',
        'Polly',
        'AgentCore',
        'AgentCoreGateway',
        'BedrockAgentApi',
        'Kendra',
        'Ssm',
      ])
    );
  });

  test('adds SSM only for the runtimes that read their config from it', () => {
    expect(
      requiredClosedNetworkVpcEndpoints(
        params({ createGenericAgentCoreRuntime: true })
      )
    ).toContain('Ssm');
    expect(
      requiredClosedNetworkVpcEndpoints(
        params({ agentCoreExternalRuntimes: [{ name: 'x', arn: 'arn:aws:x' }] })
      )
    ).not.toContain('Ssm');
  });

  test('keeps Transcribe Streaming and Polly for Translate alone', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({ hiddenUseCases: { transcribe: true, meetingMinutes: true } })
    );
    expect(endpoints).toContain('TranscribeStreaming');
    expect(endpoints).toContain('Polly');
    expect(endpoints).not.toContain('Transcribe');
  });

  test('adds AgentCore for external runtimes only', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({
        agentCoreExternalRuntimes: [{ name: 'x', arn: 'arn:aws:x' }],
      })
    );
    expect(endpoints).toContain('AgentCore');
    expect(endpoints).not.toContain('AgentCoreGateway');
  });

  test('adds the AgentCore Gateway endpoint only when a gateway can be called', () => {
    expect(
      requiredClosedNetworkVpcEndpoints(
        params({ createGenericAgentCoreRuntime: true })
      )
    ).not.toContain('AgentCoreGateway');
    expect(
      requiredClosedNetworkVpcEndpoints(
        params({
          createGenericAgentCoreRuntime: true,
          agentCoreGatewayArns: [
            'arn:aws:bedrock-agentcore:ap-northeast-1:1:gateway/g',
          ],
        })
      )
    ).toContain('AgentCoreGateway');
  });

  test('keeps the endpoints listed in closedNetworkAdditionalVpcEndpoints', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({ closedNetworkAdditionalVpcEndpoints: ['Kendra', 'Lambda'] })
    );
    expect(endpoints).toContain('Kendra');
    expect(endpoints.filter((e) => e === 'Lambda')).toHaveLength(1);
  });
});

describe('closed network parameter validation', () => {
  test('rejects the research agent', () => {
    expect(() => params({ researchAgentEnabled: true })).toThrow(
      /researchAgentEnabled/
    );
  });

  test('rejects an AgentCore region other than region', () => {
    expect(() =>
      params({ agentBuilderEnabled: true, agentCoreRegion: 'us-east-1' })
    ).toThrow(/agentCoreRegion/);
  });
});

describe('closedNetworkWarnings', () => {
  test('warns about settings that do not work in closed network mode', () => {
    expect(
      ids(
        params({
          samlAuthEnabled: true,
          searchAgentEnabled: true,
          agentBuilderEnabled: true,
          mcpEnabled: true,
          allowedCountryCodes: ['JP'],
          hostName: 'genu',
          agentCoreVpcId: 'vpc-1',
          agentCoreSubnetIds: ['subnet-1'],
          agentCoreExternalRuntimes: [
            {
              name: 'remote',
              arn: 'arn:aws:bedrock-agentcore:us-east-1:1:runtime/r',
            },
          ],
          speechToSpeechModelIds: ['amazon.nova-2-5-sonic'],
          imageGenerationModelIds: [
            {
              modelId: 'stability.stable-image-core-v1:1',
              region: 'us-west-2',
            },
          ],
        })
      )
    ).toEqual(
      expect.arrayContaining([
        'genu:closedNetwork:saml',
        'genu:closedNetwork:searchAgent',
        'genu:closedNetwork:agentCoreInternetTools',
        'genu:closedNetwork:mcp',
        'genu:closedNetwork:waf',
        'genu:closedNetwork:customDomain',
        'genu:closedNetwork:voiceChat',
        'genu:closedNetwork:imageModelRegion',
        'genu:closedNetwork:webContent',
        'genu:closedNetwork:testEnvironment',
        'genu:closedNetwork:agentCoreVpcId',
        'genu:closedNetwork:externalRuntimeRegion',
      ])
    );
  });

  // AgentCore Web Search goes through the AgentCore VPC endpoint
  test('does not list web search among the agent tools that do not work', () => {
    const message = closedNetworkWarnings(
      params({ agentBuilderEnabled: true, agentBuilderWebSearchEnabled: true }),
      'ap-northeast-1'
    ).find(
      (w) => w.id === 'genu:closedNetwork:agentCoreInternetTools'
    )?.message;
    expect(message).not.toContain('(web search');
    expect(message).toContain('AgentCore Web Search tool');
  });

  test('tells that the microphone and the camera need HTTPS', () => {
    const https = {
      closedNetworkCertificateArn:
        'arn:aws:acm:ap-northeast-1:123:certificate/a',
      closedNetworkDomainName: 'genu.closed',
    };
    const hidden = {
      transcribe: true,
      meetingMinutes: true,
      translate: true,
      videoAnalyzer: true,
    };
    expect(ids(params())).toContain('genu:closedNetwork:http');
    expect(ids(params(https))).not.toContain('genu:closedNetwork:http');
    expect(ids(params({ hiddenUseCases: hidden }))).not.toContain(
      'genu:closedNetwork:http'
    );
  });

  test('is quiet for a configuration that fits closed network mode', () => {
    expect(
      ids(
        params({
          hiddenUseCases: { webContent: true, voiceChat: true },
          closedNetworkCreateTestEnvironment: false,
          closedNetworkCertificateArn:
            'arn:aws:acm:ap-northeast-1:123:certificate/a',
          closedNetworkDomainName: 'genu.closed',
          imageGenerationModelIds: [
            {
              modelId: 'amazon.nova-canvas-v1:0',
              region: 'ap-northeast-1',
            },
          ],
        })
      )
    ).toEqual([]);
  });
});

describe('closedNetworkWebConfig', () => {
  const base = {
    region: 'ap-northeast-1',
    hiddenUseCases: { summarize: true },
    imageGenerationModelIds: [
      { modelId: 'a', region: 'ap-northeast-1' },
      { modelId: 'b', region: 'us-west-2' },
    ],
    videoGenerationModelIds: [{ modelId: 'c', region: 'us-east-1' }],
    vpcEndpointNames: ['ApiGateway', 'Transcribe'],
  };

  test('passes the values through outside closed network mode', () => {
    expect(
      closedNetworkWebConfig({ ...base, closedNetworkMode: false })
    ).toEqual({
      hiddenUseCases: base.hiddenUseCases,
      imageGenerationModelIds: base.imageGenerationModelIds,
      videoGenerationModelIds: base.videoGenerationModelIds,
      voiceInputEnabled: true,
    });
  });

  test('hides unsupported use cases and drops unreachable models', () => {
    expect(
      closedNetworkWebConfig({ ...base, closedNetworkMode: true })
    ).toEqual({
      hiddenUseCases: {
        summarize: true,
        voiceChat: true,
        video: true,
      },
      imageGenerationModelIds: [{ modelId: 'a', region: 'ap-northeast-1' }],
      videoGenerationModelIds: [],
      voiceInputEnabled: true,
    });
  });

  test('turns voice input off without the Transcribe endpoint', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({ hiddenUseCases: { transcribe: true, meetingMinutes: true } })
    );
    expect(
      closedNetworkWebConfig({
        ...base,
        closedNetworkMode: true,
        vpcEndpointNames: endpoints,
      }).voiceInputEnabled
    ).toBe(false);
  });

  test('keeps voice input on when the Transcribe endpoint is added on request', () => {
    const endpoints = requiredClosedNetworkVpcEndpoints(
      params({
        hiddenUseCases: { transcribe: true, meetingMinutes: true },
        closedNetworkAdditionalVpcEndpoints: ['Transcribe'],
      })
    );
    expect(
      closedNetworkWebConfig({
        ...base,
        closedNetworkMode: true,
        vpcEndpointNames: endpoints,
      }).voiceInputEnabled
    ).toBe(true);
  });
});
