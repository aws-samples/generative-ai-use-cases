import { Request, Response } from 'express';
import {
  DeleteObjectsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { MyFolderRequest } from 'generative-ai-use-cases';
import {
  myFilesPrefix,
  myFolderKey,
  sanitizeFilePath,
} from '@generative-ai-use-cases/common';
import { queryParams, requireUserSub, sendJson, sendText } from './utils/http';
import { listObjectPages, myFilesBucket } from './utils/myFiles';

const folderPath = (value: unknown): string =>
  typeof value === 'string' ? sanitizeFilePath(value) : '';

/** `POST /file/mine/folder`: create a folder (kept by an empty marker). */
export const createHandler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const req: Partial<MyFolderRequest> = request.body ?? {};
  const path = folderPath(req.path);
  if (!path) {
    return sendJson(response, 400, { message: 'path is required' });
  }
  await new S3Client({}).send(
    new PutObjectCommand({
      Bucket: myFilesBucket(),
      Key: myFolderKey(userSub, path),
      Body: '',
    })
  );
  return sendText(response, 204);
};

/** `DELETE /file/mine/folder?path=`: delete a folder and everything in it. */
export const deleteHandler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const path = folderPath(queryParams(request)?.path);
  if (!path) {
    return sendJson(response, 400, { message: 'path is required' });
  }
  const prefix = `${myFilesPrefix(userSub)}${path}/`;
  const s3 = new S3Client({});
  for await (const objects of listObjectPages(s3, prefix)) {
    const keys = objects.flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
    if (keys.length > 0) {
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: myFilesBucket(),
          Delete: { Objects: keys },
        })
      );
    }
  }
  return sendText(response, 204);
};
