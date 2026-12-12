import { produce } from 'immer';
import { create } from 'zustand';
import { toast } from 'sonner';
import i18next from 'i18next';
import {
  StreamingChunk,
  StreamingErrorCode,
  ShownMessage,
  RecordedMessage,
  UnrecordedMessage,
  ToBeRecordedMessage,
  Chat,
  Role,
  UploadedFileType,
  ExtraData,
  Model,
  UpdateFeedbackRequest,
  ListChatsResponse,
  AdditionalModelRequestFields,
  Metadata,
  Compaction,
} from 'generative-ai-use-cases';
import { useEffect, useMemo } from 'react';
import { v4 as uuid } from 'uuid';
import useChatApi from './useChatApi';
import useChatList from './useChatList';
import { SWRInfiniteKeyedMutator } from 'swr/infinite';
import { getPrompter } from '../prompts';
import { findModelByModelId } from './useModel';
import useFileApi from './useFileApi';
import { initialSystemContext } from './useChatPreferences';
import { withContinueRequest } from '../utils/continueOutput';
import { applyCompaction } from '@generative-ai-use-cases/common';

type GenerationMode = 'normal' | 'continue' | 'retry' | 'edit';

const useChatState = create<{
  chats: {
    [id: string]: {
      chat?: Chat;
      messages: ShownMessage[];
      stopReason: string;
      forcedStop: boolean;
    };
  };
  modelIds: {
    [id: string]: string;
  };
  loading: {
    [id: string]: boolean;
  };
  writing: {
    [id: string]: boolean;
  };
  base64Cache: { [key: string]: string };
  getModelId: (id: string) => string;
  setModelId: (id: string, newModelId: string) => void;
  setLoading: (id: string, newLoading: boolean) => void;
  setWriting: (id: string, newWriting: boolean) => void;
  init: (id: string) => void;
  clear: (id: string) => void;
  restore: (id: string, messages: RecordedMessage[], chat: Chat) => void;
  updateSystemContext: (id: string, systemContext: string) => void;
  getCurrentSystemContext: (id: string) => string;
  pushMessage: (id: string, role: Role, content: string) => void;
  popMessage: (id: string) => ShownMessage | undefined;
  post: (
    id: string,
    content: string,
    mutateListChat: SWRInfiniteKeyedMutator<ListChatsResponse[]>,
    ignoreHistory: boolean,
    preProcessInput: ((message: ShownMessage[]) => ShownMessage[]) | undefined,
    postProcessOutput: ((message: string) => string) | undefined,
    sessionId: string | undefined,
    uploadedFiles: UploadedFileType[] | undefined,
    extraData: ExtraData[] | undefined,
    overrideModelType: Model['type'] | undefined,
    setSessionId: (sessionId: string) => void,
    base64Cache: Record<string, string> | undefined,
    overrideModelParameters: AdditionalModelRequestFields | undefined
  ) => Promise<boolean | undefined>;
  edit: (
    id: string,
    content: string,
    mutateListChat: SWRInfiniteKeyedMutator<ListChatsResponse[]>,
    ignoreHistory: boolean,
    preProcessInput: ((message: ShownMessage[]) => ShownMessage[]) | undefined,
    postProcessOutput: ((message: string) => string) | undefined,
    sessionId: string | undefined,
    uploadedFiles: UploadedFileType[] | undefined,
    extraData: ExtraData[] | undefined,
    overrideModelType: Model['type'] | undefined,
    setSessionId: (sessionId: string) => void,
    base64Cache: Record<string, string> | undefined,
    overrideModelParameters: AdditionalModelRequestFields | undefined
  ) => void;
  continueGeneration: (
    generationMode: GenerationMode,
    id: string,
    mutateListChat: SWRInfiniteKeyedMutator<ListChatsResponse[]>,
    ignoreHistory: boolean,
    preProcessInput: ((message: ShownMessage[]) => ShownMessage[]) | undefined,
    postProcessOutput: ((message: string) => string) | undefined,
    sessionId: string | undefined,
    uploadedFiles: UploadedFileType[] | undefined,
    extraData: ExtraData[] | undefined,
    overrideModelType: Model['type'] | undefined,
    setSessionId: (sessionId: string) => void,
    base64Cache: Record<string, string> | undefined,
    overrideModelParameters: AdditionalModelRequestFields | undefined
  ) => void;
  retryGeneration: (
    generationMode: GenerationMode,
    id: string,
    mutateListChat: SWRInfiniteKeyedMutator<ListChatsResponse[]>,
    ignoreHistory: boolean,
    preProcessInput: ((message: ShownMessage[]) => ShownMessage[]) | undefined,
    postProcessOutput: ((message: string) => string) | undefined,
    sessionId: string | undefined,
    uploadedFiles: UploadedFileType[] | undefined,
    extraData: ExtraData[] | undefined,
    overrideModelType: Model['type'] | undefined,
    setSessionId: (sessionId: string) => void,
    base64Cache: Record<string, string> | undefined,
    overrideModelParameters: AdditionalModelRequestFields | undefined
  ) => void;
  sendFeedback: (
    id: string,
    feedbackData: UpdateFeedbackRequest
  ) => Promise<void>;
  getStopReason: (id: string) => string;
  setForcedStop: (id: string, flag: boolean) => void;
  createChatIfNotExist: (id: string) => Promise<string>;
  addChunkToAssistantMessage: (
    id: string,
    chunk: string,
    trace?: string,
    model?: Model,
    metadata?: Metadata
  ) => void;
  moveAssistantTextToTrace: (id: string, text: string, trace: string) => void;
  addMessageIdsToUnrecordedMessages: (id: string) => ToBeRecordedMessage[];
  replaceMessages: (id: string, messages: RecordedMessage[]) => void;
  setPredictedTitle: (id: string) => Promise<void>;
}>((set, get) => {
  const {
    createChat,
    createMessages,
    updateFeedback,
    predictStream,
    predictTitle,
  } = useChatApi();
  const { getS3Uri, isUserFileUrl } = useFileApi();

  const getModelId = (id: string) => {
    return get().modelIds[id] || '';
  };

  const setModelId = (id: string, newModelId: string) => {
    set((state) => {
      return {
        modelIds: {
          ...state.modelIds,
          [id]: newModelId,
        },
      };
    });
  };

  const setLoading = (id: string, newLoading: boolean) => {
    set((state) => {
      return {
        loading: {
          ...state.loading,
          [id]: newLoading,
        },
      };
    });
  };

  const setWriting = (id: string, newWriting: boolean) => {
    set((state) => {
      return {
        writing: {
          ...state.loading,
          [id]: newWriting,
        },
      };
    });
  };

  const initChat = (id: string, messages: UnrecordedMessage[], chat?: Chat) => {
    set((state) => {
      return {
        chats: produce(state.chats, (draft) => {
          draft[id] = {
            chat,
            messages,
            stopReason: '',
            forcedStop: false,
          };
        }),
        base64Cache: {},
      };
    });
  };

  const initChatWithSystemContext = (id: string) => {
    const prompter = getPrompter(getModelId(id));
    const systemContext = initialSystemContext(id, prompter.systemContext(id));

    initChat(id, [{ role: 'system', content: systemContext }], undefined);
  };

  const setTitle = (id: string, title: string) => {
    set((state) => {
      return {
        chats: produce(state.chats, (draft) => {
          if (draft[id].chat) {
            draft[id].chat!.title = title;
          }
        }),
      };
    });
  };

  const setPredictedTitle = async (id: string) => {
    try {
      const currentTitle = get().chats[id].chat?.title;
      if (currentTitle && currentTitle.length > 0) return;

      // If the title is an empty string, predict the title and set it
      const modelId = getModelId(id);
      const model = findModelByModelId(modelId)!;
      const prompter = getPrompter(modelId);

      // Derive usecase from the id (pathname) so it gets persisted with the title
      const chat = { ...get().chats[id].chat! };
      if (!chat.usecase) {
        const match = id.match(/([^/]+)/);
        chat.usecase = match ? '/' + match[1] : id;
      }

      const title = await predictTitle({
        model,
        chat,
        prompt: prompter.setTitlePrompt({
          messages: omitUnusedMessageProperties(get().chats[id].messages),
        }),
        id: '/title',
      });
      setTitle(id, title);
    } catch (e) {
      console.error('setPredictedTitle failed:', e);
    }
  };

  const createChatIfNotExist = async (id: string): Promise<string> => {
    const chat = get().chats[id].chat;

    if (chat) {
      return chat.chatId;
    }

    const { chat: newChat } = await createChat();

    set((state) => {
      const newChats = produce(state.chats, (draft) => {
        draft[id].chat = newChat;
      });

      return {
        chats: newChats,
      };
    });

    return newChat.chatId;
  };

  const addMessageIdsToUnrecordedMessages = (
    id: string
  ): ToBeRecordedMessage[] => {
    const toBeRecordedMessages: ToBeRecordedMessage[] = [];

    set((state) => {
      const newChats = produce(state.chats, (draft) => {
        for (const m of draft[id].messages) {
          if (!m.messageId) {
            m.messageId = uuid();
            const match = id.match(/([^/]+)/);
            if (match) {
              m.usecase = '/' + match[1];
            } else {
              m.usecase = id;
            }
            // If the reference is cut off, an error will occur, so clone it
            toBeRecordedMessages.push(
              JSON.parse(JSON.stringify(m)) as ToBeRecordedMessage
            );
          }
        }
      });

      return {
        chats: newChats,
      };
    });

    return toBeRecordedMessages;
  };

  const replaceMessages = (id: string, messages: RecordedMessage[]) => {
    set((state) => {
      const newChats = produce(state.chats, (draft) => {
        for (const m of messages) {
          const idx = draft[id].messages
            .map((_m: ShownMessage) => _m.messageId)
            .indexOf(m.messageId);

          if (idx >= 0) {
            draft[id].messages[idx] = m;
          }
        }
      });

      return {
        chats: newChats,
      };
    });
  };

  const formatMessageProperties = (
    messages: ShownMessage[],
    uploadedFiles?: UploadedFileType[],
    extraData?: ExtraData[],
    base64Cache?: Record<string, string>
  ): UnrecordedMessage[] => {
    return messages.map((m) => {
      // Convert extraData to the format for LLM inference
      const convertedFiles: ExtraData[] | undefined = m.extraData
        ?.flatMap((data): ExtraData => {
          if (data.type === 'video') {
            // Send S3 location for video
            // Convert https://  format S3 URL to s3:// format S3 URI
            const s3Uri = getS3Uri(data.source.data ?? '');
            return {
              type: data.type,
              name: data.name,
              source: {
                type: 's3',
                mediaType: data.source.mediaType,
                data: s3Uri,
              },
            };
          } else if (
            (data.type === 'image' || data.type === 'file') &&
            data.source.type === 's3'
          ) {
            // Send the S3 URL of images and documents as it is. The Lambda
            // function reads them from S3, so the request stays small however
            // many files the conversation has (#1334, #1348).
            // Files saved outside the per-user layout (`users/...`, before it
            // was introduced) cannot be read, so they are left out as before
            // instead of failing the whole message.
            return isUserFileUrl(data.source.data)
              ? data
              : { ...data, source: { ...data.source, data: '' } };
          } else {
            // Otherwise send base64 encoded data
            // When predicting, the information such as "data:image/png..." is not needed, so delete it
            const base64EncodedData =
              uploadedFiles
                ?.find(
                  (uploadedFile) => uploadedFile.s3Url === data.source.data
                )
                ?.base64EncodedData?.replace(/^data:(.*,)?/, '') ??
              base64Cache?.[data.source.data]?.replace(/^data:(.*,)?/, '');

            // Set the base64 encoded image information
            return {
              type: data.type,
              name: data.name,
              source: {
                type: 'base64',
                mediaType: data.source.mediaType,
                data: base64EncodedData ?? '',
              },
            };
          }
        })
        .filter((data) => {
          if (!data.source.data) {
            return false;
          }
          return true;
        });
      return {
        role: m.role,
        content: m.content,
        extraData: [...(convertedFiles ?? []), ...(extraData ?? [])],
      };
    });
  };

  const omitUnusedMessageProperties = (
    messages: ShownMessage[]
  ): UnrecordedMessage[] => {
    return messages.map((m) => {
      return {
        role: m.role,
        content: m.content,
      };
    });
  };

  const isExactlyCodeBlock = (text: string): boolean => {
    return /^```\s*(\w*)\s*\n([\s\S]*?)\n```\s*$/.test(text);
  };

  // An agent's text that turned out to be a note before a tool call: it
  // leaves the end of the answer and goes to the trace, ahead of `trace`
  const moveAssistantTextToTrace = (
    id: string,
    text: string,
    trace: string
  ) => {
    set((state) => ({
      chats: produce(state.chats, (draft) => {
        const message = draft[id].messages[draft[id].messages.length - 1];
        if (!message || message.role !== 'assistant') return;
        // Only what is still at the end of the answer is moved
        const note = message.content.endsWith(text) ? text.trim() : '';
        if (note) {
          message.content = message.content.slice(0, -text.length);
        }
        message.trace =
          (message.trace || '') + (note ? `${note}\n` : '') + trace;
      }),
    }));
  };

  const addChunkToAssistantMessage = (
    id: string,
    chunk: string,
    trace?: string,
    model?: Model,
    metadata?: Metadata
  ) => {
    set((state) => {
      const newChats = produce(state.chats, (draft) => {
        const oldAssistantMessage = draft[id].messages.pop()!;

        // If the received trace is a code block, do not display it as an inline message
        let traceInlineMessage: string | undefined = undefined;
        if (trace && !isExactlyCodeBlock(trace.trim())) {
          traceInlineMessage = trace.trim();
        }

        // Keep the newest request on its own before adding up below. The
        // context gauge needs what the next request starts from, not the sum.
        if (metadata) {
          metadata.latestUsage = { ...metadata.usage };
        }

        // If new metadata came when old metadata exist, add up numbers
        if (metadata && oldAssistantMessage.metadata) {
          metadata.usage.inputTokens +=
            oldAssistantMessage.metadata.usage.inputTokens || 0;
          metadata.usage.outputTokens +=
            oldAssistantMessage.metadata.usage.outputTokens || 0;
          metadata.usage.totalTokens +=
            oldAssistantMessage.metadata.usage.totalTokens || 0;
          metadata.usage.cacheReadInputTokens =
            (metadata.usage.cacheReadInputTokens || 0) +
            (oldAssistantMessage.metadata.usage.cacheReadInputTokens || 0);
          metadata.usage.cacheWriteInputTokens =
            (metadata.usage.cacheWriteInputTokens || 0) +
            (oldAssistantMessage.metadata.usage.cacheWriteInputTokens || 0);
        }

        const newAssistantMessage: ShownMessage = {
          ...oldAssistantMessage,
          role: 'assistant',
          // When a new model is added, the default prompter is Claude's, so the output may be enclosed in <output></output>
          // The following processing is for that, so delete the <output></output> xml tags
          content: (oldAssistantMessage.content + chunk).replace(
            /(<output>|<\/output>)/g,
            ''
          ),
          trace: (oldAssistantMessage.trace || '') + (trace || ''),
          llmType: model?.modelId || oldAssistantMessage.llmType,
          metadata: metadata || oldAssistantMessage.metadata,
          traceInlineMessage:
            traceInlineMessage ?? oldAssistantMessage.traceInlineMessage,
        };
        draft[id].messages.push(newAssistantMessage);
      });
      return {
        chats: newChats,
      };
    });
  };

  const updateStopReason = (id: string, stopReason: string) => {
    set((state) => {
      return {
        chats: produce(state.chats, (draft) => {
          draft[id].stopReason = stopReason;
        }),
      };
    });
  };

  const getStopReason = (id: string) => {
    const chat = get().chats[id];
    if (chat) {
      return chat.stopReason;
    }
    return '';
  };

  const setForcedStop = (id: string, flag: boolean) => {
    set((state) => {
      return {
        chats: produce(state.chats, (draft) => {
          draft[id].forcedStop = flag;
        }),
      };
    });
  };

  const popMessage = (id: string): ShownMessage | undefined => {
    let ret: ShownMessage | undefined;
    set((state) => {
      ret = state.chats[id].messages[state.chats[id].messages.length - 1];
      return {
        chats: produce(state.chats, (draft) => {
          draft[id].messages.pop();
        }),
      };
    });
    return ret;
  };

  const generateMessage = async (
    generationMode: GenerationMode,
    id: string,
    mutateListChat: SWRInfiniteKeyedMutator<ListChatsResponse[]>,
    ignoreHistory: boolean,
    preProcessInput:
      | ((message: ShownMessage[]) => ShownMessage[])
      | undefined = undefined,
    postProcessOutput: ((message: string) => string) | undefined = undefined,
    sessionId: string | undefined = undefined,
    uploadedFiles: UploadedFileType[] | undefined = undefined,
    extraData: ExtraData[] | undefined = undefined,
    overrideModelType: Model['type'] | undefined = undefined,
    setSessionId: (sessionId: string) => void = () => {},
    base64Cache: Record<string, string> | undefined = undefined,
    overrideModelParameters:
      | AdditionalModelRequestFields
      | undefined = undefined
  ) => {
    const modelId = get().modelIds[id];

    if (!modelId) {
      console.error('modelId is not set');
      return;
    }

    const model = findModelByModelId(modelId);

    if (!model) {
      console.error(`model not found for ${modelId}`);
      return;
    }

    if (overrideModelType) {
      model.type = overrideModelType;
    }

    if (overrideModelParameters) {
      model.modelParameters = overrideModelParameters;
    }

    // For Agent
    if (sessionId) {
      model.sessionId = sessionId;
    }

    setLoading(id, true);

    // Reset the stop reason
    updateStopReason(id, '');

    let lastErrorCode: StreamingErrorCode | undefined;
    // Save original assistant message before retry reset for error recovery (deep copy to avoid Immer frozen state issues)
    let savedAssistantMessage: ShownMessage | undefined;

    try {
      const chatMessages = get().chats[id].messages;

      // The second argument of slice
      // - In the case of continuing to output, undefined (to the end)
      // - Otherwise, -1 (Assistant's message is cut)
      const sliceEndIndex = generationMode === 'continue' ? undefined : -1;

      // The last message is an assistant's message, so exclude it
      // If ignoreHistory is set, only the last conversation is reflected (cost reduction)
      let inputMessages = ignoreHistory
        ? [chatMessages[0], ...chatMessages.slice(-2, sliceEndIndex)]
        : chatMessages.slice(0, sliceEndIndex);

      // A conversation that once was too long for the model is sent from the
      // latest summary on, rather than in full (#1688)
      const appliedCompaction = ignoreHistory
        ? undefined
        : [...chatMessages].reverse().find((m) => m.compaction)?.compaction;
      inputMessages = applyCompaction(inputMessages, appliedCompaction);
      let compaction: Compaction | undefined;

      // In the case of continuing to output, ask for the rest in a user
      // message instead of prefilling the assistant's message, which newer
      // models reject. The output is still appended to the cut-off message.
      if (generationMode === 'continue') {
        inputMessages = withContinueRequest(inputMessages);
      }

      // In the case of retrying, set the last assistant's message to blank
      if (generationMode === 'retry') {
        const messages = get().chats[id].messages;
        savedAssistantMessage = structuredClone(messages[messages.length - 1]);
        set((state) => {
          const newChats = produce(state.chats, (draft) => {
            const oldAssistantMessage = draft[id].messages.pop()!;
            const newAssistantMessage: UnrecordedMessage = {
              ...oldAssistantMessage,
              content: ' ', // If it is empty, re-rendering is not performed, so blank
              trace: '',
              extraData: [],
            };
            draft[id].messages.push(newAssistantMessage);
          });
          return {
            chats: newChats,
          };
        });
      }

      // Preprocessing of messages (example: deletion of footnote from log)
      if (preProcessInput) {
        inputMessages = preProcessInput(inputMessages);
      }

      // Request to LLM
      const formattedMessages = formatMessageProperties(
        inputMessages,
        uploadedFiles,
        extraData,
        base64Cache
      );

      const stream = predictStream(
        {
          model: model,
          messages: formattedMessages,
          id: id,
        },
        false
      );

      const splitByNewlineBinary = (data: Uint8Array): Uint8Array[] => {
        const newline = 0x0a; // '\n'
        const result: Uint8Array[] = [];

        let start = 0;

        for (let i = 0; i <= data.length; i++) {
          if (i === data.length || data[i] === newline) {
            result.push(data.slice(start, i));
            start = i + 1;
          }
        }

        return result;
      };

      // Update the assistant's message
      let tmpChunk = '';
      let tmpBuffer: Uint8Array = new Uint8Array([]);

      for await (const chunk of stream) {
        if (get().chats[id].forcedStop) {
          updateStopReason(id, 'forcedStop');
          setForcedStop(id, false);
          break;
        }

        if (!get().writing[id]) {
          setWriting(id, true);
        }

        const chunks = splitByNewlineBinary(chunk as Uint8Array);

        for (const c of chunks) {
          if (c && c.length > 0) {
            let payload: StreamingChunk;

            try {
              if (tmpBuffer.length === 0) {
                payload = JSON.parse(
                  new TextDecoder('utf-8').decode(c)
                ) as StreamingChunk;
              } else {
                payload = JSON.parse(
                  new TextDecoder('utf-8').decode(
                    new Uint8Array([...tmpBuffer, ...c])
                  )
                ) as StreamingChunk;
                tmpBuffer = new Uint8Array([]);
              }
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
            } catch (e: any) {
              console.warn(e);
              tmpBuffer = new Uint8Array([...tmpBuffer, ...c]);
              continue;
            }

            if (payload.text.length > 0) {
              tmpChunk += payload.text;
            }

            if (payload.stopReason && payload.stopReason.length > 0) {
              updateStopReason(id, payload.stopReason);
            }

            // The server summarized older messages to make the request fit;
            // its count is within what was sent
            if (payload.compaction) {
              compaction = {
                summary: payload.compaction.summary,
                count:
                  (appliedCompaction?.count ?? 0) + payload.compaction.count,
              };
            }

            if (payload.errorCode) {
              lastErrorCode = payload.errorCode;
            }

            // Trace
            if (payload.trace) {
              addChunkToAssistantMessage(id, '', payload.trace, model);
            }

            // Metadata
            if (payload.metadata) {
              addChunkToAssistantMessage(
                id,
                '',
                undefined,
                model,
                payload.metadata
              );
            }

            // SessionId
            if (payload.sessionId) {
              setSessionId(payload.sessionId);
            }
          }
        }

        // Process chunks of 10 characters or more
        // If not buffered, the following error occurs
        // Maximum update depth exceeded
        if (tmpChunk.length >= 10) {
          addChunkToAssistantMessage(id, tmpChunk, undefined, model);
          tmpChunk = '';
        }
      }

      // If there is a string left in tmpChunk, process it
      if (tmpChunk.length > 0) {
        addChunkToAssistantMessage(id, tmpChunk, undefined, model);
      }

      setWriting(id, false);

      // Postprocessing of messages (example: addition of footnote)
      if (postProcessOutput) {
        set((state) => {
          const newChats = produce(state.chats, (draft) => {
            const oldAssistantMessage = draft[id].messages.pop()!;
            const newAssistantMessage: UnrecordedMessage = {
              ...oldAssistantMessage,
              role: 'assistant',
              content: postProcessOutput(oldAssistantMessage.content),
              trace: oldAssistantMessage.trace,
              llmType: model?.modelId,
              metadata: oldAssistantMessage.metadata,
            };
            draft[id].messages.push(newAssistantMessage);
          });
          return {
            chats: newChats,
          };
        });
      }

      // If Bedrock returned an error via streaming, throw to handle in catch block
      const currentStopReason = getStopReason(id);
      if (currentStopReason === 'error') {
        throw new Error(lastErrorCode || 'UNKNOWN_ERROR');
      }

      // Keep the summary with this answer, so later messages start from it
      if (compaction) {
        set((state) => ({
          chats: produce(state.chats, (draft) => {
            draft[id].messages[draft[id].messages.length - 1].compaction =
              compaction;
          }),
        }));
      }

      const chatId = await createChatIfNotExist(id);

      setPredictedTitle(id).then(() => {
        mutateListChat();
      });

      const toBeRecordedMessages = addMessageIdsToUnrecordedMessages(id);

      // In the case of editting, update the last user's message
      if (generationMode === 'edit') {
        const lastUserMessage: ShownMessage =
          get().chats[id].messages[get().chats[id].messages.length - 2];
        const updatedUserMessage: ToBeRecordedMessage = {
          createdDate: lastUserMessage.createdDate!,
          messageId: lastUserMessage.messageId!,
          usecase: lastUserMessage.usecase!,
          ...lastUserMessage,
        };
        toBeRecordedMessages.push(updatedUserMessage);
      }

      // In the case of continuing to output, retrying, or editing, update the last assistant's message
      if (
        generationMode === 'continue' ||
        generationMode === 'retry' ||
        generationMode == 'edit'
      ) {
        const lastAssistantMessage: ShownMessage =
          get().chats[id].messages[get().chats[id].messages.length - 1];
        const updatedAssistantMessage: ToBeRecordedMessage = {
          createdDate: lastAssistantMessage.createdDate!,
          messageId: lastAssistantMessage.messageId!,
          usecase: lastAssistantMessage.usecase!,
          ...lastAssistantMessage,
        };
        toBeRecordedMessages.push(updatedAssistantMessage);
      }

      const { messages } = await createMessages(chatId, {
        messages: toBeRecordedMessages,
      });

      replaceMessages(id, messages);

      // The server stamped updatedDate. Move the chat up in the cached history
      // right away, then refetch: the refetch started by setPredictedTitle
      // above was sent before the save and may still return the old date.
      mutateListChat(
        (pages) =>
          pages &&
          produce(pages, (draft) => {
            for (const page of draft) {
              const chat = page.data.find((c) => c.chatId === chatId);
              if (chat) {
                chat.updatedDate = `${Date.now()}`;
                break;
              }
            }
          }),
        { revalidate: true }
      );
      return true;
    } catch (e) {
      console.error(e);
      setWriting(id, false);

      // Mode-specific error recovery
      if (generationMode === 'normal') {
        // normal: Remove user + assistant messages added by post() to restore pre-send state
        popMessage(id); // assistant
        popMessage(id); // user
      } else if (generationMode === 'retry' && savedAssistantMessage) {
        // retry: Restore the original assistant message that was reset to blank
        set((state) => ({
          chats: produce(state.chats, (draft) => {
            draft[id].messages.pop();
            draft[id].messages.push(savedAssistantMessage!);
          }),
        }));
      }
      // edit/continue: Don't modify messages
      // - The conversation is already saved in DDB, so it can be restored by reloading
      // - The user can also retry

      // Detect Lambda payload too large error
      const isPayloadTooLarge =
        e instanceof Error && e.name === 'PayloadTooLargeError';

      // Show localized error message via toast
      const errorCode = isPayloadTooLarge
        ? 'PAYLOAD_TOO_LARGE'
        : lastErrorCode || (e instanceof Error ? e.message : '');
      const i18nKey = `error.streamingError.${errorCode}`;
      const fallbackKey = 'error.streamingError.UNKNOWN_ERROR';

      const message = i18next.exists(i18nKey)
        ? i18next.t(i18nKey)
        : i18next.t(fallbackKey);

      toast.error(message);
      return false;
    } finally {
      setLoading(id, false);
    }
  };

  return {
    chats: {},
    modelIds: {},
    loading: {},
    writing: {},
    base64Cache: {},
    getModelId,
    setModelId,
    setLoading,
    setWriting,
    init: (id: string) => {
      if (!get().chats[id]) {
        initChatWithSystemContext(id);
      }
    },
    clear: (id: string) => {
      initChatWithSystemContext(id);
    },
    restore: (id: string, messages: RecordedMessage[], chat: Chat) => {
      for (const [key, value] of Object.entries(get().chats)) {
        if (value.chat?.chatId === chat.chatId) {
          initChatWithSystemContext(key);
        }
      }

      initChat(id, messages, chat);
    },
    updateSystemContext: (id: string, systemContext: string) => {
      set((state) => {
        return {
          chats: produce(state.chats, (draft) => {
            const idx = draft[id].messages.findIndex(
              (m) => m.role === 'system'
            );
            if (idx > -1) {
              draft[id].messages[idx].content = systemContext;
            }
          }),
        };
      });
    },
    getCurrentSystemContext: (id: string) => {
      const chat = get().chats[id];

      if (chat) {
        const systemMessage = chat.messages.filter(
          (message) => message.role === 'system'
        )[0];

        if (systemMessage) {
          return systemMessage.content;
        }
      }

      return '';
    },
    pushMessage: (id: string, role: Role, content: string) => {
      set((state) => {
        return {
          chats: produce(state.chats, (draft) => {
            draft[id].messages.push({
              role,
              content,
            });
          }),
        };
      });
    },
    popMessage,
    post: async (
      id: string,
      content: string,
      mutateListChat,
      ignoreHistory: boolean,
      preProcessInput:
        | ((message: ShownMessage[]) => ShownMessage[])
        | undefined = undefined,
      postProcessOutput: ((message: string) => string) | undefined = undefined,
      sessionId: string | undefined = undefined,
      uploadedFiles: UploadedFileType[] | undefined = undefined,
      extraData: ExtraData[] | undefined = undefined,
      overrideModelType: Model['type'] | undefined = undefined,
      setSessionId: (sessionId: string) => void = () => {},
      base64Cache: Record<string, string> | undefined = undefined,
      overrideModelParameters:
        | AdditionalModelRequestFields
        | undefined = undefined
    ) => {
      const unrecordedUserMessage: UnrecordedMessage = {
        role: 'user',
        content,
        // Set extraData in the format to be saved in DDB
        extraData: [
          ...(uploadedFiles?.map(
            (uploadedFile) =>
              ({
                type: uploadedFile.type,
                name: uploadedFile.name,
                source: {
                  type: 's3',
                  mediaType: uploadedFile.mimeType,
                  data: uploadedFile.s3Url ?? '',
                },
              }) as ExtraData
          ) ?? []),
          ...(extraData ?? []),
        ],
      };

      const unrecordedAssistantMessage: UnrecordedMessage = {
        role: 'assistant',
        content: '',
      };

      // Reflect the User/Assistant message
      set((state) => {
        const newChats = produce(state.chats, (draft) => {
          draft[id].messages.push(unrecordedUserMessage);
          draft[id].messages.push(unrecordedAssistantMessage);
        });

        return {
          chats: newChats,
        };
      });

      return await generateMessage(
        'normal',
        id,
        mutateListChat,
        ignoreHistory,
        preProcessInput,
        postProcessOutput,
        sessionId,
        uploadedFiles,
        extraData,
        overrideModelType,
        setSessionId,
        base64Cache,
        overrideModelParameters
      );
    },

    edit: async (
      id: string,
      content: string,
      mutateListChat: SWRInfiniteKeyedMutator<ListChatsResponse[]>,
      ignoreHistory: boolean,
      preProcessInput:
        | ((message: ShownMessage[]) => ShownMessage[])
        | undefined = undefined,
      postProcessOutput: ((message: string) => string) | undefined = undefined,
      sessionId: string | undefined = undefined,
      uploadedFiles: UploadedFileType[] | undefined = undefined,
      extraData: ExtraData[] | undefined = undefined,
      overrideModelType: Model['type'] | undefined = undefined,
      setSessionId: (sessionId: string) => void = () => {},
      base64Cache: Record<string, string> | undefined = undefined,
      overrideModelParameters:
        | AdditionalModelRequestFields
        | undefined = undefined
    ) => {
      set((state) => {
        const newChats = produce(state.chats, (draft) => {
          const lastAssistantMessage = draft[id].messages.pop()!;
          const lastUserMessage = draft[id].messages.pop()!;

          // Clear the assistant message
          const clearedAssistantMessage: UnrecordedMessage = {
            ...lastAssistantMessage,
            content: '',
            trace: '',
            extraData: [],
          };

          // Edit the user message
          const edittedUserMessage: UnrecordedMessage = {
            ...lastUserMessage,
            content,
          };

          draft[id].messages.push(edittedUserMessage);
          draft[id].messages.push(clearedAssistantMessage);
        });

        return {
          chats: newChats,
        };
      });

      await generateMessage(
        'edit',
        id,
        mutateListChat,
        ignoreHistory,
        preProcessInput,
        postProcessOutput,
        sessionId,
        uploadedFiles,
        extraData,
        overrideModelType,
        setSessionId,
        base64Cache,
        overrideModelParameters
      );
    },

    continueGeneration: generateMessage,
    retryGeneration: generateMessage,
    sendFeedback: async (id: string, feedbackData: UpdateFeedbackRequest) => {
      const chat = get().chats[id].chat;

      if (chat) {
        const { message } = await updateFeedback(chat.chatId, feedbackData);
        replaceMessages(id, [message]);
      }
    },

    getStopReason: getStopReason,
    setForcedStop,
    createChatIfNotExist,
    addChunkToAssistantMessage,
    moveAssistantTextToTrace,
    addMessageIdsToUnrecordedMessages,
    replaceMessages,
    setPredictedTitle,
  };
});

/**
 * Hooks to operate the chat
 * @param id The URI of the screen (used to identify the state)
 * @param systemContext
 * @param chatId
 * @returns
 */
const useChat = (id: string, chatId?: string) => {
  const {
    chats,
    loading,
    writing,
    getModelId,
    setModelId,
    setLoading,
    setWriting,
    init,
    clear,
    restore,
    post,
    edit,
    continueGeneration,
    retryGeneration,
    sendFeedback,
    updateSystemContext,
    getCurrentSystemContext,
    pushMessage,
    popMessage,
    getStopReason,
    setForcedStop,
    createChatIfNotExist,
    addChunkToAssistantMessage,
    moveAssistantTextToTrace,
    addMessageIdsToUnrecordedMessages,
    replaceMessages,
    setPredictedTitle,
  } = useChatState();
  const { data: messagesData, isLoading: isLoadingMessage } =
    useChatApi().listMessages(chatId);
  const { data: chatData, isLoading: isLoadingChat } =
    useChatApi().findChatById(chatId);
  const { mutate: mutateChatList } = useChatList();

  useEffect(() => {
    // In the case of a new chat
    if (!chatId) {
      init(id);
    }
  }, [init, id, chatId]);

  useEffect(() => {
    // In the case of a registered chat
    if (!isLoadingMessage && messagesData && !isLoadingChat && chatData) {
      restore(id, messagesData.messages, chatData.chat);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoadingMessage, isLoadingChat]);

  const filteredMessages = useMemo(() => {
    return chats[id]?.messages.filter((chat) => chat.role !== 'system') ?? [];
  }, [chats, id]);

  return {
    loading: loading[id] ?? false,
    writing: writing[id] ?? false,
    getModelId: () => {
      return getModelId(id);
    },
    setModelId: (newModelId: string) => {
      setModelId(id, newModelId);
    },
    setLoading: (newLoading: boolean) => {
      setLoading(id, newLoading);
    },
    setWriting: (newWriting: boolean) => {
      setWriting(id, newWriting);
    },
    loadingMessages: isLoadingMessage,
    init: () => {
      init(id);
    },
    clear: () => {
      clear(id);
    },
    updateSystemContext: (systemContext: string) => {
      updateSystemContext(id, systemContext);
    },
    updateSystemContextByModel: () => {
      const modelId = getModelId(id);
      const prompter = getPrompter(modelId);
      updateSystemContext(
        id,
        initialSystemContext(id, prompter.systemContext(id))
      );
    },
    getCurrentSystemContext: () => {
      return getCurrentSystemContext(id);
    },
    pushMessage: (role: Role, content: string) =>
      pushMessage(id, role, content),
    popMessage: () => popMessage(id),
    rawMessages: chats[id]?.messages ?? [],
    messages: filteredMessages,
    isEmpty: filteredMessages.length === 0,
    postChat: (
      content: string,
      ignoreHistory: boolean = false,
      preProcessInput:
        | ((message: ShownMessage[]) => ShownMessage[])
        | undefined = undefined,
      postProcessOutput: ((message: string) => string) | undefined = undefined,
      sessionId: string | undefined = undefined,
      uploadedFiles: UploadedFileType[] | undefined = undefined,
      extraData: ExtraData[] | undefined = undefined,
      overrideModelType: Model['type'] | undefined = undefined,
      setSessionId: (sessionId: string) => void = () => {},
      base64Cache: Record<string, string> | undefined = undefined,
      overrideModelParameters:
        | AdditionalModelRequestFields
        | undefined = undefined
    ) => {
      return post(
        id,
        content,
        mutateChatList,
        ignoreHistory,
        preProcessInput,
        postProcessOutput,
        sessionId,
        uploadedFiles,
        extraData,
        overrideModelType,
        setSessionId,
        base64Cache,
        overrideModelParameters
      );
    },
    editChat: (
      content: string,
      ignoreHistory: boolean = false,
      preProcessInput:
        | ((message: ShownMessage[]) => ShownMessage[])
        | undefined = undefined,
      postProcessOutput: ((message: string) => string) | undefined = undefined,
      sessionId: string | undefined = undefined,
      uploadedFiles: UploadedFileType[] | undefined = undefined,
      extraData: ExtraData[] | undefined = undefined,
      overrideModelType: Model['type'] | undefined = undefined,
      setSessionId: (sessionId: string) => void = () => {},
      base64Cache: Record<string, string> | undefined = undefined,
      overrideModelParameters:
        | AdditionalModelRequestFields
        | undefined = undefined
    ) => {
      edit(
        id,
        content,
        mutateChatList,
        ignoreHistory,
        preProcessInput,
        postProcessOutput,
        sessionId,
        uploadedFiles,
        extraData,
        overrideModelType,
        setSessionId,
        base64Cache,
        overrideModelParameters
      );
    },
    continueGeneration: (
      ignoreHistory: boolean = false,
      preProcessInput:
        | ((message: ShownMessage[]) => ShownMessage[])
        | undefined = undefined,
      postProcessOutput: ((message: string) => string) | undefined = undefined,
      sessionId: string | undefined = undefined,
      uploadedFiles: UploadedFileType[] | undefined = undefined,
      extraData: ExtraData[] | undefined = undefined,
      overrideModelType: Model['type'] | undefined = undefined,
      setSessionId: (sessionId: string) => void = () => {},
      base64Cache: Record<string, string> | undefined = undefined,
      overrideModelParameters:
        | AdditionalModelRequestFields
        | undefined = undefined
    ) => {
      continueGeneration(
        'continue',
        id,
        mutateChatList,
        ignoreHistory,
        preProcessInput,
        postProcessOutput,
        sessionId,
        uploadedFiles,
        extraData,
        overrideModelType,
        setSessionId,
        base64Cache,
        overrideModelParameters
      );
    },
    retryGeneration: (
      ignoreHistory: boolean = false,
      preProcessInput:
        | ((message: ShownMessage[]) => ShownMessage[])
        | undefined = undefined,
      postProcessOutput: ((message: string) => string) | undefined = undefined,
      sessionId: string | undefined = undefined,
      uploadedFiles: UploadedFileType[] | undefined = undefined,
      extraData: ExtraData[] | undefined = undefined,
      overrideModelType: Model['type'] | undefined = undefined,
      setSessionId: (sessionId: string) => void = () => {},
      base64Cache: Record<string, string> | undefined = undefined,
      overrideModelParameters:
        | AdditionalModelRequestFields
        | undefined = undefined
    ) => {
      retryGeneration(
        'retry',
        id,
        mutateChatList,
        ignoreHistory,
        preProcessInput,
        postProcessOutput,
        sessionId,
        uploadedFiles,
        extraData,
        overrideModelType,
        setSessionId,
        base64Cache,
        overrideModelParameters
      );
    },
    sendFeedback: async (feedbackData: UpdateFeedbackRequest) => {
      await sendFeedback(id, feedbackData);
    },
    getStopReason: () => {
      return getStopReason(id);
    },
    forceToStop: () => {
      return setForcedStop(id, true);
    },
    createChatIfNotExist: async () => {
      return createChatIfNotExist(id);
    },
    addChunkToAssistantMessage: (
      chunk: string,
      trace?: string,
      model?: Model,
      metadata?: Metadata
    ) => {
      addChunkToAssistantMessage(id, chunk, trace, model, metadata);
    },
    moveAssistantTextToTrace: (text: string, trace: string) => {
      moveAssistantTextToTrace(id, text, trace);
    },
    addMessageIdsToUnrecordedMessages: () => {
      return addMessageIdsToUnrecordedMessages(id);
    },
    replaceMessages: (messages: RecordedMessage[]) => {
      replaceMessages(id, messages);
    },
    setPredictedTitle: async () => {
      await setPredictedTitle(id);
    },
  };
};

export default useChat;
