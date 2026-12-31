import React, { useState, useMemo, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Markdown from './Markdown';
import ButtonCopy from './ButtonCopy';
import ButtonFeedback from './ButtonFeedback';
import ButtonIcon from './ButtonIcon';
import ZoomUpImage from './ZoomUpImage';
import ZoomUpVideo from './ZoomUpVideo';
import {
  PiUserFill,
  PiChalkboardTeacher,
  PiFloppyDisk,
  PiArrowClockwise,
  PiArrowUp,
  PiArrowDown,
  PiCloudArrowUp,
  PiCloudArrowDown,
  PiNotePencil,
  PiCheck,
  PiX,
} from 'react-icons/pi';
import { BaseProps } from '../@types/common';
import { ShownMessage, UpdateFeedbackRequest } from 'generative-ai-use-cases';
import BedrockIcon from '../assets/bedrock.svg?react';
import useChat from '../hooks/useChat';
import useTyping from '../hooks/useTyping';
import FileCard from './FileCard';
import TraceSteps from './TraceSteps';
import useAnswerAfterSteps from '../hooks/useAnswerAfterSteps';
import {
  countSteps,
  hasSteps,
  latestTraceLine,
  parseTrace,
} from '../utils/traceSteps';
import FeedbackForm from './FeedbackForm';
import Textarea from './Textarea';
import useFiles from '../hooks/useFiles';
import { FileScope } from '../hooks/useFileApi';
import useFileScope, { FileScopeContext } from '../hooks/useFileScope';
import { useTranslation } from 'react-i18next';
import { formatRelativeTime, parseMessageDate } from '../utils/messageDate';

type Props = BaseProps & {
  idx?: number;
  chatContent?: ShownMessage;
  loading?: boolean;
  hideFeedback?: boolean;
  hideSaveSystemContext?: boolean;
  setSaveSystemContext?: (s: string) => void;
  setShowSystemContextModal?: (value: boolean) => void;
  allowRetry?: boolean;
  editable?: boolean;
  retryGeneration?: () => void;
  onCommitEdit?: (modifiedPrompt: string) => void;
};

const ChatMessageContent: React.FC<Props> = (props) => {
  const { t, i18n } = useTranslation();
  const chatContent = useMemo(() => {
    return props.chatContent;
  }, [props]);

  // When the message was sent, relative ("3 hours ago") with the full date and
  // time on hover, in the UI language. Hidden until the message is saved.
  const sentAt = useMemo(() => {
    const date = parseMessageDate(props.chatContent?.createdDate);
    if (!date) return undefined;
    return {
      relative: formatRelativeTime(date, new Date(), i18n.resolvedLanguage),
      full: new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date),
      iso: date.toISOString(),
    };
  }, [props.chatContent?.createdDate, i18n.resolvedLanguage]);

  const { pathname } = useLocation();
  const { sendFeedback } = useChat(pathname);
  const [isSendingFeedback, setIsSendingFeedback] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [showThankYouMessage, setShowThankYouMessage] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState('');
  const [isOpenTrace, setIsOpenTrace] = useState(false);

  // An agent's trace, read as steps and notes when it has tool calls
  const traceItems = useMemo(
    () => (chatContent?.trace ? parseTrace(chatContent.trace) : []),
    [chatContent?.trace]
  );
  const showSteps = hasSteps(traceItems);
  const stepCount = countSteps(traceItems);
  const answering = useAnswerAfterSteps(
    chatContent?.trace,
    chatContent?.content
  );
  const { getFileDownloadSignedUrl } = useFiles(pathname);
  const fileScope = useFileScope();

  const { setTypingTextInput, typingTextOutput } = useTyping(
    chatContent?.role === 'assistant' && props.loading
  );

  useEffect(() => {
    if (chatContent?.content !== undefined && chatContent?.content !== null) {
      setTypingTextInput(chatContent?.content);
    }
  }, [chatContent, setTypingTextInput]);

  const [signedUrls, setSignedUrls] = useState<string[]>([]);

  useEffect(() => {
    if (chatContent?.extraData) {
      // To display the loading, prepare as many elements as the number of images, and set undefined as the initial value
      setSignedUrls(new Array(chatContent.extraData.length).fill(undefined));
      Promise.all(
        chatContent.extraData.map(async (file) => {
          if (file.source.type === 's3') {
            return await getFileDownloadSignedUrl(
              file.source.data,
              true,
              fileScope
            );
          } else {
            return file.source.data;
          }
        })
      ).then((results) => setSignedUrls(results));
    } else {
      setSignedUrls([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatContent, fileScope]);

  const disabled = useMemo(() => {
    return isSendingFeedback || !props.chatContent?.id;
  }, [isSendingFeedback, props]);

  const onSendFeedback = async (feedbackData: UpdateFeedbackRequest) => {
    if (!disabled) {
      setIsSendingFeedback(true);
      if (feedbackData.feedback !== chatContent?.feedback) {
        if (feedbackData.feedback !== 'bad') {
          setShowFeedbackForm(false);
        }
        await sendFeedback(feedbackData);
      } else {
        await sendFeedback({
          createdDate: props.chatContent!.createdDate!,
          feedback: 'none',
        });
        setShowFeedbackForm(false);
      }
      setIsSendingFeedback(false);
    }
  };

  const handleFeedbackClick = (feedback: string) => {
    // When the button is pressed, send the detailed feedback from the user to the DB before it is displayed.
    onSendFeedback({
      createdDate: props.chatContent!.createdDate!,
      feedback: feedback,
    });
    if (feedback === 'bad' && chatContent?.feedback !== 'bad') {
      setShowFeedbackForm(true);
    }
  };

  const handleFeedbackFormSubmit = async (
    reasons: string[],
    detailedFeedback: string
  ) => {
    await sendFeedback({
      createdDate: props.chatContent!.createdDate!,
      feedback: 'bad',
      reasons: reasons,
      detailedFeedback: detailedFeedback,
    });
    setShowFeedbackForm(false);
    setShowThankYouMessage(true);
    setTimeout(() => {
      setShowThankYouMessage(false);
    }, 3000);
  };

  const handleFeedbackFormCancel = () => {
    setShowFeedbackForm(false);
  };

  const toggleOpenTrace = (e: React.MouseEvent<HTMLElement, MouseEvent>) => {
    e.preventDefault();
    setIsOpenTrace(!isOpenTrace);
  };

  return (
    <div
      className={`flex justify-center ${
        chatContent?.role === 'assistant' || chatContent?.role === 'system'
          ? 'bg-gray-100/70'
          : ''
      }`}>
      <div
        className={`${
          props.className ?? ''
        } flex w-full flex-col justify-between p-3 md:w-11/12 lg:w-5/6 xl:w-4/6`}>
        <div className="flex w-full">
          {chatContent?.role === 'user' && (
            <div className="bg-aws-sky h-min rounded p-2 text-xl text-white">
              <PiUserFill />
            </div>
          )}
          {chatContent?.role === 'assistant' && (
            <div className="bg-aws-ml h-min rounded p-1">
              <BedrockIcon className="size-7 fill-white" />
            </div>
          )}
          {chatContent?.role === 'system' && (
            <div className="bg-aws-sky h-min rounded p-2 text-xl text-white">
              <PiChalkboardTeacher />
            </div>
          )}

          <div className="ml-5 w-full pr-8 lg:pr-14">
            {chatContent?.trace && showSteps && (
              <div className="mb-2 rounded-lg border px-3 py-2">
                <details className="cursor-pointer" open={isOpenTrace}>
                  <summary className="text-sm" onClick={toggleOpenTrace}>
                    <div className="inline-flex max-w-full items-center gap-2 align-middle">
                      <span className="font-semibold">
                        {stepCount > 0
                          ? t('trace_step.summary', { count: stepCount })
                          : // Only the tools were got ready so far
                            t('trace_step.prepare_tools')}
                      </span>
                      {props.loading && !answering && (
                        <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-0.5 text-xs text-orange-800">
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 animate-spin rounded-full border-2 border-orange-600 border-t-transparent"
                          />
                          <span className="truncate">
                            {latestTraceLine(t, traceItems)}
                          </span>
                        </span>
                      )}
                    </div>
                  </summary>
                  <TraceSteps
                    prefix={`${props.idx}-trace`}
                    items={traceItems}
                    loading={props.loading}
                    answering={answering}
                  />
                </details>
              </div>
            )}

            {chatContent?.trace && !showSteps && (
              <div className="mb-2 rounded border p-2">
                <details className="cursor-pointer" open={isOpenTrace}>
                  <summary className="text-sm" onClick={toggleOpenTrace}>
                    <div className="inline-flex gap-1">
                      {t('common.trace')}
                      {props.loading && (
                        <div className="border-aws-sky size-5 animate-spin rounded-full border-4 border-t-transparent"></div>
                      )}
                    </div>
                  </summary>
                  <Markdown
                    prefix={`${props.idx}-trace`}
                    generating={props.loading}>
                    {chatContent.trace}
                  </Markdown>
                </details>

                {!isOpenTrace &&
                  props.loading &&
                  !chatContent?.content &&
                  chatContent?.traceInlineMessage && (
                    <Markdown
                      className="mt-2"
                      prefix={`${props.idx}-last-trace`}
                      generating>
                      {chatContent.traceInlineMessage}
                    </Markdown>
                  )}
              </div>
            )}

            {chatContent?.extraData && chatContent.extraData.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {chatContent.extraData.map((data, idx) => {
                  if (data.type === 'image') {
                    return (
                      <ZoomUpImage
                        key={idx}
                        src={signedUrls[idx]}
                        size="m"
                        loading={!signedUrls[idx]}
                      />
                    );
                  } else if (data.type === 'file') {
                    return (
                      <FileCard
                        key={idx}
                        filename={data.name}
                        url={signedUrls[idx]}
                        loading={!signedUrls[idx]}
                        size="m"
                      />
                    );
                  } else if (data.type === 'video') {
                    return (
                      <ZoomUpVideo key={idx} src={signedUrls[idx]} size="m" />
                    );
                  }
                })}
              </div>
            )}
            {chatContent?.role === 'user' && (
              <>
                {editing ? (
                  <Textarea value={editingPrompt} onChange={setEditingPrompt} />
                ) : (
                  <div className="whitespace-pre-wrap">{typingTextOutput}</div>
                )}
              </>
            )}
            {chatContent?.role === 'assistant' && (
              <Markdown
                prefix={`${props.idx}`}
                generating={
                  props.loading ||
                  typingTextOutput !== (chatContent?.content ?? '')
                }>
                {typingTextOutput +
                  `${
                    props.loading && (chatContent?.content ?? '') !== ''
                      ? '▍'
                      : ''
                  }`}
              </Markdown>
            )}
            {chatContent?.role === 'system' && (
              <div className="whitespace-pre-wrap">{typingTextOutput}</div>
            )}
            {props.loading && (chatContent?.content ?? '') === '' && (
              /* eslint-disable-next-line @shopify/jsx-no-hardcoded-content */
              <div className="animate-pulse">▍</div>
            )}

            {chatContent?.role === 'assistant' && (
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                <div className="text-right text-xs text-gray-400 lg:mb-0">
                  {/* The Agent Builder agent that answered */}
                  {chatContent?.agentName && (
                    <span
                      className="mr-2 font-medium text-gray-600"
                      data-testid="answered-by">
                      {chatContent.agentName}
                    </span>
                  )}
                  {chatContent?.llmType}
                </div>
                {chatContent?.metadata && (
                  <div className="flex items-center gap-1 text-xs text-gray-400">
                    <PiArrowUp title="Input tokens" />
                    {chatContent.metadata.usage.inputTokens}
                    <PiArrowDown title="Output tokens" />
                    {chatContent.metadata.usage.outputTokens}
                    {chatContent.metadata.usage.cacheWriteInputTokens ? (
                      <>
                        <PiCloudArrowUp title="Cache write input tokens" />
                        {chatContent.metadata.usage.cacheWriteInputTokens}
                      </>
                    ) : null}
                    {chatContent.metadata.usage.cacheReadInputTokens ? (
                      <>
                        <PiCloudArrowDown title="Cache read input tokens" />
                        {chatContent.metadata.usage.cacheReadInputTokens}
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-1 flex items-start justify-end pr-8 lg:pr-14">
          {sentAt && chatContent?.role !== 'system' && (
            <time
              dateTime={sentAt.iso}
              title={sentAt.full}
              className="mr-1 self-center text-xs text-gray-400">
              {sentAt.relative}
            </time>
          )}
          <div className="flex items-start print:hidden">
            {chatContent?.role === 'system' && !props.hideSaveSystemContext && (
              <ButtonIcon
                className="text-gray-400"
                onClick={() => {
                  props.setSaveSystemContext?.(chatContent?.content || '');
                  props.setShowSystemContextModal?.(true);
                }}>
                <PiFloppyDisk />
              </ButtonIcon>
            )}
            {chatContent?.role === 'user' && props.editable && (
              <>
                {editing ? (
                  <>
                    <ButtonIcon
                      onClick={() => {
                        setEditing(false);
                      }}>
                      <PiX className="text-red-500" />
                    </ButtonIcon>
                    <ButtonIcon
                      onClick={() => {
                        if (props.onCommitEdit) {
                          setEditing(false);
                          props.onCommitEdit(editingPrompt);
                        }
                      }}>
                      <PiCheck className="text-green-500" />
                    </ButtonIcon>
                  </>
                ) : (
                  <ButtonIcon
                    onClick={() => {
                      setEditingPrompt(chatContent?.content ?? '');
                      setEditing(true);
                    }}>
                    <PiNotePencil className="text-gray-400" />
                  </ButtonIcon>
                )}
              </>
            )}
            {chatContent?.role === 'assistant' &&
              !props.loading &&
              !props.hideFeedback && (
                <>
                  {props.allowRetry && (
                    <ButtonIcon
                      className="mr-0.5 text-gray-400"
                      onClick={() => props.retryGeneration?.()}>
                      <PiArrowClockwise />
                    </ButtonIcon>
                  )}
                  <ButtonCopy
                    className="mr-0.5 text-gray-400"
                    text={chatContent?.content || ''}
                  />
                  {chatContent && (
                    <>
                      <ButtonFeedback
                        className="mx-0.5"
                        feedback="good"
                        message={chatContent}
                        disabled={disabled}
                        onClick={() => {
                          handleFeedbackClick('good');
                        }}
                      />
                      <ButtonFeedback
                        className="ml-0.5"
                        feedback="bad"
                        message={chatContent}
                        disabled={disabled}
                        onClick={() => handleFeedbackClick('bad')}
                      />
                    </>
                  )}
                </>
              )}
          </div>
        </div>
        <div>
          {showFeedbackForm && (
            <FeedbackForm
              onSubmit={handleFeedbackFormSubmit}
              onCancel={handleFeedbackFormCancel}
            />
          )}
          {showThankYouMessage && (
            <div className="mt-2 rounded-md bg-green-100 p-2 text-center text-green-700">
              {t('common.feedback_received')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/** Files in a shared chat are signed through the share. */
const ChatMessage: React.FC<Props> = (props) => {
  const { pathname } = useLocation();
  const fileScope = useMemo<FileScope | undefined>(() => {
    const shareId = /^\/share\/([^/]+)/.exec(pathname)?.[1];
    return shareId ? { shareId } : undefined;
  }, [pathname]);

  return (
    <FileScopeContext.Provider value={fileScope}>
      <ChatMessageContent {...props} />
    </FileScopeContext.Provider>
  );
};

export default ChatMessage;
