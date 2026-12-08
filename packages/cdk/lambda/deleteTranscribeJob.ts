import { Request, Response } from 'express';
import {
  TranscribeClient,
  GetTranscriptionJobCommand,
} from '@aws-sdk/client-transcribe';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { requireUserSub, sendJson, sendText } from './utils/http';
import {
  deleteTranscribeJob,
  findTranscribeJob,
} from './meetingMinutes/repository';
import { deleteJobAudio, isFinished } from './meetingMinutes/transcribeJobs';

// Deletes a job record and its output. Only a job with a record under the
// caller's sub can be deleted, so a job name from another user finds nothing.
export const handler = async (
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

  // Transcribe writes the result to `<job name>.json` in the output bucket
  await new S3Client({}).send(
    new DeleteObjectCommand({
      Bucket: process.env.TRANSCRIPT_BUCKET_NAME,
      Key: `${jobName}.json`,
    })
  );
  await deleteTranscribeJob(userId, jobName);

  return sendText(response, 204);
};
