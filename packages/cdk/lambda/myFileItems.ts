import { Request, Response } from 'express';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { myFileKey, sanitizeFilePath } from '@generative-ai-use-cases/common';
import { queryParams, requireUserSub, sendJson, sendText } from './utils/http';
import { myFilesBucket } from './utils/myFiles';

const DOWNLOAD_URL_TTL_SECONDS = 60;

/** The key of the caller's file named by `?path=`, or null without a path. */
const callerFileKey = (request: Request): string | null => {
  const path = queryParams(request)?.path;
  if (typeof path !== 'string' || !sanitizeFilePath(path)) return null;
  return myFileKey(requireUserSub(request), path);
};

/** `GET /file/mine/url?path=`: a download URL for one of the caller's files. */
export const downloadHandler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const key = callerFileKey(request);
  if (!key) return sendJson(response, 400, { message: 'path is required' });
  const signedUrl = await getSignedUrl(
    new S3Client({}),
    new GetObjectCommand({ Bucket: myFilesBucket(), Key: key }),
    { expiresIn: DOWNLOAD_URL_TTL_SECONDS }
  );
  return sendText(response, 200, signedUrl);
};

/** `DELETE /file/mine?path=`: delete one of the caller's files. */
export const deleteHandler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const key = callerFileKey(request);
  if (!key) return sendJson(response, 400, { message: 'path is required' });
  await new S3Client({}).send(
    new DeleteObjectCommand({ Bucket: myFilesBucket(), Key: key })
  );
  return sendText(response, 204);
};
