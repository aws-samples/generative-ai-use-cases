import React, { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PiMagnifyingGlass } from 'react-icons/pi';
import InputChatContent from '../components/InputChatContent';
import ChatMessage from '../components/ChatMessage';
import Select from '../components/Select';
import ScrollTopBottom from '../components/ScrollTopBottom';
import { ExternalImagesContext } from '../components/ExternalImagesContext';
import useChat from '../hooks/useChat';
import useFollow from '../hooks/useFollow';
import { MODELS } from '../hooks/useModel';
import { isWebSearchModel } from '@generative-ai-use-cases/common';
import { withCurrentDate } from '../utils/currentDate';

/**
 * Chat with web search. The chat itself is the usual one (useChat, PredictStream); the Lambda
 * function gives the model a search tool for requests from this page (utils/webSearchChat.ts).
 */

const { modelDisplayName } = MODELS;
const availableModels = MODELS.modelIds.filter(isWebSearchModel);

type StateType = {
  content: string;
  setContent: (c: string) => void;
};

const useWebSearchPageState = create<StateType>((set) => ({
  content: '',
  setContent: (s: string) => set(() => ({ content: s })),
}));

const WebSearchPage: React.FC = () => {
  const { t } = useTranslation();
  const { content, setContent } = useWebSearchPageState();
  const { pathname } = useLocation();
  const { chatId } = useParams();
  const {
    getModelId,
    setModelId,
    forceToStop,
    postChat,
    clear,
    loading,
    writing,
    messages,
    isEmpty,
    loadingMessages,
  } = useChat(pathname, chatId);
  const { scrollableContainer, setFollowing } = useFollow();
  const modelId = getModelId();

  useEffect(() => {
    if (!availableModels.includes(modelId) && availableModels.length > 0) {
      setModelId(availableModels[0]);
    }
  }, [modelId, setModelId]);

  const onSend = useCallback(() => {
    setFollowing(true);
    postChat(content, false, withCurrentDate);
    setContent('');
  }, [content, postChat, setContent, setFollowing]);

  const onReset = useCallback(() => {
    clear();
    setContent('');
  }, [clear, setContent]);

  return (
    <ExternalImagesContext.Provider value={false}>
      <div className={`${!isEmpty ? 'screen:pb-48' : ''} relative`}>
        <div className="invisible my-0 flex h-0 items-center justify-center text-xl font-semibold lg:visible lg:my-5 lg:h-min print:visible print:my-5 print:h-min">
          {t('webSearch.title')}
        </div>

        <div className="mt-2 flex w-full items-end justify-center lg:mt-0">
          <Select
            value={modelId}
            onChange={setModelId}
            options={availableModels.map((m) => ({
              value: m,
              label: modelDisplayName(m),
            }))}
          />
        </div>

        {isEmpty && !loadingMessages && !chatId && (
          <div className="relative flex h-[calc(100vh-9rem)] flex-col items-center justify-center gap-4 px-4">
            <PiMagnifyingGlass className="size-16 text-gray-400" />
            <p className="max-w-xl text-center text-sm text-gray-500">
              {t('webSearch.description')}
            </p>
            <p className="max-w-xl text-center text-xs text-gray-400">
              {t('webSearch.notice')}
            </p>
          </div>
        )}

        <div ref={scrollableContainer}>
          {messages.map((chat, idx) => (
            <div key={idx}>
              <ChatMessage
                idx={idx}
                chatContent={chat}
                loading={loading && idx === messages.length - 1}
              />
              <div className="w-full border-b border-gray-300"></div>
            </div>
          ))}
        </div>

        <div className="fixed right-4 top-[calc(50vh-2rem)] z-0 lg:right-8">
          <ScrollTopBottom />
        </div>

        <div className="pointer-events-none fixed bottom-0 z-0 flex w-full items-end justify-center lg:pr-[var(--sidebar-w,16rem)] print:hidden [&>*]:pointer-events-auto">
          <InputChatContent
            voiceInput
            content={content}
            disabled={loading && !writing}
            onChangeContent={setContent}
            onSend={() => {
              if (!loading) {
                onSend();
              } else {
                forceToStop();
              }
            }}
            onReset={onReset}
            canStop={writing}
          />
        </div>
      </div>
    </ExternalImagesContext.Provider>
  );
};

export default WebSearchPage;
