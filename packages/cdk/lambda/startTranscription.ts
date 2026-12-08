import { v4 as uuidv4 } from 'uuid';
import { Request, Response } from 'express';
import { requireUserSub, sendJson } from './utils/http';
import {
  TranscribeClient,
  StartTranscriptionJobCommand,
  LanguageCode,
} from '@aws-sdk/client-transcribe';
import { StartTranscriptionRequest } from 'generative-ai-use-cases';
import {
  isOwnedTranscribeAudioKey,
  sanitizeFileName,
  sanitizeTranscribeLanguageOptions,
  transcribeAudioKeyFromUrl,
} from '@generative-ai-use-cases/common';
import {
  createTranscribeJob,
  deleteTranscribeJob,
} from './meetingMinutes/repository';
import {
  MAX_IN_FLIGHT_JOBS,
  isFinished,
  listTranscribeJobsRefreshed,
} from './meetingMinutes/transcribeJobs';

const AUDIO_BUCKET_NAME = process.env.AUDIO_BUCKET_NAME!;

export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const client = new TranscribeClient({});
  const req: StartTranscriptionRequest = request.body ?? {};
  const userId = requireUserSub(request);

  const { audioUrl, speakerLabel, maxSpeakers, languageCode } = req;
  // The browser sends the user's candidate languages; only known codes are
  // used, and a missing or invalid list falls back to Japanese and English
  const languageOptions = sanitizeTranscribeLanguageOptions(
    req.languageOptions
  ) as LanguageCode[];

  // The audio must be one the caller uploaded for transcription.
  const key = transcribeAudioKeyFromUrl(audioUrl ?? '', AUDIO_BUCKET_NAME);
  if (key === null || !isOwnedTranscribeAudioKey(userId, key)) {
    return sendJson(response, 403, { message: 'Forbidden' });
  }

  const inFlight = (await listTranscribeJobsRefreshed(userId)).filter(
    (job) => !isFinished(job.status)
  );
  if (inFlight.length >= MAX_IN_FLIGHT_JOBS) {
    return sendJson(response, 429, {
      message: 'Too many transcription jobs are running',
    });
  }

  const uuid = uuidv4();

  // The record comes first. If it were written after the job started and the
  // write failed, the job would run without being listed, counted or
  // deletable, and the user's retry would start a second one. The count above
  // is read before this write, so it is a soft limit under parallel starts.
  await createTranscribeJob({
    userId,
    jobName: uuid,
    fileName: sanitizeFileName(
      typeof req.fileName === 'string' ? req.fileName : key
    ),
    status: 'QUEUED',
    languageCode,
    speakerLabel: !!speakerLabel,
  });

  const command = new StartTranscriptionJobCommand({
    IdentifyLanguage: !languageCode, // Enable auto-detection when no language specified
    LanguageCode: languageCode ? (languageCode as LanguageCode) : undefined, // Use specified language when provided
    LanguageOptions: !languageCode ? languageOptions : undefined, // Language candidates for auto-detection only
    Media: { MediaFileUri: `s3://${AUDIO_BUCKET_NAME}/${key}` },
    TranscriptionJobName: uuid,
    Settings: {
      ShowSpeakerLabels: speakerLabel,
      MaxSpeakerLabels: speakerLabel ? maxSpeakers : undefined,
    },
    OutputBucketName: process.env.TRANSCRIPT_BUCKET_NAME,
    Tags: [
      {
        Key: 'userId',
        Value: userId,
      },
    ],
  });
  let res;
  try {
    res = await client.send(command);
  } catch (error) {
    // The job did not start, so the record would list a job that never runs
    await deleteTranscribeJob(userId, uuid).catch((deleteError) =>
      console.warn(
        'Failed to remove the record of a job that did not start:',
        deleteError
      )
    );
    throw error;
  }

  return sendJson(response, 200, {
    jobName: res.TranscriptionJob!.TranscriptionJobName,
  });
};
