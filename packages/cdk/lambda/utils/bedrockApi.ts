import {
  InvokeModelCommand,
  ConverseCommand,
  ConverseCommandInput,
  ConverseCommandOutput,
  ConverseStreamCommand,
  ConverseStreamCommandInput,
  ConverseStreamOutput,
  ServiceQuotaExceededException,
  ThrottlingException,
  AccessDeniedException,
  StartAsyncInvokeCommand,
} from '@aws-sdk/client-bedrock-runtime';
import {
  ApiInterface,
  BedrockImageGenerationResponse,
  Compaction,
  GenerateImageParams,
  GenerateVideoParams,
  Model,
  StreamingChunk,
  UnrecordedMessage,
} from 'generative-ai-use-cases';
import {
  BEDROCK_TEXT_GEN_MODELS,
  BEDROCK_IMAGE_GEN_MODELS,
  BEDROCK_VIDEO_GEN_MODELS,
} from './models';
import { streamingChunk } from './streamingChunk';
import {
  applyCompaction,
  compactionCount,
  splitForSummary,
  summaryRequest,
} from '@generative-ai-use-cases/common';
import { classifyStreamingError } from './streamingError';
import { initBedrockRuntimeClient } from './bedrockClient';

const MODEL_REGION = process.env.MODEL_REGION as string;

const createConverseCommandInput = (
  model: Model,
  messages: UnrecordedMessage[],
  id: string
): ConverseCommandInput => {
  const modelConfig = BEDROCK_TEXT_GEN_MODELS[model.modelId];
  return modelConfig.createConverseCommandInput(
    messages,
    id,
    model,
    modelConfig.defaultParams,
    modelConfig.usecaseParams
  );
};

const createConverseStreamCommandInput = (
  model: Model,
  messages: UnrecordedMessage[],
  id: string
): ConverseStreamCommandInput => {
  const modelConfig = BEDROCK_TEXT_GEN_MODELS[model.modelId];
  return modelConfig.createConverseStreamCommandInput(
    messages,
    id,
    model,
    modelConfig.defaultParams,
    modelConfig.usecaseParams
  );
};

const extractConverseOutput = (
  model: Model,
  output: ConverseCommandOutput
): StreamingChunk => {
  const modelConfig = BEDROCK_TEXT_GEN_MODELS[model.modelId];
  return modelConfig.extractConverseOutput(output);
};

const extractConverseStreamOutput = (
  model: Model,
  output: ConverseStreamOutput
): StreamingChunk => {
  const modelConfig = BEDROCK_TEXT_GEN_MODELS[model.modelId];
  return modelConfig.extractConverseStreamOutput(output);
};

const createBodyImage = (model: Model, params: GenerateImageParams): string => {
  const modelConfig = BEDROCK_IMAGE_GEN_MODELS[model.modelId];
  return modelConfig.createBodyImage(params);
};

const extractOutputImage = (
  model: Model,
  response: BedrockImageGenerationResponse
): string => {
  const modelConfig = BEDROCK_IMAGE_GEN_MODELS[model.modelId];
  return modelConfig.extractOutputImage(response);
};

const createBodyVideo = (model: Model, params: GenerateVideoParams) => {
  const modelConfig = BEDROCK_VIDEO_GEN_MODELS[model.modelId];
  return modelConfig.createBodyVideo(params);
};

// How many times the older messages may be halved when they are too long to
// summarize at once (up to 16 parts)
const MAX_SUMMARY_SPLITS = 4;

/**
 * A summary of the messages that do not fit any more, made by the same model
 * (a lighter one may not take that much input), or undefined when the
 * conversation is too short to help or the summary fails.
 */
const summarizeOlderMessages = async (
  model: Model,
  messages: UnrecordedMessage[],
  id: string,
  requestMetadata?: Record<string, string>
): Promise<Compaction | undefined> => {
  const count = compactionCount(messages);
  if (!count) return undefined;
  const older = messages.filter((m) => m.role !== 'system').slice(0, count);

  const summarize = async (
    part: UnrecordedMessage[],
    splits: number
  ): Promise<string | undefined> => {
    try {
      const summary = await bedrockApi.invoke!(
        model,
        summaryRequest(part) as UnrecordedMessage[],
        id,
        requestMetadata
      );
      return summary.trim() || undefined;
    } catch (e) {
      // The older messages alone can be too long as well: summarize each
      // half and put the summaries together
      const halves = splitForSummary(part);
      if (
        halves &&
        splits < MAX_SUMMARY_SPLITS &&
        classifyStreamingError(e) === 'CONTEXT_TOO_LONG'
      ) {
        const first = await summarize(halves[0], splits + 1);
        if (!first) return undefined;
        const second = await summarize(halves[1], splits + 1);
        return second ? `${first}\n\n${second}` : undefined;
      }
      console.error('Summarizing the older messages failed', e);
      return undefined;
    }
  };

  const summary = await summarize(older, 0);
  return summary ? { summary, count } : undefined;
};

const bedrockApi: Omit<ApiInterface, 'invokeFlow'> = {
  invoke: async (model, messages, id, requestMetadata) => {
    const region = model.region || MODEL_REGION;
    const client = await initBedrockRuntimeClient({ region });

    const converseCommandInput = createConverseCommandInput(
      model,
      messages,
      id
    );
    if (requestMetadata) converseCommandInput.requestMetadata = requestMetadata;
    const command = new ConverseCommand(converseCommandInput);
    const output = await client.send(command);

    return extractConverseOutput(model, output).text;
  },
  invokeStream: async function* (
    model,
    messages,
    id,
    _idToken,
    requestMetadata
  ) {
    const region = model.region || MODEL_REGION;
    const client = await initBedrockRuntimeClient({ region });

    const streamOnce = async function* (messages: UnrecordedMessage[]) {
      const converseStreamCommandInput = createConverseStreamCommandInput(
        model,
        messages,
        id
      );
      if (requestMetadata) {
        converseStreamCommandInput.requestMetadata = requestMetadata;
      }

      const command = new ConverseStreamCommand(converseStreamCommandInput);

      const responseStream = await client.send(command);

      if (!responseStream.stream) {
        return;
      }

      for await (const response of responseStream.stream) {
        if (!response) {
          break;
        }

        const output = extractConverseStreamOutput(model, response);

        if (output.text || output.trace || output.metadata) {
          yield streamingChunk({
            text: output.text,
            trace: output.trace,
            metadata: output.metadata,
          });
        }

        if (response.messageStop) {
          yield streamingChunk({
            text: '',
            stopReason: response.messageStop.stopReason,
          });
          // Metadata comes after the stopReason, so we need to keep loop
        }
      }
    };

    let compacted = false;
    for (;;) {
      let answered = false;
      try {
        for await (const chunk of streamOnce(messages)) {
          answered = true;
          yield chunk;
        }
        return;
      } catch (e) {
        console.error(e);
        // Too long for the model: summarize the older messages and send the
        // request once more, rather than leave the chat stuck (#1688)
        if (
          !compacted &&
          !answered &&
          classifyStreamingError(e) === 'CONTEXT_TOO_LONG'
        ) {
          const compaction = await summarizeOlderMessages(
            model,
            messages,
            id,
            requestMetadata
          );
          if (compaction) {
            compacted = true;
            messages = applyCompaction(messages, compaction);
            yield streamingChunk({ text: '', compaction });
            continue;
          }
        }
        if (
          e instanceof ThrottlingException ||
          e instanceof ServiceQuotaExceededException
        ) {
          yield streamingChunk({
            text: '',
            stopReason: 'error',
            errorCode: 'THROTTLING',
          });
        } else if (e instanceof AccessDeniedException) {
          yield streamingChunk({
            text: '',
            stopReason: 'error',
            errorCode: 'ACCESS_DENIED',
          });
        } else {
          yield streamingChunk({
            text: '',
            stopReason: 'error',
            errorCode: classifyStreamingError(e),
          });
        }
        return;
      }
    }
  },
  generateImage: async (model, params, requestMetadata) => {
    const region = model.region || MODEL_REGION;
    const client = await initBedrockRuntimeClient({ region });

    // Image generation using Stable Diffusion or Titan Image Generator is not supported for the Converse API, so InvokeModelCommand is used.
    const command = new InvokeModelCommand({
      modelId: model.modelId,
      body: createBodyImage(model, params),
      contentType: 'application/json',
      ...(requestMetadata
        ? { requestMetadata: JSON.stringify(requestMetadata) }
        : {}),
    });
    const res = await client.send(command);
    const body = JSON.parse(Buffer.from(res.body).toString('utf-8'));

    return extractOutputImage(model, body);
  },
  generateVideo: async (model, params: GenerateVideoParams) => {
    const videoBucketRegionMap = JSON.parse(
      process.env.VIDEO_BUCKET_REGION_MAP ?? '{}'
    );
    const region = model.region || MODEL_REGION;
    const client = await initBedrockRuntimeClient({ region });
    const tmpOutputBucket = videoBucketRegionMap[region];

    if (!tmpOutputBucket || tmpOutputBucket.length === 0) {
      throw new Error('Video tmp buket is not defined');
    }

    const command = new StartAsyncInvokeCommand({
      modelId: model.modelId,
      modelInput: createBodyVideo(model, params),
      outputDataConfig: {
        s3OutputDataConfig: {
          s3Uri: `s3://${tmpOutputBucket}`,
          bucketOwner: process.env.VIDEO_BUCKET_OWNER, // Required for cross-account access
        },
      },
    });
    const res = await client.send(command);
    return res.invocationArn!;
  },
};

export default bedrockApi;
