import { Handler, Context } from 'aws-lambda';
import {
  PredictRequest,
  StreamingChunk,
  TokenUsage,
} from 'generative-ai-use-cases';
import { canAccessFile, fileBucketKey } from '@generative-ai-use-cases/common';
import api from './utils/api';
import { defaultModel } from './utils/models';
import { verifyToken } from './utils/auth';
import { streamingChunk } from './utils/streamingChunk';
import { bedrockRequestMetadata } from './utils/requestMetadata';
import {
  AttachmentError,
  checkAttachmentBytes,
  resolveAttachments,
} from './utils/attachments';
import { extractDocuments } from './utils/attachmentText';
import {
  invokeWebSearchStream,
  isWebSearchRequest,
} from './utils/webSearchChat';
import { recordTokenUsage } from './repository';

declare global {
  namespace awslambda {
    function streamifyResponse(
      f: (
        event: PredictRequest,
        responseStream: NodeJS.WritableStream,
        context: Context
      ) => Promise<void>
    ): Handler;
  }
}

// Use cases that do not save their messages, so their usage statistics are
// recorded here from the stream. The others are counted when their messages
// are saved (#1463).
const USAGE_RECORDED_ON_STREAM = ['/writer'];

/** The usage the model reports in the chunks of a stream, if any */
export const usageInChunks = (chunks: string): TokenUsage | undefined => {
  let usage: TokenUsage | undefined;
  for (const line of chunks.split('\n')) {
    if (!line) continue;
    try {
      const chunk = JSON.parse(line) as StreamingChunk;
      usage = chunk.metadata?.usage ?? usage;
    } catch {
      // Not a JSON line: nothing to count
    }
  }
  return usage;
};

/**
 * S3 references are read with this function's role: images and documents by
 * this function (resolveAttachments), videos by Bedrock. Each one must be one
 * of the caller's own files in the file bucket.
 */
export const s3ReferencesAllowed = async (
  event: PredictRequest
): Promise<boolean> => {
  const bucket = process.env.BUCKET_NAME!;
  const urls = (event.messages ?? []).flatMap((message) =>
    (message.extraData ?? [])
      .filter((extra) => extra?.source?.type === 's3')
      .map((extra) => extra.source.data ?? '')
  );
  if (urls.length === 0) return true;

  const caller = (await verifyToken(event.idToken ?? ''))?.sub;
  if (!caller) return false;
  return urls.every((url) => {
    const key = fileBucketKey(url, bucket);
    return key !== null && canAccessFile({ caller, key });
  });
};

export const handler = awslambda.streamifyResponse(
  async (event, responseStream, context) => {
    context.callbackWaitsForEmptyEventLoop = false;

    if (!(await s3ReferencesAllowed(event))) {
      responseStream.write(
        streamingChunk({
          text: '',
          stopReason: 'error',
          errorCode: 'ACCESS_DENIED',
        })
      );
      responseStream.end();
      return;
    }

    const model = event.model || defaultModel;
    // This Lambda is invoked directly, so the user comes from the verified
    // id token; an unverifiable token only leaves the user out of the tags.
    const userSub = event.idToken
      ? (await verifyToken(event.idToken))?.sub
      : undefined;
    // The browser sends the S3 URL of each image and document; read them here
    let messages = event.messages;
    try {
      messages = await resolveAttachments(event.messages, {
        bucketName: process.env.BUCKET_NAME!,
      });
      // Word, Excel, text and the like go to Bedrock as their text, so that documents of
      // earlier turns do not add up to Bedrock's 5 documents in a request (#1820)
      if (model.type === 'bedrock') {
        messages = extractDocuments(model, messages);
      }
      // What is still sent as files: documents whose text could not be taken out, and
      // every document for other models
      checkAttachmentBytes(messages);
    } catch (e) {
      if (!(e instanceof AttachmentError)) throw e;
      console.error(e);
      responseStream.write(
        streamingChunk({ text: '', stopReason: 'error', errorCode: e.code })
      );
      responseStream.end();
      return;
    }
    const recordUsage =
      !!userSub && USAGE_RECORDED_ON_STREAM.includes(event.id);
    let usage: TokenUsage | undefined;
    const requestMetadata = bedrockRequestMetadata({ userSub, id: event.id });
    const stream = isWebSearchRequest(model, event.id)
      ? invokeWebSearchStream(model, messages, requestMetadata)
      : api[model.type].invokeStream?.(
          model,
          messages,
          event.id,
          event.idToken,
          requestMetadata
        );
    for await (const token of stream ?? []) {
      responseStream.write(token);
      if (recordUsage) usage = usageInChunks(token) ?? usage;
    }
    responseStream.end();

    if (recordUsage && usage) {
      await recordTokenUsage({
        userId: userSub!,
        modelId: model.modelId,
        usecase: event.id,
        usage,
        timestamp: Date.now(),
      });
    }
  }
);
