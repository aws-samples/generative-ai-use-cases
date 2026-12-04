import { CfnRuntime } from 'aws-cdk-lib/aws-bedrockagentcore';
import { Runtime } from '@aws-cdk/aws-bedrock-agentcore-alpha';

export type AgentCoreRuntimePlatformVersion = 'V1' | 'V2';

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
