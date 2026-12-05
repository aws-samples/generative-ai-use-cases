import { Request, Response } from 'express';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetMyFileUploadSignedUrlRequest } from 'generative-ai-use-cases';
import {
  DEFAULT_MY_FILES_TOTAL_SIZE_GB,
  DEFAULT_MY_FILE_SIZE_MB,
  myFileKey,
  myFilesPrefix,
} from '@generative-ai-use-cases/common';
import { requireUserSub, sendJson, sendText } from './utils/http';
import { listObjectPages, myFilesBucket } from './utils/myFiles';

const MB = 1024 * 1024;

/** A positive whole number from the environment, or the default. */
const limitFromEnv = (name: string, fallback: number): number => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

/** The limits in bytes, set by myFilesMaxFileSizeMB and myFilesMaxTotalSizeGB */
export const myFileLimits = () => ({
  file: limitFromEnv('MY_FILES_MAX_FILE_SIZE_MB', DEFAULT_MY_FILE_SIZE_MB) * MB,
  total:
    limitFromEnv('MY_FILES_MAX_TOTAL_SIZE_GB', DEFAULT_MY_FILES_TOTAL_SIZE_GB) *
    1024 *
    MB,
});

/**
 * `POST /file/mine/url`: an upload URL for one of the caller's own files.
 * The key is users/<sub>/files/<path>, so a file with the same path
 * replaces the one there. The path may name folders (`project/notes.md`).
 */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const req: Partial<GetMyFileUploadSignedUrlRequest> = request.body ?? {};
  if (typeof req.filename !== 'string' || req.filename === '') {
    return sendJson(response, 400, { message: 'filename is required' });
  }

  if (
    typeof req.size !== 'number' ||
    !Number.isInteger(req.size) ||
    req.size < 0
  ) {
    return sendJson(response, 400, { message: 'size is required' });
  }
  const limits = myFileLimits();
  if (req.size > limits.file) {
    return sendJson(response, 413, {
      reason: 'fileTooLarge',
      limit: limits.file,
    });
  }

  // The user's files altogether stay under the limit. A file replaced by
  // this upload no longer counts.
  const s3 = new S3Client({});
  const key = myFileKey(userSub, req.filename);
  let total = 0;
  for await (const objects of listObjectPages(s3, myFilesPrefix(userSub))) {
    for (const object of objects) {
      if (object.Key !== key) total += object.Size ?? 0;
    }
  }
  if (total + req.size > limits.total) {
    return sendJson(response, 413, {
      reason: 'quotaExceeded',
      limit: limits.total,
    });
  }

  // The signed length makes S3 refuse a body of any other size
  const command = new PutObjectCommand({
    Bucket: myFilesBucket(),
    Key: key,
    ContentLength: req.size,
  });
  const signedUrl = await getSignedUrl(s3, command, {
    expiresIn: 3600,
    signableHeaders: new Set(['content-length']),
  });
  return sendText(response, 200, signedUrl);
};
