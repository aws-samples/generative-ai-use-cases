import {
  DeleteCommand,
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  createTranscribeJob,
  deleteTranscribeJob,
  fileExpirationDays,
  listTranscribeJobs,
  updateTranscribeJobStatus,
} from '../../lambda/meetingMinutes/repository';

// uuid is ESM only and the repository pulls it in at import time
jest.mock('uuid', () => ({ v7: () => 'test-uuid' }));

const ddbSend = jest.spyOn(DynamoDBDocumentClient.prototype, 'send');

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(() => {
  ddbSend.mockReset();
  jest.useRealTimers();
  delete process.env.FILE_EXPIRATION_DAYS;
});

afterAll(() => {
  delete process.env.FILE_EXPIRATION_DAYS;
});

const item = (jobName: string, createdAt: number) => ({
  id: 'transcribeJob#u1',
  createdDate: `transcribeJob#${jobName}`,
  jobName,
  fileName: `${jobName}.mp3`,
  status: 'COMPLETED',
  speakerLabel: false,
  createdAt,
});

describe('fileExpirationDays', () => {
  test.each(['', 'abc', '0', '-2', '1.5'])(
    'treats the setting %j as not set',
    (value) => {
      process.env.FILE_EXPIRATION_DAYS = value;
      expect(fileExpirationDays()).toBeUndefined();
    }
  );

  test('reads whole days', () => {
    process.env.FILE_EXPIRATION_DAYS = '30';
    expect(fileExpirationDays()).toBe(30);
  });
});

describe('createTranscribeJob', () => {
  test('keys the record by user and keeps it when files do not expire', async () => {
    ddbSend.mockResolvedValueOnce({} as never);

    const job = await createTranscribeJob({
      userId: 'u1',
      jobName: 'job-1',
      fileName: 'a.mp3',
      status: 'IN_PROGRESS',
      speakerLabel: true,
    });

    const command = ddbSend.mock.calls[0][0] as PutCommand;
    expect(command.input.Item).toMatchObject({
      id: 'transcribeJob#u1',
      createdDate: 'transcribeJob#job-1',
    });
    expect(job.expiresAt).toBeUndefined();
  });

  test('shows when the result expires under fileExpirationDays', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00Z'));
    process.env.FILE_EXPIRATION_DAYS = '3';
    ddbSend.mockResolvedValueOnce({} as never);

    const job = await createTranscribeJob({
      userId: 'u1',
      jobName: 'job-1',
      fileName: 'a.mp3',
      status: 'IN_PROGRESS',
      speakerLabel: false,
    });

    const created = Math.floor(
      new Date('2026-01-01T00:00:00Z').getTime() / 1000
    );
    expect(job.expiresAt).toBe(created + 3 * 24 * 60 * 60);
  });

  test('stores the language when one was chosen', async () => {
    ddbSend.mockResolvedValueOnce({} as never);

    await createTranscribeJob({
      userId: 'u1',
      jobName: 'job-1',
      fileName: 'a.mp3',
      status: 'IN_PROGRESS',
      languageCode: 'ja-JP',
      speakerLabel: false,
    });

    const stored = (ddbSend.mock.calls[0][0] as PutCommand).input.Item!;
    expect(stored.languageCode).toBe('ja-JP');
  });

  test('stores neither transcript text, an expiry, nor an undefined attribute', async () => {
    // The expiry follows the current setting, so it is not stored
    process.env.FILE_EXPIRATION_DAYS = '3';
    ddbSend.mockResolvedValueOnce({} as never);

    await createTranscribeJob({
      userId: 'u1',
      jobName: 'job-1',
      fileName: 'a.mp3',
      status: 'IN_PROGRESS',
      speakerLabel: false,
    });

    // DocumentClient rejects `undefined`, so no language means no attribute
    const stored = (ddbSend.mock.calls[0][0] as PutCommand).input.Item!;
    expect(Object.keys(stored).sort()).toEqual(
      [
        'createdAt',
        'createdDate',
        'fileName',
        'id',
        'jobName',
        'speakerLabel',
        'status',
      ].sort()
    );
  });
});

describe('listTranscribeJobs', () => {
  test('queries only the caller partition, newest first', async () => {
    ddbSend.mockResolvedValueOnce({
      Items: [item('old', 1_000), item('new', 2_000)],
    } as never);

    const jobs = await listTranscribeJobs('u1');

    const command = ddbSend.mock.calls[0][0] as QueryCommand;
    expect(command.input.ExpressionAttributeValues).toEqual({
      ':id': 'transcribeJob#u1',
    });
    expect(jobs.map((job) => job.jobName)).toEqual(['new', 'old']);
    // Nothing expires without fileExpirationDays
    expect(ddbSend).toHaveBeenCalledTimes(1);
  });

  test('drops and deletes jobs past fileExpirationDays', async () => {
    const now = new Date('2026-01-10T00:00:00Z').getTime();
    jest.useFakeTimers().setSystemTime(now);
    process.env.FILE_EXPIRATION_DAYS = '3';
    ddbSend
      .mockResolvedValueOnce({
        Items: [
          item('recent', now - DAY_MS),
          item('expired', now - 4 * DAY_MS),
        ],
      } as never)
      .mockResolvedValueOnce({} as never);

    const jobs = await listTranscribeJobs('u1');

    expect(jobs.map((job) => job.jobName)).toEqual(['recent']);
    const deleted = ddbSend.mock.calls[1][0] as DeleteCommand;
    expect(deleted.input.Key).toEqual({
      id: 'transcribeJob#u1',
      createdDate: 'transcribeJob#expired',
    });
  });

  test('applies a shorter setting to jobs recorded before it', async () => {
    // The bucket's lifecycle rule applies to existing results too
    const now = new Date('2026-01-10T00:00:00Z').getTime();
    jest.useFakeTimers().setSystemTime(now);
    process.env.FILE_EXPIRATION_DAYS = '1';
    ddbSend
      .mockResolvedValueOnce({ Items: [item('a', now - 2 * DAY_MS)] } as never)
      .mockResolvedValueOnce({} as never);

    expect(await listTranscribeJobs('u1')).toEqual([]);
  });

  test('still lists the rest when deleting an expired job fails', async () => {
    const now = new Date('2026-01-10T00:00:00Z').getTime();
    jest.useFakeTimers().setSystemTime(now);
    process.env.FILE_EXPIRATION_DAYS = '3';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    ddbSend
      .mockResolvedValueOnce({
        Items: [item('recent', now), item('expired', now - 4 * DAY_MS)],
      } as never)
      .mockRejectedValueOnce(new Error('throttled') as never);

    const jobs = await listTranscribeJobs('u1');

    expect(jobs.map((job) => job.jobName)).toEqual(['recent']);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test('follows pagination', async () => {
    ddbSend
      .mockResolvedValueOnce({
        Items: [item('a', 1)],
        LastEvaluatedKey: { id: 'x' },
      } as never)
      .mockResolvedValueOnce({ Items: [item('b', 2)] } as never);

    const jobs = await listTranscribeJobs('u1');

    expect(ddbSend).toHaveBeenCalledTimes(2);
    expect(jobs).toHaveLength(2);
  });
});

describe('updateTranscribeJobStatus', () => {
  test('only updates a record that exists', async () => {
    ddbSend.mockResolvedValueOnce({} as never);

    await updateTranscribeJobStatus({
      userId: 'u1',
      jobName: 'job-1',
      status: 'COMPLETED',
    });

    const command = ddbSend.mock.calls[0][0] as UpdateCommand;
    expect(command.input.ConditionExpression).toBe('attribute_exists(id)');
  });

  test('leaves a job with no record alone', async () => {
    ddbSend.mockRejectedValueOnce(
      Object.assign(new Error('no'), {
        name: 'ConditionalCheckFailedException',
      }) as never
    );

    await expect(
      updateTranscribeJobStatus({
        userId: 'u1',
        jobName: 'legacy',
        status: 'COMPLETED',
      })
    ).resolves.toBeUndefined();
  });

  test('passes other failures on', async () => {
    ddbSend.mockRejectedValueOnce(new Error('throttled') as never);

    await expect(
      updateTranscribeJobStatus({
        userId: 'u1',
        jobName: 'job-1',
        status: 'COMPLETED',
      })
    ).rejects.toThrow('throttled');
  });
});

describe('deleteTranscribeJob', () => {
  test('deletes by the caller partition and job name', async () => {
    ddbSend.mockResolvedValueOnce({} as never);

    await deleteTranscribeJob('u1', 'job-1');

    const command = ddbSend.mock.calls[0][0] as DeleteCommand;
    expect(command.input.Key).toEqual({
      id: 'transcribeJob#u1',
      createdDate: 'transcribeJob#job-1',
    });
  });
});
