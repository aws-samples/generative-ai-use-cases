import { useCallback } from 'react';
import { AgentConfiguration } from 'generative-ai-use-cases';
import { useAgentCore } from '../useAgentCore';
import { agentMemoryAvailable } from './useAgentMemory';

export type InvokeAgentParams = {
  agent: AgentConfiguration;
  // AgentCore Runtime session of the conversation
  sessionId: string;
  prompt: string;
  files?: File[];
  // The model to run on, which the user can change from the agent's own
  modelId?: string;
};

/**
 * Run an Agent Builder agent in the conversation `id`: its tools and settings
 * go to the Agent Builder runtime with the message, and the answer is added to
 * the conversation like any other.
 */
const useAgentInvocation = (id: string) => {
  const agentCore = useAgentCore(id);
  const { invokeAgentRuntime, getAgentBuilderRuntime } = agentCore;

  const invokeAgent = useCallback(
    ({ agent, sessionId, prompt, files, modelId }: InvokeAgentParams) => {
      const runtime = getAgentBuilderRuntime();
      if (!runtime) {
        throw new Error('No AgentBuilder runtime available');
      }
      return invokeAgentRuntime({
        agentRuntimeArn: runtime.arn,
        sessionId,
        prompt,
        files,
        userId: 'current-user',
        mcpServers: agent.mcpServers,
        agentId: agent.agentId,
        modelId,
        codeExecutionEnabled: agent.codeExecutionEnabled ?? false,
        webSearchEnabled: agent.webSearchEnabled ?? false,
        documentSearchEnabled: agent.documentSearchEnabled ?? false,
        // Memory needs both the deployment and this agent to allow it
        memoryEnabled: agentMemoryAvailable && !!agent.memoryEnabled,
      });
    },
    [getAgentBuilderRuntime, invokeAgentRuntime]
  );

  return { ...agentCore, invokeAgent };
};

export default useAgentInvocation;
