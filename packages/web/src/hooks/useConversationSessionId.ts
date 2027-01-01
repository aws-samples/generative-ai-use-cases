import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';

// The AgentCore Runtime session of each conversation, by the conversation id
// (the pathname). It lives as long as the conversation in useChat does, so a
// user who leaves the page and comes back keeps talking in the same session.
const useConversationSessionIdState = create<{
  sessionIds: Record<string, string>;
  init: (id: string) => void;
  renew: (id: string) => void;
}>((set, get) => ({
  sessionIds: {},
  init: (id) => {
    if (!get().sessionIds[id]) {
      get().renew(id);
    }
  },
  renew: (id) =>
    set((state) => ({ sessionIds: { ...state.sessionIds, [id]: uuidv4() } })),
}));

const useConversationSessionId = (id: string) => {
  const sessionId = useConversationSessionIdState(
    (state) => state.sessionIds[id]
  );
  const init = useConversationSessionIdState((state) => state.init);
  const renew = useConversationSessionIdState((state) => state.renew);

  useEffect(() => {
    init(id);
  }, [init, id]);

  return {
    // Empty only until the first effect has run, before anything is sent
    sessionId: sessionId ?? '',
    // Start a new session, for when the conversation is started over
    renewSessionId: useCallback(() => renew(id), [renew, id]),
  };
};

export default useConversationSessionId;
