import { Request, Response } from 'express';
import { S3Client } from '@aws-sdk/client-s3';
import { ListMyFilesResponse, MyFile } from 'generative-ai-use-cases';
import { myFilesPrefix } from '@generative-ai-use-cases/common';
import { requireUserSub, sendJson } from './utils/http';
import { listObjectPages } from './utils/myFiles';

/** `GET /file/mine`: the caller's own files, newest first. */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const prefix = myFilesPrefix(userSub);
  const s3 = new S3Client({});

  const files: MyFile[] = [];
  for await (const objects of listObjectPages(s3, prefix)) {
    for (const object of objects) {
      if (!object.Key) continue;
      files.push({
        name: object.Key.slice(prefix.length),
        size: object.Size ?? 0,
        lastModified: (object.LastModified ?? new Date(0)).toISOString(),
      });
    }
  }

  files.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  const body: ListMyFilesResponse = files;
  return sendJson(response, 200, body);
};
