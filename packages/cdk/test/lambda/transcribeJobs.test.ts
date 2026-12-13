// The handlers read these at load time.
process.env.BUCKET_NAME = 'file-bucket';
process.env.AWS_REGION = 'us-east-1';

import {
  deleteTranscriptionJob,
  getTranscriptionResult,
  listTranscriptionJobs,
  startTranscriptionJob,
} from '../../lambda/transcribeJobs';
import * as repository from '../../lambda/meetingMinutes/repository';
import { InvokeParams, invokeHandler } from './api/testApp';

// Job records and audio cleanup around the transcription handlers. The route
// wiring is covered by api/routes-services.test.ts.

jest.mock('../../lambda/meetingMinutes/repository');
jest.mock('uuid', () => ({ v4: () => 'test-job' }));

const mockTranscribeSend = jest.fn();
jest.mock('@aws-sdk/client-transcribe', () => {
  const actual = jest.requireActual('@aws-sdk/client-transcribe');
  return {
    ...actual,
    TranscribeClient: jest
      .fn()
      .mockImplementation(() => ({ send: mockTranscribeSend })),
  };
});

const mockS3Send = jest.fn();
jest.mock('@aws-sdk/client-s3', () => {
  const actual = jest.requireActual('@aws-sdk/client-s3');
  return {
    ...actual,
    S3Client: jest.fn().mockImplementation(() => ({ send: mockS3Send })),
  };
});

const mocked = jest.mocked(repository);

const AUDIO_KEY = 'transient/transcription-audio/alice/u/audio.mp3';
const AUDIO_URI = `s3://file-bucket/${AUDIO_KEY}`;
const resultKey = (jobName: string) =>
  `users/alice/transcriptions/${jobName}.json`;

const job = {
  jobName: 'job-1',
  fileName: 'a.mp3',
  status: 'IN_PROGRESS',
  speakerLabel: false,
  createdAt: 1_700_000_000_000,
  expiresAt: 1_700_604_800,
};

const event = (params: Partial<InvokeParams>): InvokeParams => ({
  method: 'GET',
  user: 'alice',
  sub: 'alice',
  headers: { authorization: 'token' },
  ...params,
});

/** Keys the handlers asked S3 to delete, as `bucket/key`. */
const deleted = () =>
  mockS3Send.mock.calls
    .map(([command]) => command.input)
    .map((input) => `${input.Bucket}/${input.Key}`);

beforeEach(() => {
  // Not `resetAllMocks`: it would also drop the client implementations the
  // module factories above provide.
  jest.clearAllMocks();
  mockTranscribeSend.mockReset();
  mockS3Send.mockReset();
  Object.values(mocked).forEach((fn) => {
    if (jest.isMockFunction(fn)) fn.mockReset();
  });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mocked.listTranscribeJobs.mockResolvedValue([]);
});

describe('startTranscription', () => {
  const start = (body: object) =>
    invokeHandler(
      startTranscriptionJob,
      event({ method: 'POST', body: { speakerLabel: false, ...body } })
    );

  test('refuses a new job while too many are running', async () => {
    mocked.listTranscribeJobs.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => ({ ...job, jobName: `job-${i}` }))
    );
    // Transcribe still reports every one of them as running
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: { TranscriptionJobStatus: 'IN_PROGRESS' },
    });

    const res = await start({ audioUrl: AUDIO_URI });

    expect(res.statusCode).toBe(429);
    expect(mocked.createTranscribeJob).not.toHaveBeenCalled();
  });

  test('does not count finished jobs against the limit', async () => {
    mocked.listTranscribeJobs.mockResolvedValue(
      Array.from({ length: 10 }, (_, i) => ({
        ...job,
        jobName: `job-${i}`,
        status: 'COMPLETED',
      }))
    );
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: { TranscriptionJobName: 'test-job' },
    });

    expect((await start({ audioUrl: AUDIO_URI })).statusCode).toBe(200);
  });

  test('records the job before it starts, so a failed record never leaves a running job', async () => {
    mocked.createTranscribeJob.mockRejectedValue(new Error('ddb down'));

    const res = await start({ audioUrl: AUDIO_URI });

    expect(res.statusCode).toBe(500);
    expect(mockTranscribeSend).not.toHaveBeenCalled();
  });

  test('removes the record when Transcribe does not start the job', async () => {
    mockTranscribeSend.mockRejectedValue(new Error('throttled'));

    const res = await start({ audioUrl: AUDIO_URI });

    expect(res.statusCode).toBe(500);
    expect(mocked.createTranscribeJob).toHaveBeenCalledTimes(1);
    expect(mocked.deleteTranscribeJob).toHaveBeenCalledWith(
      'alice',
      'test-job'
    );
  });

  test('reads the audio from and writes the result to the caller prefix', async () => {
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: { TranscriptionJobName: 'test-job' },
    });

    expect((await start({ audioUrl: AUDIO_URI })).statusCode).toBe(200);

    const input = mockTranscribeSend.mock.calls[0][0].input;
    expect(input.Media).toEqual({ MediaFileUri: AUDIO_URI });
    expect(input.OutputBucketName).toBe('file-bucket');
    expect(input.OutputKey).toBe(resultKey('test-job'));
  });

  test.each([
    // Another user's audio
    's3://file-bucket/transient/transcription-audio/bob/u/audio.mp3',
    // The caller's attachment, not audio uploaded for a job
    's3://file-bucket/users/alice/attachments/u/a.mp3',
    // The audio bucket of earlier versions
    's3://audio-bucket/alice/u/audio.mp3',
  ])('refuses to transcribe %s', async (audioUrl) => {
    expect((await start({ audioUrl })).statusCode).toBe(403);
    expect(mocked.createTranscribeJob).not.toHaveBeenCalled();
  });

  test('names the job after the upload, or after the key without a name', async () => {
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: { TranscriptionJobName: 'test-job' },
    });

    await start({ audioUrl: AUDIO_URI, fileName: '../minutes.mp3' });
    await start({ audioUrl: AUDIO_URI, fileName: 42 });

    expect(mocked.createTranscribeJob.mock.calls[0][0].fileName).toBe(
      'minutes.mp3'
    );
    // A name that is not a string falls back instead of failing the request
    expect(mocked.createTranscribeJob.mock.calls[1][0].fileName).toBe(
      'audio.mp3'
    );
  });
});

describe('getTranscription', () => {
  const result = () =>
    invokeHandler(
      getTranscriptionResult,
      event({ path: { jobName: 'test-job' } })
    );

  beforeEach(() => {
    mocked.findTranscribeJob.mockResolvedValue({
      ...job,
      jobName: 'test-job',
    });
  });

  const completedJob = {
    TranscriptionJobStatus: 'COMPLETED',
    Tags: [{ Key: 'userId', Value: 'alice' }],
    Media: { MediaFileUri: AUDIO_URI },
    Transcript: {
      TranscriptFileUri: 'https://s3.amazonaws.com/bucket/out.json',
    },
  };
  const output = (languageCode: string) => ({
    Body: {
      transformToString: async () =>
        JSON.stringify({
          results: {
            language_code: languageCode,
            audio_segments: [{ transcript: 'hi' }],
          },
        }),
    },
  });

  test('records the result and deletes the audio once the job completes', async () => {
    mockTranscribeSend.mockResolvedValue({ TranscriptionJob: completedJob });
    mockS3Send.mockResolvedValue(output('en-US'));

    const res = await result();

    expect(res.statusCode).toBe(200);
    // Read from the caller's prefix, not from the URI Transcribe reports
    expect(mockS3Send.mock.calls[0][0].input).toEqual({
      Bucket: 'file-bucket',
      Key: resultKey('test-job'),
    });
    expect(mocked.updateTranscribeJobStatus).toHaveBeenCalledWith({
      userId: 'alice',
      jobName: 'test-job',
      status: 'COMPLETED',
      languageCode: 'en-US',
    });
    expect(deleted()).toContain(`file-bucket/${AUDIO_KEY}`);
  });

  test('still returns the transcript when the status cannot be recorded', async () => {
    mockTranscribeSend.mockResolvedValue({ TranscriptionJob: completedJob });
    mockS3Send.mockResolvedValue(output('en-US'));
    mocked.updateTranscribeJobStatus.mockRejectedValue(new Error('ddb down'));

    const res = await result();

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).transcripts).toEqual([{ transcript: 'hi' }]);
  });

  test('deletes the audio of a failed job', async () => {
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: { ...completedJob, TranscriptionJobStatus: 'FAILED' },
    });
    mockS3Send.mockResolvedValue({});

    const res = await result();

    expect(JSON.parse(res.body)).toEqual({ status: 'FAILED' });
    expect(deleted()).toEqual([`file-bucket/${AUDIO_KEY}`]);
  });

  test('never deletes audio outside the caller own audio prefix', async () => {
    mockS3Send.mockResolvedValue({});
    for (const uri of [
      // Another user's audio
      'file-bucket/transient/transcription-audio/bob/u/audio.mp3',
      // A chat attachment of the caller
      'file-bucket/users/alice/attachments/u/a.mp3',
      // The caller's result
      `file-bucket/${resultKey('test-job')}`,
      // The caller's audio path, but another bucket
      `other-bucket/${AUDIO_KEY}`,
      // The audio bucket of earlier versions
      'audio-bucket/alice/u/audio.mp3',
    ]) {
      mockTranscribeSend.mockResolvedValue({
        TranscriptionJob: {
          ...completedJob,
          TranscriptionJobStatus: 'FAILED',
          Media: { MediaFileUri: `s3://${uri}` },
        },
      });
      await result();
    }

    expect(deleted()).toEqual([]);
  });

  test('answers 404 and drops the list entry when the result file has expired', async () => {
    mocked.deleteTranscribeJob.mockResolvedValue(undefined);
    mockTranscribeSend.mockResolvedValue({ TranscriptionJob: completedJob });
    mockS3Send.mockRejectedValue(
      Object.assign(new Error('gone'), { name: 'NoSuchKey' })
    );

    const res = await result();

    expect(res.statusCode).toBe(404);
    // The entry would otherwise offer "Show result" for ever
    expect(mocked.deleteTranscribeJob).toHaveBeenCalledWith(
      'alice',
      'test-job'
    );
    expect(mocked.updateTranscribeJobStatus).not.toHaveBeenCalled();
  });

  test('answers 404 even when the list entry cannot be removed', async () => {
    mockTranscribeSend.mockResolvedValue({ TranscriptionJob: completedJob });
    mockS3Send.mockRejectedValue(
      Object.assign(new Error('gone'), { name: 'NoSuchKey' })
    );
    mocked.deleteTranscribeJob.mockRejectedValue(new Error('ddb down'));

    expect((await result()).statusCode).toBe(404);
  });

  test('leaves a running job alone', async () => {
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: {
        ...completedJob,
        TranscriptionJobStatus: 'IN_PROGRESS',
      },
    });

    await result();

    expect(mocked.updateTranscribeJobStatus).not.toHaveBeenCalled();
    expect(mockS3Send).not.toHaveBeenCalled();
  });

  test('answers 404 without a record of the job under the caller', async () => {
    // Another user's job name, or a job started before records existed
    mocked.findTranscribeJob.mockResolvedValue(null);

    const res = await result();

    expect(res.statusCode).toBe(404);
    expect(mocked.findTranscribeJob).toHaveBeenCalledWith('alice', 'test-job');
    expect(mockTranscribeSend).not.toHaveBeenCalled();
    expect(mockS3Send).not.toHaveBeenCalled();
  });

  test.each(['BadRequestException', 'NotFoundException'])(
    'reads the result once Transcribe has deleted the job (%s)',
    async (name) => {
      // Transcribe deletes jobs after 90 days; the result stays
      mockTranscribeSend.mockRejectedValue(
        Object.assign(new Error("The requested job couldn't be found"), {
          name,
        })
      );
      mockS3Send.mockResolvedValue(output('ja-JP'));

      const res = await result();

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body).transcripts).toEqual([{ transcript: 'hi' }]);
      expect(mockS3Send.mock.calls[0][0].input).toEqual({
        Bucket: 'file-bucket',
        Key: resultKey('test-job'),
      });
    }
  );

  test('keeps a failed job failed once Transcribe has deleted it', async () => {
    mocked.findTranscribeJob.mockResolvedValue({
      ...job,
      jobName: 'test-job',
      status: 'FAILED',
    });
    mockTranscribeSend.mockRejectedValue(
      Object.assign(new Error('gone'), { name: 'BadRequestException' })
    );

    const res = await result();

    expect(JSON.parse(res.body)).toEqual({ status: 'FAILED' });
    expect(mockS3Send).not.toHaveBeenCalled();
  });

  test('passes other Transcribe failures on', async () => {
    mockTranscribeSend.mockRejectedValue(
      Object.assign(new Error('slow down'), { name: 'LimitExceededException' })
    );

    expect((await result()).statusCode).toBe(500);
    expect(mockS3Send).not.toHaveBeenCalled();
  });
});

describe('deleteTranscribeJob', () => {
  const remove = () =>
    invokeHandler(
      deleteTranscriptionJob,
      event({ method: 'DELETE', path: { jobName: 'job-1' } })
    );
  const finishedJob = { ...job, status: 'COMPLETED' };

  test('deletes the result, the remaining audio and the record', async () => {
    mocked.findTranscribeJob.mockResolvedValue(finishedJob);
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: {
        TranscriptionJobStatus: 'COMPLETED',
        Media: { MediaFileUri: AUDIO_URI },
      },
    });
    mockS3Send.mockResolvedValue({});

    const res = await remove();

    expect(res.statusCode).toBe(204);
    expect(deleted()).toEqual([
      `file-bucket/${AUDIO_KEY}`,
      `file-bucket/${resultKey('job-1')}`,
    ]);
    expect(mocked.deleteTranscribeJob).toHaveBeenCalledWith('alice', 'job-1');
  });

  test('changes nothing while Transcribe says the job is running', async () => {
    // The stored status is stale: it says COMPLETED
    mocked.findTranscribeJob.mockResolvedValue(finishedJob);
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: {
        TranscriptionJobStatus: 'IN_PROGRESS',
        Media: { MediaFileUri: AUDIO_URI },
      },
    });

    const res = await remove();

    expect(res.statusCode).toBe(409);
    expect(mockS3Send).not.toHaveBeenCalled();
    expect(mocked.deleteTranscribeJob).not.toHaveBeenCalled();
  });

  test('changes nothing when the state of the job cannot be read', async () => {
    mocked.findTranscribeJob.mockResolvedValue(finishedJob);
    mockTranscribeSend.mockRejectedValue(
      Object.assign(new Error('slow down'), { name: 'LimitExceededException' })
    );

    const res = await remove();

    expect(res.statusCode).toBe(503);
    expect(mockS3Send).not.toHaveBeenCalled();
    expect(mocked.deleteTranscribeJob).not.toHaveBeenCalled();
  });

  test('goes on when Transcribe no longer knows the job', async () => {
    mocked.findTranscribeJob.mockResolvedValue(finishedJob);
    mockTranscribeSend.mockRejectedValue(
      Object.assign(new Error('no job'), { name: 'NotFoundException' })
    );
    mockS3Send.mockResolvedValue({});

    const res = await remove();

    expect(res.statusCode).toBe(204);
    expect(deleted()).toEqual([`file-bucket/${resultKey('job-1')}`]);
    expect(mocked.deleteTranscribeJob).toHaveBeenCalledWith('alice', 'job-1');
  });
});

describe('listTranscribeJobs', () => {
  test('lists without calling Transcribe when every job has ended', async () => {
    mocked.listTranscribeJobs.mockResolvedValue([
      { ...job, status: 'COMPLETED' },
    ]);

    const res = await invokeHandler(listTranscriptionJobs, event({}));

    expect(JSON.parse(res.body)).toEqual({
      jobs: [{ ...job, status: 'COMPLETED' }],
    });
    expect(mockTranscribeSend).not.toHaveBeenCalled();
  });

  test('refreshes a running job and cleans up when it ended', async () => {
    mocked.listTranscribeJobs.mockResolvedValue([job]);
    mockTranscribeSend.mockResolvedValue({
      TranscriptionJob: {
        TranscriptionJobStatus: 'COMPLETED',
        LanguageCode: 'en-US',
        Media: { MediaFileUri: AUDIO_URI },
      },
    });
    mockS3Send.mockResolvedValue({});

    const res = await invokeHandler(listTranscriptionJobs, event({}));

    expect(JSON.parse(res.body).jobs[0].status).toBe('COMPLETED');
    expect(mocked.updateTranscribeJobStatus).toHaveBeenCalledWith({
      userId: 'alice',
      jobName: 'job-1',
      status: 'COMPLETED',
      languageCode: 'en-US',
    });
    expect(deleted()).toEqual([`file-bucket/${AUDIO_KEY}`]);
  });

  test('keeps listing when one job cannot be refreshed', async () => {
    mocked.listTranscribeJobs.mockResolvedValue([job]);
    mockTranscribeSend.mockRejectedValue(new Error('throttled'));

    const res = await invokeHandler(listTranscriptionJobs, event({}));

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).jobs).toEqual([job]);
  });
});
