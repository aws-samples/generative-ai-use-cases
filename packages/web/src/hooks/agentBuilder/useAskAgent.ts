import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { v4 as uuidv4 } from 'uuid';
import { AgentConfiguration } from 'generative-ai-use-cases';
import useAgentBuilderList from './useAgentBuilderList';
import useAgentInvocation from './useAgentInvocation';
import useAgentBuilderApi from './useAgentBuilderApi';
import { MODELS } from '../useModel';
import { agentModelId } from '../../utils/agentInvocation';
import { MentionCandidate } from '../../utils/mention';

const agentBuilderEnabled: boolean =
  import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_ENABLED === 'true';

/**
 * Ask an Agent Builder agent in the conversation `id` (#1818). The agents the
 * user can use (their own, favorites and public ones) are offered as
 * mentions; the chosen one answers the messages in this conversation until
 * the user clears it or opens another conversation. Nothing is offered or
 * loaded when Agent Builder is not deployed.
 */
const useAskAgent = (id: string) => {
  const { t } = useTranslation();
  const { myAgents, favoriteAgents, publicAgents } = useAgentBuilderList({
    enabled: agentBuilderEnabled,
  });
  const { invokeAgent } = useAgentInvocation(id);
  const api = useAgentBuilderApi();

  const [selected, setSelected] = useState<AgentConfiguration | null>(null);
  // One AgentCore Runtime session for the agents asked in this conversation
  const [sessionId, setSessionId] = useState(() => uuidv4());

  // Another conversation starts without an agent, in a session of its own
  useEffect(() => {
    setSelected(null);
    setSessionId(uuidv4());
  }, [id]);

  // An agent can be in more than one list; it is offered once, with all of them
  const agents = useMemo(() => {
    const byId = new Map<
      string,
      { agent: AgentConfiguration; tags: string[] }
    >();
    const add = (list: AgentConfiguration[], tag: string) =>
      list.forEach((agent) => {
        // A deleted or no longer shared favorite cannot answer
        if (agent.status && agent.status !== 'available') return;
        const entry = byId.get(agent.agentId) ?? { agent, tags: [] };
        entry.tags.push(tag);
        byId.set(agent.agentId, entry);
      });
    add(myAgents, t('agent_builder.my_agents'));
    add(favoriteAgents, t('agent_builder.favorites'));
    add(publicAgents, t('agent_builder.public'));
    return byId;
  }, [myAgents, favoriteAgents, publicAgents, t]);

  const mention = useMemo(
    () =>
      agentBuilderEnabled
        ? {
            candidates: [...agents.values()].map(
              ({ agent, tags }): MentionCandidate => ({
                id: agent.agentId,
                label: agent.name,
                description: agent.description,
                tags,
              })
            ),
            // With the model it answers with, which is the agent's own
            selected: selected
              ? {
                  label: selected.name,
                  model: MODELS.modelDisplayName(
                    agentModelId(selected, MODELS.modelIds)
                  ),
                }
              : null,
            onSelect: (candidate: MentionCandidate | null) =>
              setSelected(
                candidate ? (agents.get(candidate.id)?.agent ?? null) : null
              ),
          }
        : undefined,
    [agents, selected]
  );

  /** Sends the message to the chosen agent; throws when it cannot be sent. */
  const ask = useCallback(
    async (prompt: string, files?: File[]) => {
      if (!selected) return;
      // The list may hold a summary; run the full definition (tools, prompt)
      const agent = await api.getAgent(selected.agentId);
      await invokeAgent({
        agent,
        sessionId,
        prompt,
        files,
        sharedConversation: true,
      });
    },
    [api, invokeAgent, selected, sessionId]
  );

  return { mention, asking: selected !== null, ask };
};

export default useAskAgent;
