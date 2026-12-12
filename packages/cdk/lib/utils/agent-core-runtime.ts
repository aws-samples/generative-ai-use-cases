import { CfnRuntime } from 'aws-cdk-lib/aws-bedrockagentcore';
import { Platform } from 'aws-cdk-lib/aws-ecr-assets';
import { Runtime } from '@aws-cdk/aws-bedrock-agentcore-alpha';

export type AgentCoreRuntimePlatformVersion = 'V1' | 'V2';
export type AgentCoreRuntimeArchitecture = 'ARM64' | 'X86_64';

/**
 * Set the platform version of an AgentCore Runtime. The alpha Runtime
 * construct has no property for it yet, so set it on the L1 resource.
 * Without one the template stays as it was, and AgentCore decides.
 */
export const setRuntimePlatformVersion = (
  runtime: Runtime,
  platformVersion?: AgentCoreRuntimePlatformVersion | null
): void => {
  if (!platformVersion) return;
  (runtime.node.defaultChild as CfnRuntime).addPropertyOverride(
    'PlatformVersion',
    platformVersion
  );
};

/** The platform to build the runtime image for: ARM64 unless X86_64 is set. */
export const runtimeImagePlatform = (
  architecture?: AgentCoreRuntimeArchitecture | null
): Platform =>
  architecture === 'X86_64' ? Platform.LINUX_AMD64 : Platform.LINUX_ARM64;

/**
 * Set the CPU architecture of an AgentCore Runtime, on the L1 resource like
 * the platform version. Without one the runtime runs on ARM64, as before.
 */
export const setRuntimeArchitecture = (
  runtime: Runtime,
  architecture?: AgentCoreRuntimeArchitecture | null
): void => {
  if (!architecture) return;
  (runtime.node.defaultChild as CfnRuntime).addPropertyOverride(
    'CpuConfigurations',
    [{ Architecture: architecture }]
  );
};
