import { useCallback } from 'react';
import useChat from './useChat';
import useChatApi from './useChatApi';
import {
  BedrockAgentCoreClient,
  InvokeAgentRuntimeCommand,
  InvokeAgentRuntimeCommandInput,
} from '@aws-sdk/client-bedrock-agentcore';
import { fromCognitoIdentityPool } from '@aws-sdk/credential-provider-cognito-identity';
import { fetchAuthSession } from 'aws-amplify/auth';
import {
  AgentCoreConfiguration,
  AgentCoreRequest,
  Model,
  UnrecordedMessage,
  StrandsContentBlock,
  AgentCoreRuntimeRequest,
} from 'generative-ai-use-cases';
import {
  StrandsStreamProcessor,
  convertToStrandsFormat,
  convertFilesToStrandsContentBlocks,
  makeDocumentNamesUnique,
} from '../utils/strandsUtils';
import { getRegionFromArn } from '../utils/arnUtils';

// Get environment variables
const region = import.meta.env.VITE_APP_REGION as string;
const modelRegion = import.meta.env.VITE_APP_MODEL_REGION as string;
const identityPoolId = import.meta.env.VITE_APP_IDENTITY_POOL_ID as string;
const userPoolId = import.meta.env.VITE_APP_USER_POOL_ID as string;

const runtimeArnOf = (value: string | undefined): string | null => {
  if (!value || value === 'null') return null;
  try {
    return (JSON.parse(value) as AgentCoreConfiguration | null)?.arn ?? null;
  } catch {
    return null;
  }
};

// Runtimes deployed by this GenU stack. Only they verify the caller's id token
// to store output files, so it is never sent to external or research runtimes:
// the token can be exchanged for the caller's AWS credentials.
const idTokenRuntimeArns = new Set(
  [
    runtimeArnOf(import.meta.env.VITE_APP_AGENT_CORE_GENERIC_RUNTIME),
    runtimeArnOf(import.meta.env.VITE_APP_AGENT_CORE_AGENT_BUILDER_RUNTIME),
  ].filter((arn): arn is string => arn !== null)
);

// The answer being written in each conversation, so that it can be stopped
// from any component of that conversation
const answering = new Map<string, AbortController>();

const useAgentCoreApi = (id: string) => {
  const {
    loading,
    setLoading,
    writing,
    setWriting,
    pushMessage,
    popMessage,
    createChatIfNotExist,
    addChunkToAssistantMessage,
    addMessageIdsToUnrecordedMessages,
    replaceMessages,
    setPredictedTitle,
    moveAssistantTextToTrace,
  } = useChat(id);
  const { createMessages } = useChatApi();

  // Create a stream processor instance that maintains state across chunks
  const streamProcessor = useCallback(() => new StrandsStreamProcessor(), []);

  // Process a chunk of Strands event data and add it to the assistant message
  const processChunk = useCallback(
    (
      eventText: string,
      model: Model,
      processor: StrandsStreamProcessor,
      isResearchAgent: boolean = false
    ) => {
      // Set research agent flag if this is the first chunk
      if (isResearchAgent) {
        processor.setResearchAgent(true);
      }

      const processed = processor.processEvent(eventText);

      // Text written before a tool call is a note on the way: it moves from
      // the answer to the trace, ahead of the call
      if (processed?.moveToTrace) {
        moveAssistantTextToTrace(processed.moveToTrace, processed.trace ?? '');
        return;
      }

      if (processed) {
        if (processed.text || processed.trace || processed.metadata) {
          addChunkToAssistantMessage(
            processed.text || '',
            processed.trace || undefined,
            model,
            processed.metadata
          );
        }
      }
    },
    [addChunkToAssistantMessage, moveAssistantTextToTrace]
  );

  // Convert messages to Strands format
  const convertMessagesToStrandsFormat = useCallback(
    (messages: UnrecordedMessage[]) => {
      return convertToStrandsFormat(messages);
    },
    []
  );

  // Save the new messages of the conversation to its history
  const saveMessages = useCallback(async () => {
    const chatId = await createChatIfNotExist();
    await setPredictedTitle();
    const toBeRecordedMessages = addMessageIdsToUnrecordedMessages();
    const { messages } = await createMessages(chatId, {
      messages: toBeRecordedMessages,
    });
    replaceMessages(messages);
  }, [
    createChatIfNotExist,
    setPredictedTitle,
    addMessageIdsToUnrecordedMessages,
    createMessages,
    replaceMessages,
  ]);

  const postMessage = useCallback(
    async (req: AgentCoreRuntimeRequest) => {
      setLoading(true);
      let isFirstChunk = true;
      const controller = new AbortController();
      answering.set(id, controller);

      // Create a new stream processor for this request
      const processor = streamProcessor();

      // Check if this is a research agent request
      const isResearchAgent =
        req.mode !== undefined &&
        ['technical-research', 'mini-research', 'general-research'].includes(
          req.mode
        );

      try {
        pushMessage('user', req.prompt);
        pushMessage('assistant', 'Thinking...');

        // Get the ID token from the authenticated user
        const token = (await fetchAuthSession()).tokens?.idToken?.toString();
        if (!token) {
          throw new Error('User is not authenticated');
        }

        const clientRegion = getRegionFromArn(req.agentRuntimeArn) || region;

        const providerName = `cognito-idp.${region}.amazonaws.com/${userPoolId}`;

        // Create the BedrockAgentCore client with the determined region
        const client = new BedrockAgentCoreClient({
          region: clientRegion,
          credentials: fromCognitoIdentityPool({
            clientConfig: { region },
            identityPoolId,
            logins: {
              [providerName]: token,
            },
          }),
        });

        // Convert previous messages to Strands format if provided
        const strandsMessages = req.previousMessages
          ? convertMessagesToStrandsFormat(req.previousMessages)
          : [];

        // Process files if provided and convert them to Strands content blocks
        const promptBlocks: StrandsContentBlock[] = [{ text: req.prompt }];

        if (req.files && req.files.length > 0) {
          try {
            const fileContentBlocks = await convertFilesToStrandsContentBlocks(
              req.files
            );
            promptBlocks.push(...fileContentBlocks);
          } catch (error) {
            console.error(
              'Error converting files to Strands content blocks:',
              error
            );
          }
        }

        // Bedrock rejects a request with two documents of the same name
        const uniquelyNamed = makeDocumentNamesUnique(
          strandsMessages,
          promptBlocks
        );

        // Create the request with the exact schema: messages, systemPrompt, prompt, model, and optional fields
        const agentCoreRequest: AgentCoreRequest = {
          messages: uniquelyNamed.messages,
          system_prompt: req.system_prompt || '',
          prompt: uniquelyNamed.prompt,
          model: {
            type: 'bedrock',
            modelId:
              req.model.modelId ||
              'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
            region: req.model.region || modelRegion,
            // "Think deeply", applied by the runtime as the chat applies it
            ...(req.model.modelParameters && {
              modelParameters: req.model.modelParameters,
            }),
          },
          ...(req.userId && { user_id: req.userId }),
          ...(req.mcpServers && { mcp_servers: req.mcpServers }),
          ...(req.agentId && { agent_id: req.agentId }),
          ...(req.sessionId && { session_id: req.sessionId }),
          ...(req.codeExecutionEnabled !== undefined && {
            code_execution_enabled: req.codeExecutionEnabled,
          }),
          ...(req.webSearchEnabled !== undefined && {
            web_search_enabled: req.webSearchEnabled,
          }),
          ...(isResearchAgent && { mode: req.mode }),
          ...(req.documentSearchEnabled !== undefined && {
            document_search_enabled: req.documentSearchEnabled,
          }),
        };

        console.log(
          'AgentCoreRequest payload:',
          JSON.stringify(agentCoreRequest, null, 2)
        );

        const commandInput: InvokeAgentRuntimeCommandInput = {
          agentRuntimeArn: req.agentRuntimeArn,
          ...(req.sessionId ? { runtimeSessionId: req.sessionId } : {}),
          qualifier: req.qualifier || 'DEFAULT',
          // GenU's own runtimes store output files under the user of this
          // token. It is added after the log line above so it never reaches
          // the console.
          payload: JSON.stringify(
            idTokenRuntimeArns.has(req.agentRuntimeArn)
              ? { ...agentCoreRequest, id_token: token }
              : agentCoreRequest
          ),
        };

        const command = new InvokeAgentRuntimeCommand(commandInput);
        const response = await client.send(command, {
          abortSignal: controller.signal,
        });

        // Handle streaming response
        const responseWithStream = response as unknown as {
          response?: ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>;
          contentType?: string;
        };

        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        if (responseWithStream.response) {
          const stream = responseWithStream.response;

          if (Symbol.asyncIterator in stream) {
            // Handle as async iterable
            for await (const chunk of stream as AsyncIterable<Uint8Array>) {
              // Stopped by the user: what was written so far is kept
              if (controller.signal.aborted) break;
              if (isFirstChunk) {
                popMessage(); // Remove loading message
                pushMessage('assistant', '');
                setWriting(true);
                isFirstChunk = false;
              }

              buffer += decoder.decode(chunk, { stream: true });

              // Process complete lines
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';

              for (const line of lines) {
                if (line.trim()) {
                  let processedText = line;

                  // Handle SSE format: "data: <content>"
                  if (line.startsWith('data: ')) {
                    processedText = line.substring(6);
                  }

                  if (processedText.trim()) {
                    processChunk(
                      processedText,
                      req.model,
                      processor,
                      isResearchAgent
                    );
                  }
                }
              }
            }

            // Process any remaining buffer content
            buffer += decoder.decode();
            if (buffer.trim() && !controller.signal.aborted) {
              let processedText = buffer;
              if (buffer.startsWith('data: ')) {
                processedText = buffer.substring(6);
              }
              if (processedText.trim()) {
                processChunk(
                  processedText,
                  req.model,
                  processor,
                  isResearchAgent
                );
              }
            }
          } else {
            // Fallback: treat as single response
            if (isFirstChunk) {
              popMessage();
              pushMessage('assistant', '');
              isFirstChunk = false;
            }
            processChunk(
              JSON.stringify(response, null, 2),
              req.model,
              processor,
              isResearchAgent
            );
          }
        } else {
          // Fallback: if no response stream, stringify the entire response
          if (isFirstChunk) {
            popMessage();
            pushMessage('assistant', '');
            isFirstChunk = false;
          }
          processChunk(
            JSON.stringify(response, null, 2),
            req.model,
            processor,
            isResearchAgent
          );
        }

        // The research agent's last text: the answer when it ended without
        // a <final_report>, otherwise a note in the trace
        const rest = processor.finish();
        if (rest) {
          addChunkToAssistantMessage(rest.text, rest.trace, req.model);
        }

        await saveMessages();
      } catch (error) {
        // Stopped while the answer was coming: keep and save what was written
        if (controller.signal.aborted && !isFirstChunk) {
          await saveMessages().catch((e) =>
            console.error('Error saving the stopped answer:', e)
          );
          return;
        }
        console.error('Error invoking AgentCore Runtime:', error);
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error occurred';
        // processChunk(`Error: ${errorMessage}`, req.model, processor);
        addChunkToAssistantMessage(
          errorMessage,
          undefined,
          req.model,
          undefined
        );
      } finally {
        if (answering.get(id) === controller) answering.delete(id);
        setWriting(false);
        setLoading(false);
      }
    },
    [
      id,
      setWriting,
      saveMessages,
      setLoading,
      streamProcessor,
      pushMessage,
      convertMessagesToStrandsFormat,
      popMessage,
      processChunk,
      addChunkToAssistantMessage,
    ]
  );

  /** Stops the answer being written; what was written so far is kept. */
  const stop = useCallback(() => {
    answering.get(id)?.abort();
  }, [id]);

  return {
    loading,
    writing,
    postMessage,
    stop,
    convertMessagesToStrandsFormat,
  };
};

export default useAgentCoreApi;
