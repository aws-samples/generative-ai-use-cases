import {
  DeleteCommand,
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  transcribeJobTtlSeconds,
  createTranscribeJob,
  deleteTranscribeJob,
  listTranscribeJobs,
  updateTranscribeJobStatus,
} from '../../lambda/meetingMinutes/repository';

// uuid is ESM only and the repository pulls it in at import time
jest.mock('uuid', () => ({ v7: () => 'test-uuid' }));

const ddbSend = jest.spyOn(DynamoDBDocumentClient.prototype, 'send');

beforeEach(() => {
  ddbSend.mockReset();
  jest.useRealTimers();
});

const item = (jobName: string, createdAt: number, ttl: number) => ({
  id: 'transcribeJob#u1',
  createdDate: `transcribeJob#${jobName}`,
  jobName,
  fileName: `${jobName}.mp3`,
  status: 'COMPLETED',
  speakerLabel: false,
  createdAt,
  ttl,
});

describe('createTranscribeJob', () => {
  test('keys the record by user and expires it with the transcript', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00Z'));
    ddbSend.mockResolvedValueOnce({} as never);

    const job = await createTranscribeJob({
      userId: 'u1',
      jobName: 'job-1',
      fileName: 'a.mp3',
      status: 'IN_PROGRESS',
      speakerLabel: true,
    });

    const command = ddbSend.mock.calls[0][0] as PutCommand;
    const expectedTtl =
      Math.floor(new Date('2026-01-01T00:00:00Z').getTime() / 1000) +
      transcribeJobTtlSeconds();
    expect(command.input.Item).toMatchObject({
      id: 'transcribeJob#u1',
      createdDate: 'transcribeJob#job-1',
      ttl: expectedTtl,
    });
    expect(job.expiresAt).toBe(expectedTtl);
    // One week unless the stack sets a shorter retention
    expect(transcribeJobTtlSeconds()).toBe(604800);
  });

  test('follows the retention days the stack sets', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00Z'));
    process.env.TRANSCRIBE_RETENTION_DAYS = '3';
    ddbSend.mockResolvedValueOnce({} as never);

    try {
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
    } finally {
      delete process.env.TRANSCRIBE_RETENTION_DAYS;
    }
  });

  test.each(['', 'abc', '0', '-2'])(
    'falls back to 7 days for the setting %j',
    (value) => {
      process.env.TRANSCRIBE_RETENTION_DAYS = value;
      try {
        expect(transcribeJobTtlSeconds()).toBe(7 * 24 * 60 * 60);
      } finally {
        delete process.env.TRANSCRIBE_RETENTION_DAYS;
      }
    }
  );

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

  test('never stores transcript text, nor an undefined attribute', async () => {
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
        'ttl',
      ].sort()
    );
  });
});

describe('listTranscribeJobs', () => {
  test('queries only the caller partition, newest first, without expired jobs', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-01-10T00:00:00Z'));
    const now = Math.floor(Date.now() / 1000);
    ddbSend.mockResolvedValueOnce({
      Items: [
        item('old', 1_000, now + 100),
        item('new', 2_000, now + 100),
        // DynamoDB can still return an item after its TTL has passed
        item('expired', 3_000, now - 1),
      ],
    } as never);

    const jobs = await listTranscribeJobs('u1');

    const command = ddbSend.mock.calls[0][0] as QueryCommand;
    expect(command.input.ExpressionAttributeValues).toEqual({
      ':id': 'transcribeJob#u1',
    });
    expect(jobs.map((job) => job.jobName)).toEqual(['new', 'old']);
  });

  test('follows pagination', async () => {
    const far = Math.floor(Date.now() / 1000) + 1000;
    ddbSend
      .mockResolvedValueOnce({
        Items: [item('a', 1, far)],
        LastEvaluatedKey: { id: 'x' },
      } as never)
      .mockResolvedValueOnce({ Items: [item('b', 2, far)] } as never);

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
