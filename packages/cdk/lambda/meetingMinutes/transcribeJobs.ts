import {
  GetTranscriptionJobCommand,
  TranscribeClient,
} from '@aws-sdk/client-transcribe';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { TranscribeJob } from 'generative-ai-use-cases';
import {
  isOwnedTranscribeAudioKey,
  parseS3ObjectUrl,
} from '@generative-ai-use-cases/common';
import { listTranscribeJobs, updateTranscribeJobStatus } from './repository';

// Shared by the transcription handlers: what happens to a job record and its
// audio once Transcribe reports the job has ended.

// Jobs a user may have running at once, so one user cannot flood Transcribe
export const MAX_IN_FLIGHT_JOBS = 10;

export const isFinished = (status: string): boolean =>
  status === 'COMPLETED' || status === 'FAILED';

// Deletes the audio of a job that has ended. Best effort: the bucket lifecycle
// rule removes whatever this misses. Only the caller's own audio is touched.
export const deleteJobAudio = async (
  userId: string,
  mediaFileUri?: string
): Promise<void> => {
  const audioBucket = process.env.AUDIO_BUCKET_NAME;
  const location = mediaFileUri ? parseS3ObjectUrl(mediaFileUri) : null;
  if (
    !audioBucket ||
    !location ||
    location.bucket !== audioBucket ||
    !isOwnedTranscribeAudioKey(userId, location.key)
  ) {
    return;
  }
  try {
    await new S3Client({}).send(
      new DeleteObjectCommand({ Bucket: audioBucket, Key: location.key })
    );
  } catch (error) {
    console.warn('Failed to delete transcription audio:', error);
  }
};

// Records a job's status and, once it has ended, removes its audio
export const settleJob = async ({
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
export const listTranscribeJobsRefreshed = async (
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
        await settleJob({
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
