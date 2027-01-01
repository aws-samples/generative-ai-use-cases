import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';

// The chat the user last had open under a use case of the sidebar, by the
// use case's own path (such as /agent-builder), so the sidebar takes the user
// back to that chat rather than to the list. It lives as long as the
// conversations in useChat do.
export const useLastChatPathState = create<{
  paths: Record<string, string>;
  remember: (base: string, path: string) => void;
  // For when the user goes back to the list: they are done with the chat
  forget: (base: string) => void;
}>((set) => ({
  paths: {},
  remember: (base, path) =>
    set((state) => ({ paths: { ...state.paths, [base]: path } })),
  forget: (base) =>
    set((state) => {
      const paths = { ...state.paths };
      delete paths[base];
      return { paths };
    }),
}));

// Where the sidebar item of the use case at `base` leads
const useLastChatPath = (base: string): string =>
  useLastChatPathState((state) => state.paths[base] ?? base);

/**
 * For the chat page of a use case: while `active`, the sidebar item of `base`
 * leads back to this page. Returns the way back to the list at `base`, after
 * which the item leads to the list again.
 */
export const useRememberChatPath = (base: string, active: boolean) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { remember, forget } = useLastChatPathState();

  useEffect(() => {
    if (active) {
      remember(base, pathname);
    }
  }, [active, base, pathname, remember]);

  return useCallback(() => {
    forget(base);
    navigate(base);
  }, [base, forget, navigate]);
};

export default useLastChatPath;
