import { CfnRuntime } from 'aws-cdk-lib/aws-bedrockagentcore';
import { Platform } from 'aws-cdk-lib/aws-ecr-assets';
import { Runtime } from '@aws-cdk/aws-bedrock-agentcore-alpha';

export type AgentCoreRuntimePlatformVersion = 'V1' | 'V2';
export type AgentCoreRuntimeArchitecture = 'ARM64' | 'X86_64';

/** The platform to build the runtime image for: ARM64 unless X86_64 is set. */
export const runtimeImagePlatform = (
  architecture?: AgentCoreRuntimeArchitecture | null
): Platform =>
  architecture === 'X86_64' ? Platform.LINUX_AMD64 : Platform.LINUX_ARM64;

/**
 * Set the platform version and the CPU architecture of an AgentCore Runtime.
 * The alpha Runtime construct has no property for them yet, so set them on
 * the L1 resource. Without a version the template stays as it was and
 * AgentCore decides; without an architecture the runtime runs on ARM64.
 */
export const configureRuntimePlatform = (
  runtime: Runtime,
  {
    platformVersion,
    architecture,
  }: {
    platformVersion?: AgentCoreRuntimePlatformVersion | null;
    architecture?: AgentCoreRuntimeArchitecture | null;
  }
): void => {
  const resource = runtime.node.defaultChild as CfnRuntime;
  if (platformVersion) {
    resource.addPropertyOverride('PlatformVersion', platformVersion);
  }
  if (architecture) {
    resource.addPropertyOverride('CpuConfigurations', [
      { Architecture: architecture },
    ]);
  }
};
