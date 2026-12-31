import { useCallback } from 'react';
import { AgentConfiguration } from 'generative-ai-use-cases';
import { useAgentCore } from '../useAgentCore';
import { MODELS } from '../useModel';
import { agentModelId, agentSystemPrompt } from '../../utils/agentInvocation';

export type InvokeAgentParams = {
  agent: AgentConfiguration;
  // AgentCore Runtime session of the conversation
  sessionId: string;
  prompt: string;
  files?: File[];
  // The model to run on, when the user chose another than the agent's own
  modelId?: string;
  // The conversation also has answers from the chat model or other agents,
  // which are marked as theirs for the agent
  sharedConversation?: boolean;
};

/**
 * Run an Agent Builder agent in the conversation `id`: its tools and settings
 * go to the Agent Builder runtime with the message, and the answer is added to
 * the conversation like any other, marked with the agent's name. The agent
 * runs the same in its own page and when it is asked from another
 * conversation.
 */
const useAgentInvocation = (id: string) => {
  const agentCore = useAgentCore(id);
  const { invokeAgentRuntime, getAgentBuilderRuntime } = agentCore;

  const invokeAgent = useCallback(
    ({
      agent,
      sessionId,
      prompt,
      files,
      modelId,
      sharedConversation,
    }: InvokeAgentParams) => {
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
        modelId: modelId || agentModelId(agent, MODELS.modelIds),
        codeExecutionEnabled: agent.codeExecutionEnabled ?? false,
        webSearchEnabled: agent.webSearchEnabled ?? false,
        documentSearchEnabled: agent.documentSearchEnabled ?? false,
        systemPrompt: agentSystemPrompt(agent),
        agentName: agent.name,
        sharedConversation,
      });
    },
    [getAgentBuilderRuntime, invokeAgentRuntime]
  );

  return { ...agentCore, invokeAgent };
};

export default useAgentInvocation;
