import { AgentConfiguration } from 'generative-ai-use-cases';
import type { AgentFormData } from '../components/agentBuilder/AgentForm';

// The form's values for an agent; also what "unsaved changes" compares to
export const toAgentFormData = (
  agent: Partial<AgentConfiguration>,
  defaultModelId: string
): AgentFormData => ({
  name: agent.name || '',
  description: agent.description || '',
  systemPrompt: agent.systemPrompt || '',
  modelId: agent.modelId || defaultModelId,
  mcpServers: agent.mcpServers || [],
  codeExecutionEnabled: agent.codeExecutionEnabled || false,
  webSearchEnabled: agent.webSearchEnabled || false,
  documentSearchEnabled: agent.documentSearchEnabled || false,
  browserEnabled: agent.browserEnabled || false,
  isPublic: agent.isPublic || false,
  tags: agent.tags || [],
});
