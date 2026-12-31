import { useCallback, useEffect, useState } from 'react';
import useSWR from 'swr';
import { fetchAuthSession } from 'aws-amplify/auth';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AdditionalModelRequestFields } from 'generative-ai-use-cases';
import {
  CURRENT_DATE_MODES,
  CurrentDateMode,
  DEFAULT_CURRENT_DATE_MODE,
} from '../utils/currentDate';

export { CURRENT_DATE_MODES, DEFAULT_CURRENT_DATE_MODE };
export type { CurrentDateMode };

type ReasoningConfig = AdditionalModelRequestFields['reasoningConfig'];

/**
 * Chat settings remembered across reloads in this browser (localStorage).
 *
 * Only the user's own choices are kept: the last model picked in the chat use
 * case (#1391), the reasoning settings changed in the UI (#923), the saved
 * system prompt new chats start with, and whether requests include the current
 * date and time (scoped per authenticated user ID). They are re-checked when
 * read: a redeploy can remove a model that an old entry still names, and the
 * stored reasoning and date-mode values are validated. ChatPage forgets a
 * default system prompt whose saved prompt was deleted.
 */
type ChatPreferencesState = {
  modelId?: string;
  reasoningConfig?: ReasoningConfig;
  /**
   * The saved system prompt new chats start with. The text is kept with the id
   * so a new chat can start with it before the saved prompts are fetched; a
   * saved prompt's text cannot be edited, only its title.
   */
  defaultSystemContext?: DefaultSystemContext;
  /**
   * Per-account preference for including the current date/time in chat
   * requests, keyed by the authenticated user's Cognito subject ID.
   */
  currentDateModeByUser?: Record<string, CurrentDateMode>;
  setModelId: (modelId: string) => void;
  setReasoningConfig: (reasoningConfig: ReasoningConfig) => void;
  setDefaultSystemContext: (
    defaultSystemContext: DefaultSystemContext | undefined
  ) => void;
  setCurrentDateMode: (userId: string, mode: CurrentDateMode) => void;
};

type DefaultSystemContext = { systemContextId: string; systemContext: string };

/**
 * Validate a stored current-date mode, falling back to the date-only default.
 */
export const sanitizeCurrentDateMode = (saved: unknown): CurrentDateMode =>
  CURRENT_DATE_MODES.includes(saved as CurrentDateMode)
    ? (saved as CurrentDateMode)
    : DEFAULT_CURRENT_DATE_MODE;

const sanitizeCurrentDateModeByUser = (
  saved: unknown
): Record<string, CurrentDateMode> => {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) {
    return {};
  }
  const result: Record<string, CurrentDateMode> = {};
  for (const [userId, mode] of Object.entries(saved)) {
    if (userId !== '' && CURRENT_DATE_MODES.includes(mode as CurrentDateMode)) {
      result[userId] = mode as CurrentDateMode;
    }
  }
  return result;
};

/**
 * Resolve the current-date mode for an authenticated user ID, defaulting to
 * `date` when missing, unscoped, or invalid.
 */
export const pickCurrentDateMode = (
  currentDateModeByUser: unknown,
  userId: string | undefined
): CurrentDateMode => {
  if (
    !userId ||
    typeof currentDateModeByUser !== 'object' ||
    currentDateModeByUser === null ||
    Array.isArray(currentDateModeByUser)
  ) {
    return DEFAULT_CURRENT_DATE_MODE;
  }
  const map = currentDateModeByUser as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(map, userId)) {
    return DEFAULT_CURRENT_DATE_MODE;
  }
  return sanitizeCurrentDateMode(map[userId]);
};

const useChatPreferences = create<ChatPreferencesState>()(
  persist(
    (set) => ({
      modelId: undefined,
      reasoningConfig: undefined,
      defaultSystemContext: undefined,
      currentDateModeByUser: undefined,
      setModelId: (modelId) => set({ modelId }),
      setReasoningConfig: (reasoningConfig) => set({ reasoningConfig }),
      setDefaultSystemContext: (defaultSystemContext) =>
        set({ defaultSystemContext }),
      setCurrentDateMode: (userId, mode) => {
        if (!userId) return;
        const sanitizedMode = sanitizeCurrentDateMode(mode);
        set((state) => ({
          currentDateModeByUser: {
            ...sanitizeCurrentDateModeByUser(state.currentDateModeByUser),
            [userId]: sanitizedMode,
          },
        }));
      },
    }),
    {
      name: 'chatPreferences',
      version: 1,
      partialize: (state) => ({
        modelId: state.modelId,
        reasoningConfig: state.reasoningConfig,
        defaultSystemContext: state.defaultSystemContext,
        currentDateModeByUser: state.currentDateModeByUser,
      }),
    }
  )
);

/**
 * Extract the authenticated user's stable subject ID from an Amplify session.
 */
export const extractAuthUserId = (
  session: Awaited<ReturnType<typeof fetchAuthSession>> | undefined
): string | undefined => {
  if (typeof session?.userSub === 'string' && session.userSub !== '') {
    return session.userSub;
  }
  const sub = session?.tokens?.idToken?.payload?.sub;
  return typeof sub === 'string' && sub !== '' ? sub : undefined;
};

/**
 * Read and persist the current-date mode scoped to the signed-in user's ID.
 */
export const useCurrentDateMode = (): [
  CurrentDateMode,
  (mode: CurrentDateMode) => void,
] => {
  // Same SWR key as DrawerBase and useIsAdmin, so the session is fetched once.
  const { data } = useSWR('user', () => fetchAuthSession(), {
    refreshInterval: (latest) => (extractAuthUserId(latest) ? 0 : 500),
  });
  const userId = extractAuthUserId(data);
  const currentDateModeByUser = useChatPreferences(
    (state) => state.currentDateModeByUser
  );
  const saveCurrentDateMode = useChatPreferences(
    (state) => state.setCurrentDateMode
  );
  const [pendingMode, setPendingMode] = useState<CurrentDateMode | undefined>(
    undefined
  );

  useEffect(() => {
    if (userId && pendingMode !== undefined) {
      saveCurrentDateMode(userId, pendingMode);
      setPendingMode(undefined);
    }
  }, [userId, pendingMode, saveCurrentDateMode]);

  const currentDateMode =
    pendingMode ?? pickCurrentDateMode(currentDateModeByUser, userId);

  const setCurrentDateMode = useCallback(
    (mode: CurrentDateMode) => {
      const sanitized = sanitizeCurrentDateMode(mode);
      if (userId) {
        setPendingMode(undefined);
        saveCurrentDateMode(userId, sanitized);
        return;
      }
      setPendingMode(sanitized);
    },
    [userId, saveCurrentDateMode]
  );

  return [currentDateMode, setCurrentDateMode];
};

/**
 * The system prompt a chat on page `id` starts with: the user's default for a
 * new chat, otherwise the page's own prompt.
 */
export const initialSystemContext = (id: string, pagePrompt: string): string =>
  (id === '/chat' &&
    useChatPreferences.getState().defaultSystemContext?.systemContext) ||
  pagePrompt;

const REASONING_TYPES = ['enabled', 'disabled', 'adaptive'] as const;
const EFFORTS = ['max', 'xhigh', 'high', 'medium', 'low'] as const;

/**
 * Keep only the valid fields of a stored reasoning config.
 *
 * localStorage can hold anything: an entry from an older version, or one
 * edited by hand. An invalid `budgetTokens` would otherwise be sent to
 * Bedrock as `budget_tokens` and fail the request, so each field is checked
 * and dropped if invalid; the caller fills in the defaults.
 */
export const sanitizeReasoningConfig = (
  saved: unknown
): Partial<NonNullable<ReasoningConfig>> => {
  if (typeof saved !== 'object' || saved === null) return {};
  const { type, budgetTokens, effort } = saved as Record<string, unknown>;
  return {
    ...(REASONING_TYPES.includes(type as (typeof REASONING_TYPES)[number])
      ? { type: type as (typeof REASONING_TYPES)[number] }
      : {}),
    ...(Number.isInteger(budgetTokens) && (budgetTokens as number) > 0
      ? { budgetTokens: budgetTokens as number }
      : {}),
    ...(EFFORTS.includes(effort as (typeof EFFORTS)[number])
      ? { effort: effort as (typeof EFFORTS)[number] }
      : {}),
  };
};

/**
 * The model to start a chat with: the remembered one if this deployment still
 * offers it, otherwise the deployment's default (the first available model).
 */
export const pickInitialModelId = (
  savedModelId: string | undefined,
  availableModelIds: string[]
): string | undefined =>
  savedModelId && availableModelIds.includes(savedModelId)
    ? savedModelId
    : availableModelIds[0];

export default useChatPreferences;
