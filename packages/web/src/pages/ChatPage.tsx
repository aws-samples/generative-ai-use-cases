import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import InputChatContent from '../components/InputChatContent';
import useChat from '../hooks/useChat';
import useChatApi from '../hooks/useChatApi';
import useSystemContextApi from '../hooks/useSystemContextApi';
import useChatList from '../hooks/useChatList';
import ChatMessage from '../components/ChatMessage';
import PromptList from '../components/PromptList';
import Button from '../components/Button';
import ButtonCopy from '../components/ButtonCopy';
import ModalDialog from '../components/ModalDialog';
import ModalSystemContext from '../components/ModalSystemContext';
import ExpandableField from '../components/ExpandableField';
import Switch from '../components/Switch';
import ScrollTopBottom from '../components/ScrollTopBottom';
import useFollow from '../hooks/useFollow';
import useChatPreferences, {
  pickInitialModelId,
  sanitizeCurrentDateMode,
  sanitizeReasoningConfig,
  useCurrentDateMode,
} from '../hooks/useChatPreferences';
import useDropOverlay from '../hooks/useDropOverlay';
import usePreventNavigation from '../hooks/usePreventNavigation';
import { PiShareFatFill, PiX } from 'react-icons/pi';
import ButtonIcon from '../components/ButtonIcon';
import { create } from 'zustand';
import BedrockIcon from '../assets/bedrock.svg?react';
import { ChatPageQueryParams } from '../@types/navigate';
import { MODELS } from '../hooks/useModel';
import { modelMetadata } from '@generative-ai-use-cases/common';
import ContextGauge from '../components/ContextGauge';
import { contextUsage } from '../utils/contextUsage';
import { getPrompter } from '../prompts';
import { sentTimeLinesFor, withCurrentDateMode } from '../utils/currentDate';
import queryString from 'query-string';
import useFiles from '../hooks/useFiles';
import { effortLabel } from '../utils/reasoningEffort';
import {
  AdditionalModelRequestFields,
  FileLimit,
  ShownMessage,
  SystemContext,
} from 'generative-ai-use-cases';
import ModelParameters from '../components/ModelParameters';
import {
  AcceptedDotExtensions,
  countPreviousDocuments,
  fileLimitForModel,
} from '../utils/MediaUtils';
import { useTranslation } from 'react-i18next';
import useAcceptedExtensions from '../hooks/useAcceptedExtensions';

// File size limits for Chat (Lambda route: browser → Lambda → Bedrock Converse API)
// - The browser sends the S3 URL of each image and document, and the Lambda
//   function reads them, so files are not bound by its 6MB payload limit
// - Bedrock Converse API document limit: 4.5MB per document, except PDFs for
//   Claude 4 and later and Amazon Nova (fileLimitForModel)
// - Bedrock rejects a request whose attachments add up to about 23MB, past
//   turns included; the Lambda function stops it first (utils/attachments.ts)
const DEFAULT_MAX_IMAGE_COUNT = 20;

const baseFileLimit: FileLimit = {
  accept: AcceptedDotExtensions,
  maxFileCount: 5,
  maxFileSizeMB: 4.5,
  maxPdfFileSizeMB: 20,
  maxImageFileCount: DEFAULT_MAX_IMAGE_COUNT,
  maxImageFileSizeMB: 3.75,
  maxVideoFileCount: 1,
  maxVideoFileSizeMB: 1000, // 1 GB for S3 input
};

type StateType = {
  content: string;
  inputSystemContext: string;
  saveSystemContext: string;
  saveSystemContextTitle: string;
  setContent: (c: string) => void;
  setInputSystemContext: (c: string) => void;
  setSaveSystemContext: (c: string) => void;
  setSaveSystemContextTitle: (c: string) => void;
};

const useChatPageState = create<StateType>((set) => {
  return {
    content: '',
    inputSystemContext: '',
    saveSystemContext: '',
    saveSystemContextTitle: '',
    setContent: (s: string) => {
      set(() => ({
        content: s,
      }));
    },
    setInputSystemContext: (s: string) => {
      set(() => ({
        inputSystemContext: s,
      }));
    },
    setSaveSystemContext: (s: string) => {
      set(() => ({
        saveSystemContext: s,
      }));
    },
    setSaveSystemContextTitle: (s: string) => {
      set(() => ({
        saveSystemContextTitle: s,
      }));
    },
  };
});

const DEFAULT_REASONING_BUDGET = 4096; // Claude 3.7 Sonnet recommended minimum value

const ChatPage: React.FC = () => {
  const {
    content,
    inputSystemContext,
    saveSystemContext,
    saveSystemContextTitle,
    setContent,
    setInputSystemContext,
    setSaveSystemContext,
    setSaveSystemContextTitle,
  } = useChatPageState();
  const { pathname, search } = useLocation();

  // Ask before a reload, closing the tab or leaving for another site while
  // there is an unsent message (#1321). In-app navigation is not blocked: the
  // draft lives in the useChatPageState store and survives it.
  usePreventNavigation(content.trim() !== '', {
    blockInternalNavigation: false,
  });

  const {
    clear: clearFiles,
    uploadedFiles,
    uploadFiles,
    base64Cache,
    restore: restoreFiles,
  } = useFiles(pathname);
  const { chatId } = useParams();

  const { listSystemContexts, deleteSystemContext, updateSystemContextTitle } =
    useSystemContextApi();
  const [systemContextList, setSystemContextList] = useState<SystemContext[]>(
    []
  );
  const { data: systemContextResponse, mutate } = listSystemContexts();
  useEffect(() => {
    setSystemContextList(systemContextResponse ? systemContextResponse : []);
  }, [systemContextResponse, setSystemContextList]);

  const {
    getModelId,
    setModelId,
    loading,
    writing,
    loadingMessages,
    isEmpty,
    messages,
    rawMessages,
    clear,
    postChat,
    editChat,
    updateSystemContext,
    updateSystemContextByModel,
    getCurrentSystemContext,
    retryGeneration,
    continueGeneration,
    getStopReason,
    forceToStop,
  } = useChat(pathname, chatId);
  const { createShareId, findShareId, deleteShareId } = useChatApi();
  const { createSystemContext } = useSystemContextApi();
  const { scrollableContainer, setFollowing } = useFollow();
  const { getChatTitle } = useChatList();
  const { allModelIds: availableModels, modelDisplayName } = MODELS;
  const modelOptions = useMemo(
    () =>
      availableModels.map((m) => ({ value: m, label: modelDisplayName(m) })),
    [availableModels, modelDisplayName]
  );
  const { data: share, mutate: reloadShare } = findShareId(chatId);
  const modelId = getModelId();
  const prompter = useMemo(() => {
    return getPrompter(modelId);
  }, [modelId]);
  const {
    modelId: savedModelId,
    setModelId: saveModelId,
    setReasoningConfig: saveReasoningConfig,
  } = useChatPreferences();
  const [currentDateMode, setCurrentDateMode] = useCurrentDateMode();
  const preProcessInput = useCallback(
    (messages: ShownMessage[]) =>
      withCurrentDateMode(
        messages,
        currentDateMode,
        undefined,
        undefined,
        sentTimeLinesFor(pathname)
      ),
    [currentDateMode, pathname]
  );
  // Start from the reasoning settings the user last chose (#923). The effect
  // below still adapts the type to the selected model's capabilities.
  const [overrideModelParameters, setOverrideModelParameters] =
    useState<AdditionalModelRequestFields>(() => ({
      reasoningConfig: {
        type: 'disabled',
        budgetTokens: DEFAULT_REASONING_BUDGET,
        ...sanitizeReasoningConfig(
          useChatPreferences.getState().reasoningConfig
        ),
      },
    }));
  const [showSetting, setShowSetting] = useState(false);
  const { t } = useTranslation();
  const [forceExpandPromptList, setForceExpandPromptList] = useState<
    number | null
  >(null);

  useEffect(() => {
    // On the conversation history page, do not change the system prompt even if the model is changed
    if (!chatId) {
      updateSystemContextByModel();
    }
    // eslint-disable-next-line  react-hooks/exhaustive-deps
  }, [prompter]);

  const title = useMemo(() => {
    if (chatId) {
      return getChatTitle(chatId) || t('chat.title');
    } else {
      return t('chat.title');
    }
  }, [chatId, getChatTitle, t]);

  // Adjust the image count and PDF limits to the selected model
  // (fileLimitForModel). Some models accept fewer images than the Converse
  // API default of 20, only some accept PDFs over 4.5 MB, and only some leave
  // PDFs out of the 5 documents.
  const fileLimit = useMemo<FileLimit>(
    () => fileLimitForModel(baseFileLimit, modelId),
    [modelId]
  );

  const accept = useAcceptedExtensions(fileLimit, modelId);
  const fileUpload = useMemo(() => {
    return accept.length > 0;
  }, [accept]);
  // Documents attached earlier in this chat are sent again with every
  // message, and Bedrock rejects a request with more than 5 documents (#1685).
  const pdfUncounted = fileLimit.pdfUncounted ?? false;
  const previousFileCount = useMemo(
    () =>
      countPreviousDocuments(
        rawMessages.flatMap((m) => m.extraData ?? []),
        pdfUncounted
      ),
    [rawMessages, pdfUncounted]
  );
  const chatFileLimit = useMemo(
    () => ({ ...fileLimit, previousFileCount }),
    [fileLimit, previousFileCount]
  );
  const reasoning = useMemo(() => {
    return MODELS.getModelMetadata(modelId).flags.reasoning ?? false;
  }, [modelId]);
  const adaptiveThinking = useMemo(() => {
    return MODELS.getModelMetadata(modelId).flags.adaptiveThinking ?? false;
  }, [modelId]);
  const adaptiveThinkingAlwaysOn = useMemo(() => {
    return (
      MODELS.getModelMetadata(modelId).flags.adaptiveThinkingAlwaysOn ?? false
    );
  }, [modelId]);
  const xhighEffort = useMemo(() => {
    return MODELS.getModelMetadata(modelId).flags.xhighEffort ?? false;
  }, [modelId]);
  const reasoningEnabled = useMemo(() => {
    return (
      overrideModelParameters.reasoningConfig.type === 'enabled' ||
      overrideModelParameters.reasoningConfig.type === 'adaptive'
    );
  }, [overrideModelParameters]);

  // Whether reasoning was force-enabled by an always-on model while the
  // user had it disabled, so the disabled state can be restored later
  const reasoningForcedByAlwaysOn = useRef(false);

  // When model changes, update reasoning type if reasoning is already enabled.
  // For models whose adaptive thinking is always on (e.g. Claude Sonnet 5),
  // reasoning is force-enabled while the model is selected, and the user's
  // original disabled state is restored when switching away.
  useEffect(() => {
    // Wait for the model. Before it is set the flags are all false, and
    // normalizing against them would turn a restored 'xhigh' into 'high'.
    if (!modelId) return;
    setOverrideModelParameters((prev) => {
      const config = prev.reasoningConfig;
      const enabled = config.type === 'enabled' || config.type === 'adaptive';

      let newType = config.type;
      if (adaptiveThinkingAlwaysOn) {
        if (!enabled) {
          reasoningForcedByAlwaysOn.current = true;
        }
        newType = 'adaptive';
      } else if (reasoningForcedByAlwaysOn.current) {
        reasoningForcedByAlwaysOn.current = false;
        newType = 'disabled';
      } else if (enabled) {
        newType = adaptiveThinking ? 'adaptive' : 'enabled';
      }

      // A model without xhigh gets high. Back on a model with xhigh, the
      // user's saved xhigh comes back: the high was only this adjustment.
      const savedEffort = sanitizeReasoningConfig(
        useChatPreferences.getState().reasoningConfig
      ).effort;
      const newEffort =
        config.effort === 'xhigh' && !xhighEffort
          ? 'high'
          : config.effort === 'high' && xhighEffort && savedEffort === 'xhigh'
            ? 'xhigh'
            : config.effort;
      if (config.type === newType && config.effort === newEffort) {
        return prev;
      }
      return {
        ...prev,
        reasoningConfig: { ...config, type: newType, effort: newEffort },
      };
    });
  }, [modelId, adaptiveThinking, adaptiveThinkingAlwaysOn, xhighEffort]);

  // Apply a reasoning change the user made and remember it (#923). Only
  // explicit changes are saved; the per-model adjustments above are not, so
  // a value the user chose (e.g. 'xhigh') is not overwritten by a model that
  // cannot use it. When an always-on model forced reasoning on, the user's
  // own "disabled" is stored instead.
  const setAndRememberModelParameters = useCallback(
    (params: AdditionalModelRequestFields) => {
      setOverrideModelParameters(params);
      saveReasoningConfig(
        reasoningForcedByAlwaysOn.current
          ? { ...params.reasoningConfig, type: 'disabled' }
          : params.reasoningConfig
      );
    },
    [saveReasoningConfig]
  );

  // Only an explicit pick is remembered (#1391); a model chosen by default or
  // by a URL parameter does not replace the user's choice.
  const onChangeModel = useCallback(
    (newModelId: string) => {
      setModelId(newModelId);
      saveModelId(newModelId);
    },
    [setModelId, saveModelId]
  );

  useEffect(() => {
    const _modelId = !modelId
      ? pickInitialModelId(savedModelId, availableModels)!
      : modelId;

    if (search !== '') {
      const params = queryString.parse(search) as ChatPageQueryParams;
      if (params.systemContext && params.systemContext !== '') {
        updateSystemContext(params.systemContext);
      } else {
        clear();
        setInputSystemContext(currentSystemContext);
      }
      setContent(params.content ?? '');
      setModelId(
        availableModels.includes(params.modelId ?? '')
          ? params.modelId!
          : _modelId
      );
    } else {
      setModelId(_modelId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, setContent, availableModels, pathname]);

  const onSend = useCallback(async () => {
    setFollowing(true);
    const savedContent = content;
    const savedFiles = uploadedFiles;
    setContent('');
    clearFiles();
    const success = await postChat(
      prompter.chatPrompt({ content: savedContent }),
      false,
      preProcessInput,
      undefined,
      undefined,
      fileUpload ? uploadedFiles : undefined,
      undefined,
      undefined,
      undefined,
      base64Cache,
      overrideModelParameters
    );
    if (!success) {
      // Give back what was cleared, so the user can change the attachments
      // (e.g. remove one that made the request too large) and send again
      setContent(savedContent);
      restoreFiles(savedFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    content,
    base64Cache,
    fileUpload,
    setFollowing,
    overrideModelParameters,
    uploadedFiles,
    preProcessInput,
  ]);

  const onRetry = useCallback(() => {
    retryGeneration(
      undefined,
      preProcessInput,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      base64Cache,
      overrideModelParameters
    );
  }, [retryGeneration, preProcessInput, base64Cache, overrideModelParameters]);

  // Ask for the rest of a response that stopped at the output token limit
  const onContinue = useCallback(() => {
    continueGeneration(
      undefined,
      preProcessInput,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      base64Cache,
      overrideModelParameters
    );
  }, [
    continueGeneration,
    preProcessInput,
    base64Cache,
    overrideModelParameters,
  ]);

  const onReset = useCallback(() => {
    clear();
    setContent('');
  }, [clear, setContent]);

  // From the context gauge of a saved chat (/chat/:chatId), which has no
  // "Start over". /chat may still hold an earlier conversation, so empty it
  // before going there.
  const navigate = useNavigate();
  const { clear: clearNewChat } = useChat('/chat');
  const onNewChat = useCallback(() => {
    clearNewChat();
    navigate('/chat');
  }, [clearNewChat, navigate]);

  const onStop = useCallback(() => {
    forceToStop();
  }, [forceToStop]);

  const onEdit = useCallback(
    (modifiedPrompt: string) => {
      setFollowing(true);
      editChat(
        modifiedPrompt,
        false,
        preProcessInput,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        base64Cache,
        overrideModelParameters
      );
    },
    [
      editChat,
      preProcessInput,
      base64Cache,
      setFollowing,
      overrideModelParameters,
    ]
  );

  const [creatingShareId, setCreatingShareId] = useState(false);
  const [deletingShareId, setDeletingShareId] = useState(false);
  const [showShareIdModal, setShowShareIdModal] = useState(false);
  const [showSystemContextModal, setShowSystemContextModal] = useState(false);

  const onCreateShareId = useCallback(async () => {
    try {
      setCreatingShareId(true);
      await createShareId(chatId!);
      reloadShare();
    } catch (e) {
      console.error(e);
    } finally {
      setCreatingShareId(false);
    }
  }, [chatId, createShareId, reloadShare]);

  const onCreateSystemContext = useCallback(async () => {
    try {
      await createSystemContext(saveSystemContextTitle, saveSystemContext);
    } catch (e) {
      console.error(e);
    } finally {
      setShowSystemContextModal(false);
      setInputSystemContext(saveSystemContext);
      setSaveSystemContextTitle('');
      mutate();
      setSystemContextList(systemContextResponse ?? []);
    }
  }, [
    saveSystemContextTitle,
    saveSystemContext,
    systemContextResponse,
    createSystemContext,
    setShowSystemContextModal,
    setInputSystemContext,
    setSaveSystemContextTitle,
    mutate,
    setSystemContextList,
  ]);
  const onDeleteShareId = useCallback(async () => {
    try {
      setDeletingShareId(true);
      await deleteShareId(share!.shareId.split('#')[1]);
      reloadShare();
    } catch (e) {
      console.error(e);
    } finally {
      setDeletingShareId(false);
    }
  }, [share, deleteShareId, reloadShare]);

  const shareLink = useMemo(() => {
    if (share) {
      return `${window.location.origin}/share/${share.shareId.split('#')[1]}`;
    } else {
      return null;
    }
  }, [share]);

  const [showSystemContext, setShowSystemContext] = useState(false);

  const showingMessages = useMemo(() => {
    if (showSystemContext) {
      return rawMessages;
    } else {
      return messages;
    }
  }, [showSystemContext, rawMessages, messages]);

  const currentSystemContext = useMemo(() => {
    return getCurrentSystemContext();
  }, [getCurrentSystemContext]);

  useEffect(() => {
    setInputSystemContext(currentSystemContext);
  }, [currentSystemContext, setInputSystemContext]);

  // The saved system prompt new chats start with (kept in this browser)
  const { defaultSystemContext, setDefaultSystemContext } =
    useChatPreferences();
  const defaultSystemContextId = defaultSystemContext?.systemContextId;
  // Forget the default once its saved prompt is deleted, here or elsewhere
  useEffect(() => {
    if (
      systemContextResponse &&
      defaultSystemContextId &&
      !systemContextResponse.some(
        (item) => item.systemContextId === defaultSystemContextId
      )
    ) {
      setDefaultSystemContext(undefined);
    }
  }, [systemContextResponse, defaultSystemContextId, setDefaultSystemContext]);

  const onClickDefaultSystemContext = (systemContextId: string) => {
    const item = systemContextList.find(
      (item) => item.systemContextId === systemContextId
    );
    setDefaultSystemContext(
      item && systemContextId !== defaultSystemContextId
        ? { systemContextId, systemContext: item.systemContext }
        : undefined
    );
  };

  const onClickSamplePrompt = useCallback(
    (params: ChatPageQueryParams) => {
      // Only update chat content when the prompt list provides one.
      // Selecting a saved system-context should NOT clear user input (#1276).
      if (params.content !== undefined) {
        setContent(params.content);
      }
      updateSystemContext(params.systemContext ?? '');
    },
    [setContent, updateSystemContext]
  );

  const onClickDeleteSystemContext = async (systemContextId: string) => {
    try {
      const idx = systemContextList.findIndex(
        (item) => item.systemContextId === systemContextId
      );
      if (idx >= 0) {
        setSystemContextList(systemContextList.filter((_, i) => i !== idx));
      }
      await deleteSystemContext(systemContextId);
      mutate();
    } catch (e) {
      console.error(e);
    }
  };

  const onClickUpdateSystemContext = async (
    systemContextId: string,
    title: string
  ) => {
    try {
      const idx = systemContextList.findIndex(
        (item) => item.systemContextId === systemContextId
      );
      if (idx >= 0) {
        setSystemContextList(
          systemContextList.map((item, i) => {
            if (i === idx) {
              return { ...item, systemContextTitle: title };
            }
            return item;
          })
        );
      }
      await updateSystemContextTitle(systemContextId, title);
      mutate();
    } catch (e) {
      console.error(e);
    }
  };

  const onReasoningSwitched = useCallback(() => {
    if (reasoningEnabled) {
      setAndRememberModelParameters({
        ...overrideModelParameters,
        reasoningConfig: {
          ...overrideModelParameters.reasoningConfig,
          type: 'disabled',
        },
      });
    } else {
      setAndRememberModelParameters({
        ...overrideModelParameters,
        reasoningConfig: {
          ...overrideModelParameters.reasoningConfig,
          type: adaptiveThinking ? 'adaptive' : 'enabled',
        },
      });
    }
  }, [
    reasoningEnabled,
    adaptiveThinking,
    overrideModelParameters,
    setAndRememberModelParameters,
  ]);

  const onDropFiles = useCallback(
    (files: File[]) => uploadFiles(files, chatFileLimit, accept),
    [uploadFiles, chatFileLimit, accept]
  );
  const { isOver, hideOverlay, handleDragOver, handleDragLeave, handleDrop } =
    useDropOverlay(onDropFiles);

  // Initialize forceExpandPromptList to null when the path changes
  useEffect(() => {
    setForceExpandPromptList(null);
  }, [pathname, setForceExpandPromptList]);

  return (
    <>
      <div
        onDragOver={fileUpload ? handleDragOver : undefined}
        className={`${!isEmpty ? 'screen:pb-48' : ''} relative`}>
        <div className="invisible my-0 flex h-0 items-center justify-center text-xl font-semibold lg:visible lg:my-5 lg:h-min print:visible print:my-5 print:h-min">
          {title}
        </div>

        {isOver && fileUpload && (
          <div
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={hideOverlay}
            className="fixed bottom-0 left-0 right-0 top-0 z-[999] bg-slate-300 p-10 text-center">
            <ButtonIcon
              className="absolute right-3 top-3"
              title={t('common.close')}
              onClick={hideOverlay}>
              <PiX />
            </ButtonIcon>
            <div className="flex h-full w-full items-center justify-center outline-dashed">
              <div className="font-bold">{t('chat.drop_files')}</div>
            </div>
          </div>
        )}

        {((isEmpty && !loadingMessages) || loadingMessages) && (
          <div className="relative flex h-[calc(100vh-13rem)] flex-col items-center justify-center gap-y-4">
            <BedrockIcon
              className={`fill-gray-400 ${
                loadingMessages ? 'animate-pulse' : ''
              }`}
            />

            {!loadingMessages && (
              <Button
                className="text-sm"
                outlined
                onClick={() => {
                  setForceExpandPromptList(Math.random());
                }}>
                {t('chat.view_prompt_examples')}
              </Button>
            )}
          </div>
        )}

        {!isEmpty && !loadingMessages && (
          <div className="my-2 flex flex-col items-end pr-3 print:hidden">
            {chatId && (
              <div>
                <button
                  className="mb-1 flex items-center justify-center text-xs hover:underline"
                  onClick={() => {
                    setShowShareIdModal(true);
                  }}>
                  <PiShareFatFill className="mr-1" />
                  {share ? <>{t('chat.sharing')}</> : <>{t('chat.share')}</>}
                </button>
              </div>
            )}
            <Switch
              checked={showSystemContext}
              onSwitch={setShowSystemContext}
              label={t('chat.show_system_prompt')}
            />
          </div>
        )}

        <div ref={scrollableContainer}>
          {!isEmpty &&
            showingMessages.map((chat, idx) => (
              <div key={showSystemContext ? idx : idx + 1}>
                {idx === 0 && (
                  <div className="w-full border-b border-gray-300"></div>
                )}
                <ChatMessage
                  chatContent={chat}
                  loading={loading && idx === showingMessages.length - 1}
                  setSaveSystemContext={setSaveSystemContext}
                  setShowSystemContextModal={setShowSystemContextModal}
                  allowRetry={idx === showingMessages.length - 1}
                  editable={idx === showingMessages.length - 2 && !loading}
                  onCommitEdit={
                    idx === showingMessages.length - 2 && !loading
                      ? onEdit
                      : undefined
                  }
                  retryGeneration={onRetry}
                />
                <div className="w-full border-b border-gray-300"></div>
              </div>
            ))}
        </div>

        <div className="fixed right-4 top-[calc(50vh-2rem)] z-0 lg:right-8">
          <ScrollTopBottom />
        </div>

        <div className="pointer-events-none fixed bottom-0 z-0 flex w-full flex-col items-center justify-center lg:pr-[var(--sidebar-w,16rem)] print:hidden [&>*]:pointer-events-auto">
          {isEmpty && !loadingMessages && !chatId && (
            <ExpandableField
              label={t('chat.system_prompt')}
              className="relative w-11/12 md:w-10/12 lg:w-4/6 xl:w-3/6">
              <>
                <div className="absolute -top-2 right-0 mb-2 flex justify-end">
                  <Button
                    outlined
                    className="text-xs"
                    onClick={() => {
                      clear();
                      setInputSystemContext(currentSystemContext);
                    }}>
                    {t('chat.initialize')}
                  </Button>
                  <Button
                    outlined
                    className="ml-1 text-xs"
                    onClick={() => {
                      setSaveSystemContext(inputSystemContext);
                      setShowSystemContextModal(true);
                    }}>
                    {t('chat.save')}
                  </Button>
                </div>

                <InputChatContent
                  disableMarginBottom={true}
                  content={inputSystemContext}
                  onChangeContent={(value) => {
                    setInputSystemContext(value);
                    updateSystemContext(value);
                  }}
                  fullWidth={true}
                  resetDisabled={true}
                  hideReset={true}
                />
              </>
            </ExpandableField>
          )}
          {!loading && (
            <ContextGauge
              usage={contextUsage(
                rawMessages,
                modelMetadata[modelId]?.contextWindow
              )}
              onNewChat={chatId ? onNewChat : undefined}
            />
          )}
          {!loading && getStopReason() === 'max_tokens' && (
            <div className="mb-2 flex justify-center">
              <Button onClick={onContinue}>{t('chat.continue_output')}</Button>
            </div>
          )}
          <InputChatContent
            content={content}
            disabled={loading && !writing}
            onChangeContent={setContent}
            voiceInput
            resetDisabled={!!chatId}
            onSend={() => {
              if (!loading) {
                onSend();
              } else {
                onStop();
              }
            }}
            onReset={onReset}
            fileUpload={fileUpload}
            fileLimit={chatFileLimit}
            accept={accept}
            reasoning={reasoning && !adaptiveThinkingAlwaysOn}
            onReasoningSwitched={onReasoningSwitched}
            reasoningEnabled={reasoningEnabled}
            modelId={modelId}
            onModelChange={onChangeModel}
            modelOptions={modelOptions}
            setting={true}
            settingLabel={
              reasoning &&
              adaptiveThinking &&
              overrideModelParameters.reasoningConfig.type !== 'disabled'
                ? effortLabel(overrideModelParameters.reasoningConfig.effort)
                : undefined
            }
            onSetting={() => {
              setShowSetting(true);
            }}
            canStop={writing}
          />
        </div>
      </div>

      {isEmpty && !loadingMessages && (
        <PromptList
          onClick={onClickSamplePrompt}
          systemContextList={systemContextList as SystemContext[]}
          onClickDeleteSystemContext={onClickDeleteSystemContext}
          onClickUpdateSystemContext={onClickUpdateSystemContext}
          defaultSystemContextId={defaultSystemContextId}
          onClickDefaultSystemContext={onClickDefaultSystemContext}
          forceExpand={forceExpandPromptList}
        />
      )}

      <ModalSystemContext
        showSystemContextModal={showSystemContextModal}
        saveSystemContext={saveSystemContext}
        saveSystemContextTitle={saveSystemContextTitle}
        setShowSystemContextModal={setShowSystemContextModal}
        setSaveSystemContext={setSaveSystemContext}
        setSaveSystemContextTitle={setSaveSystemContextTitle}
        onCreateSystemContext={onCreateSystemContext}
      />

      <ModalDialog
        isOpen={showShareIdModal}
        title={t('chat.share_conversation')}
        onClose={() => {
          setShowShareIdModal(false);
        }}>
        <div className="py-3 text-xs text-gray-600">
          {share ? (
            <>{t('chat.delete_link_message')}</>
          ) : (
            <>{t('chat.create_link_message')}</>
          )}
        </div>
        {shareLink && (
          <div className="bg-aws-squid-ink my-2 flex flex-row items-center justify-between rounded px-2 py-1 text-white">
            <div className="break-all text-sm">{shareLink}</div>
            <ButtonCopy text={shareLink} />
          </div>
        )}
        <div className="flex justify-end py-3">
          {share ? (
            <div className="flex">
              <Button
                onClick={() => {
                  window.open(shareLink!, '_blank', 'noreferrer');
                }}
                outlined
                className="mr-1"
                loading={deletingShareId}>
                {t('chat.open_link')}
              </Button>
              <Button
                onClick={onDeleteShareId}
                loading={deletingShareId}
                className="bg-red-500">
                {t('chat.delete_link')}
              </Button>
            </div>
          ) : (
            <Button onClick={onCreateShareId} loading={creatingShareId}>
              {t('chat.create_link')}
            </Button>
          )}
        </div>
      </ModalDialog>
      <ModalDialog
        isOpen={showSetting}
        onClose={() => {
          setShowSetting(false);
        }}
        title={t('chat.advanced_options')}>
        <div className="space-y-4">
          {reasoning && (
            <ModelParameters
              modelFeatureFlags={MODELS.getModelMetadata(modelId).flags}
              overrideModelParameters={overrideModelParameters}
              setOverrideModelParameters={setAndRememberModelParameters}
            />
          )}
          <div>
            <label htmlFor="chat-current-date-mode" className="mb-2 block">
              {t('chat.current_date_mode')}
            </label>
            <select
              id="chat-current-date-mode"
              className="w-full rounded border border-gray-300 p-2 dark:border-gray-600 dark:bg-gray-800"
              value={currentDateMode}
              onChange={(e) =>
                setCurrentDateMode(sanitizeCurrentDateMode(e.target.value))
              }>
              <option value="off">{t('chat.current_date_mode_off')}</option>
              <option value="date">{t('chat.current_date_mode_date')}</option>
              <option value="datetime">
                {t('chat.current_date_mode_datetime')}
              </option>
            </select>
            <p className="mt-1 text-xs text-gray-500">
              {t('chat.current_date_mode_help')}
            </p>
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <Button
            onClick={() => {
              setShowSetting(false);
            }}>
            {t('chat.settings')}
          </Button>
        </div>
      </ModalDialog>
    </>
  );
};

export default ChatPage;
