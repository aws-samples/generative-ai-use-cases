import useChat from './useChat';
import useAgentCoreApi from './useAgentCoreApi';
import { AgentCoreRuntimeRequest } from 'generative-ai-use-cases';
import {
  AgentCoreConfiguration,
  UnrecordedMessage,
} from 'generative-ai-use-cases';
import { findModelByModelId } from './useModel';
import { contentForAgent } from '../utils/agentInvocation';

// Get environment variables for separated generic and external runtimes
const agentCoreEnabled = import.meta.env.VITE_APP_AGENT_CORE_ENABLED === 'true';

// Generic runtime (deployed by CDK)
const agentCoreGenericRuntime =
  import.meta.env.VITE_APP_AGENT_CORE_GENERIC_RUNTIME !== 'null'
    ? (JSON.parse(
        import.meta.env.VITE_APP_AGENT_CORE_GENERIC_RUNTIME || 'null'
      ) as AgentCoreConfiguration | null)
    : null;

// AgentBuilder runtime (deployed by CDK)
const agentCoreAgentBuilderRuntime =
  import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_RUNTIME !== 'null'
    ? (JSON.parse(
        import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_RUNTIME || 'null'
      ) as AgentCoreConfiguration | null)
    : null;

// External runtimes (pre-defined)
const agentCoreExternalRuntimes = JSON.parse(
  import.meta.env.VITE_APP_AGENT_CORE_EXTERNAL_RUNTIMES || '[]'
) as AgentCoreConfiguration[];

/** A message for an AgentCore Runtime, and the settings to run it with. */
export type InvokeAgentRuntimeParams = {
  agentRuntimeArn: string;
  sessionId: string;
  prompt: string;
  qualifier?: string;
  files?: File[];
  userId?: string;
  mcpServers?: string[];
  agentId?: string;
  // The model to run on; the conversation's when not given
  modelId?: string;
  codeExecutionEnabled?: boolean;
  webSearchEnabled?: boolean;
  // Search the Knowledge Base (#1870)
  documentSearchEnabled?: boolean;
  // The system prompt to run with; the conversation's when not given
  systemPrompt?: string;
  // The Agent Builder agent that answers, shown on its answer
  agentName?: string;
  // The conversation also has answers from the chat model or other agents
  sharedConversation?: boolean;
};

const useAgentCore = (id: string) => {
  const {
    getModelId,
    setModelId,
    init,
    getCurrentSystemContext,
    updateSystemContext,
    rawMessages,
    messages,
    isEmpty,
    clear,
  } = useChat(id);

  const { postMessage, loading, writing, stop } = useAgentCoreApi(id);

  const invokeAgentRuntime = async ({
    agentRuntimeArn,
    sessionId,
    prompt,
    qualifier = 'DEFAULT',
    files,
    userId,
    mcpServers,
    agentId,
    modelId,
    codeExecutionEnabled,
    webSearchEnabled,
    documentSearchEnabled,
    systemPrompt,
    agentName,
    sharedConversation,
  }: InvokeAgentRuntimeParams) => {
    // Use provided modelId or fall back to current model ID
    const targetModelId = modelId || getModelId();
    console.log('Target model ID in useAgentCore:', targetModelId);

    if (!targetModelId) {
      throw new Error('No model ID provided. Please specify a model ID.');
    }

    const model = findModelByModelId(targetModelId);

    if (!model) {
      throw new Error(`Model not found for ID: ${targetModelId}`);
    }

    console.log('Using model:', model);

    // Get previous messages for context, excluding:
    // 1. System messages (will be sent as system_prompt)
    // 2. Empty assistant messages
    const previousMessages = rawMessages
      .filter((msg) => {
        // Exclude system messages
        if (msg.role === 'system') return false;
        // Exclude empty assistant messages
        if (msg.role === 'assistant' && msg.content.trim() === '') return false;

        return true;
      })
      .map(
        (msg): UnrecordedMessage => ({
          role: msg.role,
          content: sharedConversation
            ? contentForAgent(msg, agentId)
            : msg.content,
          trace: msg.trace,
          extraData: msg.extraData,
          llmType: msg.llmType,
          metadata: msg.metadata,
        })
      );

    const request: AgentCoreRuntimeRequest = {
      agentRuntimeArn,
      sessionId,
      qualifier,
      system_prompt:
        systemPrompt ||
        getCurrentSystemContext() ||
        'You are a helpful assistant.',
      prompt,
      previousMessages, // Pass the raw messages to be converted in useAgentCoreApi
      model,
      files, // Pass the uploaded files - they will be converted to Strands format in useAgentCoreApi
      userId,
      mcpServers,
      agentId,
      codeExecutionEnabled,
      webSearchEnabled,
      documentSearchEnabled,
      agentName,
    };

    await postMessage(request);
  };

  const isAgentCoreEnabled = () => {
    return agentCoreEnabled;
  };

  const getGenericRuntime = () => {
    return agentCoreGenericRuntime;
  };

  const getAgentBuilderRuntime = () => {
    return agentCoreAgentBuilderRuntime;
  };

  const getExternalRuntimes = () => {
    return agentCoreExternalRuntimes;
  };

  const getAllAvailableRuntimes = (): AgentCoreConfiguration[] => {
    const allRuntimes: AgentCoreConfiguration[] = [];

    // Add generic runtime if available
    if (agentCoreGenericRuntime) {
      allRuntimes.push(agentCoreGenericRuntime);
    }

    // Add external runtimes
    allRuntimes.push(...agentCoreExternalRuntimes);

    return allRuntimes;
  };

  const getAllAvailableRuntimeArns = (): string[] => {
    return getAllAvailableRuntimes().map((runtime) => runtime.arn);
  };

  return {
    getModelId,
    setModelId,
    init,
    getCurrentSystemContext,
    updateSystemContext,
    rawMessages,
    messages,
    isEmpty,
    clear,
    loading,
    // Stopping an answer is possible once it is being written
    writing,
    stop,
    invokeAgentRuntime,
    isAgentCoreEnabled,
    getGenericRuntime,
    getAgentBuilderRuntime,
    getExternalRuntimes,
    getAllAvailableRuntimes,
    getAllAvailableRuntimeArns,
  };
};

export { useAgentCore };
