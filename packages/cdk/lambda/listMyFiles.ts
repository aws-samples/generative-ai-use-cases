import { Request, Response } from 'express';
import { ListObjectsV2Command, S3Client, _Object } from '@aws-sdk/client-s3';
import {
  ListMyFilesResponse,
  MyFile,
  MyFileKind,
} from 'generative-ai-use-cases';
import { myFilePrefixes } from '@generative-ai-use-cases/common';
import { requireUserSub, sendJson } from './utils/http';

const BUCKET_NAME = process.env.BUCKET_NAME!;

// S3 lists keys in name order, not by date, so the newest files are found
// only by reading every key. Reading stops at this many keys of each kind to
// bound the time and cost of one request; the files read are still sorted
// newest first.
export const MAX_SCANNED_FILES = 5000;
// The most the dialog shows.
export const MAX_LISTED_FILES = 500;

const listPrefix = async (
  s3: S3Client,
  prefix: string,
  limit: number
): Promise<{ objects: _Object[]; truncated: boolean }> => {
  const objects: _Object[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: BUCKET_NAME,
        Prefix: prefix,
        ContinuationToken: token,
        MaxKeys: Math.min(1000, limit - objects.length),
      })
    );
    objects.push(...(page.Contents ?? []));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token && objects.length < limit);
  return { objects, truncated: token !== undefined };
};

type Listed = { file: MyFile; etag?: string };

const toMyFile = (kind: MyFileKind, object: _Object): Listed | null => {
  const key = object.Key;
  if (!key || key.endsWith('/')) return null;
  return {
    file: {
      uri: `s3://${BUCKET_NAME}/${key}`,
      name: key.split('/').pop()!,
      kind,
      size: object.Size ?? 0,
      lastModified: (object.LastModified ?? new Date(0)).toISOString(),
    },
    etag: object.ETag,
  };
};

/**
 * Each file once: attaching a file again (from My Files or the computer)
 * stores another copy, so of the files of one kind with the same name and
 * the same content (ETag) only the newest is kept. `listed` is newest first.
 * An attachment and an agent output are never merged, so where a file came
 * from stays visible.
 */
export const withoutCopies = (listed: Listed[]): MyFile[] => {
  const seen = new Set<string>();
  return listed
    .filter(({ file, etag }) => {
      if (!etag) return true;
      const id = JSON.stringify([file.kind, file.name, etag]);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .map(({ file }) => file);
};

/**
 * `GET /file/list`: the caller's chat attachments and agent outputs, newest
 * first. Only keys under the caller's own prefix are read.
 */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const s3 = new S3Client({});

  const listed: Listed[] = [];
  let truncated = false;
  // Each kind is read on its own, so many attachments do not hide the
  // agent outputs.
  for (const { kind, prefix } of myFilePrefixes(userSub)) {
    const objects = await listPrefix(s3, prefix, MAX_SCANNED_FILES);
    truncated ||= objects.truncated;
    listed.push(
      ...objects.objects
        .map((o) => toMyFile(kind, o))
        .filter((f): f is Listed => f !== null)
    );
  }

  listed.sort((a, b) => b.file.lastModified.localeCompare(a.file.lastModified));
  const files = withoutCopies(listed);
  const body: ListMyFilesResponse = {
    files: files.slice(0, MAX_LISTED_FILES),
    truncated: truncated || files.length > MAX_LISTED_FILES,
  };
  return sendJson(response, 200, body);
};
