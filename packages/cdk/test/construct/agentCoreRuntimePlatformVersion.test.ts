import { App, Stack, cx_api as cxapi } from 'aws-cdk-lib';
import * as fs from 'fs';
import { Template } from 'aws-cdk-lib/assertions';
import { GenericAgentCore } from '../../lib/construct/generic-agent-core';
import { ResearchAgentCore } from '../../lib/construct/research-agent-core';
import {
  AgentCoreRuntimeArchitecture,
  AgentCoreRuntimePlatformVersion,
} from '../../lib/utils/agent-core-runtime';
import { stackInputSchema } from '../../lib/stack-input';

const newStack = () =>
  new Stack(new App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });

const platformVersions = (stack: Stack) =>
  Object.values(
    Template.fromStack(stack).findResources('AWS::BedrockAgentCore::Runtime')
  ).map((r) => r.Properties.PlatformVersion);

const genericRuntimes = (
  runtimePlatformVersion?: AgentCoreRuntimePlatformVersion
) => {
  const stack = newStack();
  new GenericAgentCore(stack, 'AgentCore', {
    env: '',
    createGenericRuntime: true,
    createAgentBuilderRuntime: true,
    mainRegion: 'us-east-1',
    runtimePlatformVersion,
  });
  return platformVersions(stack);
};

describe('AgentCore runtime platform version', () => {
  it('is unset by default', () => {
    expect(
      stackInputSchema.parse({}).agentCoreRuntimePlatformVersion
    ).toBeUndefined();
  });

  it('leaves PlatformVersion to AgentCore when unset, so existing runtimes do not change', () => {
    expect(genericRuntimes()).toEqual([undefined, undefined]);
  });

  it('keeps the runtimes on V1 when asked', () => {
    expect(genericRuntimes('V1')).toEqual(['V1', 'V1']);
  });

  it('sets V2 on the generic and Agent Builder runtimes', () => {
    expect(genericRuntimes('V2')).toEqual(['V2', 'V2']);
  });

  it('sets V2 on the research runtime', () => {
    const stack = newStack();
    new ResearchAgentCore(stack, 'ResearchAgentCore', {
      env: '',
      runtimePlatformVersion: 'V2',
    });
    expect(platformVersions(stack)).toEqual(['V2']);
  });

  it('rejects an unknown platform version', () => {
    expect(() =>
      stackInputSchema.parse({ agentCoreRuntimePlatformVersion: 'V3' })
    ).toThrow();
  });
});

const cpuArchitectures = (stack: Stack) =>
  Object.values(
    Template.fromStack(stack).findResources('AWS::BedrockAgentCore::Runtime')
  ).map((r) => r.Properties.CpuConfigurations?.[0]?.Architecture);

// The platforms the runtime images are built for, from the asset manifest
const imagePlatforms = (app: App, stack: Stack) => {
  const assembly = app.synth();
  const manifest = assembly.artifacts.find(
    (a): a is cxapi.AssetManifestArtifact =>
      a instanceof cxapi.AssetManifestArtifact &&
      a.id === `${stack.artifactId}.assets`
  );
  const { dockerImages = {} } = JSON.parse(
    fs.readFileSync(manifest!.file, 'utf8')
  );
  return Object.values(dockerImages).map(
    (image) => (image as { source: { platform?: string } }).source.platform
  );
};

const genericStack = (runtimeArchitecture?: AgentCoreRuntimeArchitecture) => {
  const app = new App();
  const stack = new Stack(app, 'TestStack', {
    env: { account: '123456789012', region: 'us-east-1' },
  });
  new GenericAgentCore(stack, 'AgentCore', {
    env: '',
    createGenericRuntime: true,
    createAgentBuilderRuntime: true,
    mainRegion: 'us-east-1',
    runtimePlatformVersion: runtimeArchitecture === 'X86_64' ? 'V2' : undefined,
    runtimeArchitecture,
  });
  return { app, stack };
};

describe('AgentCore runtime CPU architecture', () => {
  it('is unset by default', () => {
    expect(
      stackInputSchema.parse({}).agentCoreRuntimeArchitecture
    ).toBeUndefined();
  });

  it('runs on ARM64 and builds ARM64 images when unset', () => {
    const { app, stack } = genericStack();
    expect(cpuArchitectures(stack)).toEqual([undefined, undefined]);
    // The generic and Agent Builder runtimes share one image
    expect(imagePlatforms(app, stack)).toEqual(['linux/arm64']);
  });

  it('sets X86_64 and builds amd64 images for the generic and Agent Builder runtimes', () => {
    const { app, stack } = genericStack('X86_64');
    expect(cpuArchitectures(stack)).toEqual(['X86_64', 'X86_64']);
    expect(imagePlatforms(app, stack)).toEqual(['linux/amd64']);
  });

  it('sets X86_64 on the research runtime', () => {
    const stack = newStack();
    new ResearchAgentCore(stack, 'ResearchAgentCore', {
      env: '',
      runtimePlatformVersion: 'V2',
      runtimeArchitecture: 'X86_64',
    });
    expect(cpuArchitectures(stack)).toEqual(['X86_64']);
  });

  it('accepts X86_64 with platform version V2 only', () => {
    expect(
      stackInputSchema.parse({
        agentCoreRuntimeArchitecture: 'X86_64',
        agentCoreRuntimePlatformVersion: 'V2',
      }).agentCoreRuntimeArchitecture
    ).toBe('X86_64');
    expect(() =>
      stackInputSchema.parse({
        agentCoreRuntimeArchitecture: 'X86_64',
        agentCoreRuntimePlatformVersion: 'V1',
      })
    ).toThrow(/requires agentCoreRuntimePlatformVersion 'V2'/);
    expect(() =>
      stackInputSchema.parse({ agentCoreRuntimeArchitecture: 'X86_64' })
    ).toThrow(/requires agentCoreRuntimePlatformVersion 'V2'/);
  });
});
