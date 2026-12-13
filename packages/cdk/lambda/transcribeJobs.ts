import { v4 as uuidv4 } from 'uuid';
import { Request, Response } from 'express';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  GetTranscriptionJobCommand,
  LanguageCode,
  StartTranscriptionJobCommand,
  TranscribeClient,
} from '@aws-sdk/client-transcribe';
import {
  GetFileUploadSignedUrlRequest,
  GetTranscriptionResponse,
  ListTranscribeJobsResponse,
  StartTranscriptionRequest,
  TranscribeJob,
  Transcript,
} from 'generative-ai-use-cases';
import {
  isOwnedFileKey,
  isOwnedTranscriptionAudioKey,
  objectKeyInBucket,
  sanitizeFileName,
  sanitizeTranscribeLanguageOptions,
  transcriptionAudioKey,
  transcriptionResultKey,
} from '@generative-ai-use-cases/common';
import { requireUserSub, sendJson, sendText } from './utils/http';
import {
  createTranscribeJob,
  deleteTranscribeJob,
  findTranscribeJob,
  listTranscribeJobs,
  updateTranscribeJobStatus,
} from './meetingMinutes/repository';

// Batch transcription of uploaded audio files, and the user's list of those
// jobs on the meeting minutes page. The API routes are in api/routes/transcribe.ts.
//
// - createAudioUploadUrl: a signed URL to upload one audio file
// - startTranscriptionJob: records and starts a job for an uploaded file
// - getTranscriptionResult: the status of a job, and its transcript once done
// - listTranscriptionJobs: the user's jobs, with the status of running ones refreshed
// - deleteTranscriptionJob: removes a finished job, its result and its audio

// Jobs a user may have running at once, so one user cannot flood Transcribe
export const MAX_IN_FLIGHT_JOBS = 10;

// Audio (under transient/) and results (under the user's prefix) live in the
// file bucket (packages/common/src/storage/README.md). Read when used, so the value
// follows the environment of the running function.
const fileBucketName = () => process.env.BUCKET_NAME!;

const isFinished = (status: string): boolean =>
  status === 'COMPLETED' || status === 'FAILED';

// Deletes the audio of a job that has ended. Best effort: a lifecycle rule
// removes whatever this misses. Only the caller's own audio is touched.
const deleteJobAudio = async (
  userId: string,
  mediaFileUri?: string
): Promise<void> => {
  const key = mediaFileUri
    ? objectKeyInBucket(mediaFileUri, fileBucketName())
    : null;
  if (key === null || !isOwnedTranscriptionAudioKey(userId, key)) {
    return;
  }
  try {
    await new S3Client({}).send(
      new DeleteObjectCommand({ Bucket: fileBucketName(), Key: key })
    );
  } catch (error) {
    console.warn('Failed to delete transcription audio:', error);
  }
};

// Records a job's status and, once it has ended, removes its audio
const recordJobStatusAndCleanUp = async ({
  userId,
  jobName,
  status,
  languageCode,
  mediaFileUri,
}: {
  userId: string;
  jobName: string;
  status: string;
  languageCode?: string;
  mediaFileUri?: string;
}): Promise<void> => {
  try {
    await updateTranscribeJobStatus({ userId, jobName, status, languageCode });
  } catch (error) {
    // The list refreshes the status next time; the result must not be lost
    console.warn('Failed to record status of job %s:', jobName, error);
  }
  if (isFinished(status)) {
    await deleteJobAudio(userId, mediaFileUri);
  }
};

// The user's jobs, newest first. Jobs still running are checked against
// Transcribe here, so their status (and the cleanup of their audio) does not
// depend on the browser polling each one.
const listJobsWithRunningRefreshed = async (
  userId: string
): Promise<TranscribeJob[]> => {
  const jobs = await listTranscribeJobs(userId);
  const client = new TranscribeClient({});

  return Promise.all(
    jobs.map(async (job) => {
      if (isFinished(job.status)) return job;
      try {
        const res = await client.send(
          new GetTranscriptionJobCommand({ TranscriptionJobName: job.jobName })
        );
        const status = res.TranscriptionJob?.TranscriptionJobStatus;
        if (!status || status === job.status) return job;
        await recordJobStatusAndCleanUp({
          userId,
          jobName: job.jobName,
          status,
          languageCode: res.TranscriptionJob?.LanguageCode,
          mediaFileUri: res.TranscriptionJob?.Media?.MediaFileUri,
        });
        return { ...job, status };
      } catch (error) {
        console.warn(
          'Failed to refresh transcription job %s:',
          job.jobName,
          error
        );
        return job;
      }
    })
  );
};

// Turns the Transcribe output into paragraphs by speaker
const toTranscripts = (output: {
  results: {
    language_code: string;
    audio_segments: { transcript: string; speaker_label?: string }[];
  };
}): Transcript[] => {
  const rawTranscripts: Transcript[] = output.results.audio_segments.map(
    (item) => ({
      speakerLabel: item.speaker_label,
      transcript: item.transcript,
    })
  );
  // If the speaker is continuous, merge them
  return rawTranscripts
    .reduce((prev, item) => {
      if (
        prev.length === 0 ||
        item.speakerLabel !== prev[prev.length - 1].speakerLabel
      ) {
        prev.push({
          speakerLabel: item.speakerLabel,
          transcript: item.transcript,
        });
      } else {
        prev[prev.length - 1].transcript += ' ' + item.transcript;
      }
      return prev;
    }, [] as Transcript[])
    .map((item) => ({
      ...item,
      // There is a space between phrases; Japanese and Chinese are written
      // without spaces between words, so remove it for them
      transcript: ['ja-JP', 'zh-CN'].includes(output.results.language_code)
        ? item.transcript.replace(/ /g, '')
        : item.transcript,
    }));
};

// POST /transcribe/url
export const createAudioUploadUrl = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userSub = requireUserSub(request);
  const req: Partial<GetFileUploadSignedUrlRequest> = request.body ?? {};
  const fileName =
    typeof req.filename === 'string' && req.filename !== ''
      ? req.filename
      : `file.${req.mediaFormat ?? 'bin'}`;

  // The key is chosen here, under the transcription audio prefix, which
  // expires on its own. No route serves the audio back.
  const command = new PutObjectCommand({
    Bucket: fileBucketName(),
    Key: transcriptionAudioKey(userSub, uuidv4(), fileName),
  });

  const signedUrl = await getSignedUrl(new S3Client({}), command, {
    expiresIn: 3600,
  });

  return sendText(response, 200, signedUrl);
};

// POST /transcribe/start
export const startTranscriptionJob = async (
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
  const key = objectKeyInBucket(audioUrl ?? '', fileBucketName());
  if (key === null || !isOwnedTranscriptionAudioKey(userId, key)) {
    return sendJson(response, 403, { message: 'Forbidden' });
  }

  const running = (await listJobsWithRunningRefreshed(userId)).filter(
    (job) => !isFinished(job.status)
  );
  if (running.length >= MAX_IN_FLIGHT_JOBS) {
    return sendJson(response, 429, {
      message: 'Too many transcription jobs are running',
    });
  }

  const jobName = uuidv4();

  // The record comes first. If it were written after the job started and the
  // write failed, the job would run without being listed, counted or
  // deletable, and the user's retry would start a second one. The count above
  // is read before this write, so it is a soft limit under parallel starts.
  await createTranscribeJob({
    userId,
    jobName,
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
    Media: { MediaFileUri: `s3://${fileBucketName()}/${key}` },
    TranscriptionJobName: jobName,
    Settings: {
      ShowSpeakerLabels: speakerLabel,
      MaxSpeakerLabels: speakerLabel ? maxSpeakers : undefined,
    },
    OutputBucketName: fileBucketName(),
    OutputKey: transcriptionResultKey(userId, jobName),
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
    await deleteTranscribeJob(userId, jobName).catch((deleteError) =>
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

// GET /transcribe/result/:jobName
export const getTranscriptionResult = async (
  request: Request,
  response: Response
): Promise<void> => {
  const s3Client = new S3Client({});
  const jobName = request.params.jobName;
  const userId = requireUserSub(request);

  // The record under the caller's sub is what makes the job theirs. A job
  // name from another user, or one started before records existed, finds
  // nothing.
  const job = await findTranscribeJob(userId, jobName);
  if (!job) {
    return sendJson(response, 404, { message: 'Transcription job not found' });
  }

  // Transcribe deletes a job 90 days after it was created; the result in the
  // file bucket stays. Without the job, the result itself tells whether the
  // job completed.
  let status: string | undefined;
  let mediaFileUri: string | undefined;
  try {
    const res = await new TranscribeClient({}).send(
      new GetTranscriptionJobCommand({ TranscriptionJobName: jobName })
    );
    status = res.TranscriptionJob?.TranscriptionJobStatus;
    mediaFileUri = res.TranscriptionJob?.Media?.MediaFileUri;
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name !== 'NotFoundException' && name !== 'BadRequestException') {
      throw error;
    }
    status = job.status === 'FAILED' ? 'FAILED' : 'COMPLETED';
  }

  if (status !== 'COMPLETED') {
    if (status && isFinished(status)) {
      await recordJobStatusAndCleanUp({
        userId,
        jobName,
        status,
        mediaFileUri,
      });
    }
    return sendJson(response, 200, { status });
  }

  // Read from the caller's own prefix rather than from the URI Transcribe
  // reports. A job started before results were kept there finds nothing and
  // is treated like an expired one.
  const key = transcriptionResultKey(userId, jobName);
  if (!isOwnedFileKey(userId, key)) {
    return sendJson(response, 403, { message: 'Forbidden' });
  }
  let s3Result;
  try {
    s3Result = await s3Client.send(
      new GetObjectCommand({ Bucket: fileBucketName(), Key: key })
    );
  } catch (error) {
    // The result expired or was deleted. The job still exists in Transcribe,
    // but nothing in the app can reach its result any more, so the entry
    // leaves the job list instead of staying there as a dead "Show result".
    if ((error as { name?: string }).name === 'NoSuchKey') {
      await deleteTranscribeJob(userId, jobName).catch((deleteError) =>
        console.warn(
          'Failed to remove an expired job entry %s:',
          jobName,
          deleteError
        )
      );
      return sendJson(response, 404, {
        message: 'The transcription result is no longer available',
      });
    }
    throw error;
  }
  const output = JSON.parse(await s3Result.Body!.transformToString());

  // Record the result and drop the audio now that the job has ended
  await recordJobStatusAndCleanUp({
    userId,
    jobName,
    status,
    languageCode: output.results.language_code,
    mediaFileUri,
  });

  const transcription: GetTranscriptionResponse = {
    status,
    languageCode: output.results.language_code,
    transcripts: toTranscripts(output),
  };

  return sendJson(response, 200, transcription);
};

// GET /transcribe/jobs
export const listTranscriptionJobs = async (
  request: Request,
  response: Response
): Promise<void> => {
  const jobs = await listJobsWithRunningRefreshed(requireUserSub(request));
  const body: ListTranscribeJobsResponse = { jobs };
  return sendJson(response, 200, body);
};

// DELETE /transcribe/jobs/:jobName
//
// Deletes a job record and its output. Only a job with a record under the
// caller's sub can be deleted, so a job name from another user finds nothing.
export const deleteTranscriptionJob = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId = requireUserSub(request);
  const jobName = request.params.jobName;

  const job = await findTranscribeJob(userId, jobName);
  if (!job) {
    return sendJson(response, 404, { message: 'Transcription job not found' });
  }

  // Audio the job did not clean up is still in the bucket; read where it is
  let mediaFileUri: string | undefined;
  try {
    const res = await new TranscribeClient({}).send(
      new GetTranscriptionJobCommand({ TranscriptionJobName: jobName })
    );
    mediaFileUri = res.TranscriptionJob?.Media?.MediaFileUri;
    // A running job would write its result after the delete, and nothing
    // would remove it. Transcribe's own status is the one to trust: the
    // stored one is only as fresh as the last list.
    const status = res.TranscriptionJob?.TranscriptionJobStatus;
    if (status && !isFinished(status)) {
      return sendJson(response, 409, {
        message: 'The transcription job is still running',
      });
    }
  } catch (error) {
    // Only a job Transcribe no longer knows can go on. Any other failure (a
    // throttle, a network error) leaves its state unknown, and deleting the
    // record of a job that may still be running would orphan its result.
    // The job name is an argument, not part of the format string.
    const name = (error as { name?: string }).name;
    if (name !== 'NotFoundException' && name !== 'BadRequestException') {
      console.warn('Failed to read transcription job %s:', jobName, error);
      return sendJson(response, 503, {
        message: 'The state of the transcription job could not be read',
      });
    }
  }
  await deleteJobAudio(userId, mediaFileUri);

  await new S3Client({}).send(
    new DeleteObjectCommand({
      Bucket: fileBucketName(),
      Key: transcriptionResultKey(userId, jobName),
    })
  );
  await deleteTranscribeJob(userId, jobName);

  return sendText(response, 204);
};
