import { v4 as uuidv4 } from 'uuid';
import { Request, Response } from 'express';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { GetFileUploadSignedUrlRequest } from 'generative-ai-use-cases';
import { transcribeAudioKey } from '@generative-ai-use-cases/common';
import { requireUserSub, sendText } from './utils/http';

export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const req: Partial<GetFileUploadSignedUrlRequest> = request.body ?? {};
  const fileName =
    typeof req.filename === 'string' && req.filename !== ''
      ? req.filename
      : `file.${req.mediaFormat ?? 'bin'}`;

  // The key is chosen here: <sub>/<uuid>/audio.<ext> in the audio bucket, which
  // expires its objects after a day. No route serves the audio back.
  const command = new PutObjectCommand({
    Bucket: process.env.AUDIO_BUCKET_NAME,
    Key: transcribeAudioKey(userSub, uuidv4(), fileName),
  });

  const signedUrl = await getSignedUrl(new S3Client({}), command, {
    expiresIn: 3600,
  });

  return sendText(response, 200, signedUrl);
};
