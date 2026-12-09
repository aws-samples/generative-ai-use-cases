import {
  MeetingMinutesCustomPrompt,
  TranscribeJob,
} from 'generative-ai-use-cases';
import { DEFAULT_TRANSCRIBE_RETENTION_DAYS } from '@generative-ai-use-cases/common';
import { v7 as uuidv7 } from 'uuid';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';

const TABLE_NAME: string = process.env.TABLE_NAME!;
const dynamoDb = new DynamoDBClient({});
const dynamoDbDocument = DynamoDBDocumentClient.from(dynamoDb);

export const findMeetingMinutesCustomPromptById = async (
  _userId: string,
  _meetingMinutesCustomPromptId: string
): Promise<MeetingMinutesCustomPrompt | null> => {
  const userId = `meetingMinutesCustomPrompt#${_userId}`;
  const meetingMinutesCustomPromptId = `meetingMinutesCustomPrompt#${_meetingMinutesCustomPromptId}`;
  const res = await dynamoDbDocument.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: '#id = :id',
      FilterExpression:
        '#meetingMinutesCustomPromptId = :meetingMinutesCustomPromptId',
      ExpressionAttributeNames: {
        '#id': 'id',
        '#meetingMinutesCustomPromptId': 'meetingMinutesCustomPromptId',
      },
      ExpressionAttributeValues: {
        ':id': userId,
        ':meetingMinutesCustomPromptId': meetingMinutesCustomPromptId,
      },
    })
  );

  if (!res.Items || res.Items.length === 0) {
    return null;
  } else {
    return res.Items[0] as MeetingMinutesCustomPrompt;
  }
};

export const listMeetingMinutesCustomPrompts = async (
  _userId: string
): Promise<MeetingMinutesCustomPrompt[]> => {
  const userId = `meetingMinutesCustomPrompt#${_userId}`;
  const res = await dynamoDbDocument.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: '#id = :id',
      ExpressionAttributeNames: {
        '#id': 'id',
      },
      ExpressionAttributeValues: {
        ':id': userId,
      },
      ScanIndexForward: false,
    })
  );
  return res.Items as MeetingMinutesCustomPrompt[];
};

export const createMeetingMinutesCustomPrompt = async (
  _userId: string,
  title: string,
  body: string
): Promise<MeetingMinutesCustomPrompt> => {
  const userId = `meetingMinutesCustomPrompt#${_userId}`;
  const meetingMinutesCustomPromptId = `meetingMinutesCustomPrompt#${uuidv7()}`;
  const item = {
    id: userId,
    createdDate: `${Date.now()}`,
    meetingMinutesCustomPromptId: meetingMinutesCustomPromptId,
    meetingMinutesCustomPromptTitle: title,
    meetingMinutesCustomPromptBody: body,
  };

  await dynamoDbDocument.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: item,
    })
  );

  return item;
};

export const updateMeetingMinutesCustomPrompt = async (
  _userId: string,
  _meetingMinutesCustomPromptId: string,
  title: string,
  body: string
): Promise<MeetingMinutesCustomPrompt> => {
  const prompt = await findMeetingMinutesCustomPromptById(
    _userId,
    _meetingMinutesCustomPromptId
  );
  const res = await dynamoDbDocument.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        id: prompt?.id,
        createdDate: prompt?.createdDate,
      },
      UpdateExpression:
        'set meetingMinutesCustomPromptTitle = :title, meetingMinutesCustomPromptBody = :body',
      ExpressionAttributeValues: {
        ':title': title,
        ':body': body,
      },
      ReturnValues: 'ALL_NEW',
    })
  );

  return res.Attributes as MeetingMinutesCustomPrompt;
};

export const deleteMeetingMinutesCustomPrompt = async (
  _userId: string,
  _meetingMinutesCustomPromptId: string
): Promise<void> => {
  const prompt = await findMeetingMinutesCustomPromptById(
    _userId,
    _meetingMinutesCustomPromptId
  );
  await dynamoDbDocument.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        id: prompt?.id,
        createdDate: prompt?.createdDate,
      },
    })
  );
};

// Transcription jobs of a user.
//
// The partition key carries the user's Cognito sub, so every read and delete
// is scoped to the caller by construction: a job name from another user finds
// nothing. Only metadata is stored. The transcript stays in the Transcribe
// output bucket, which expires after the same number of days
// (`TRANSCRIBE_RETENTION_DAYS`, set by the stack from `fileExpirationDays`).

const SECONDS_PER_DAY = 24 * 60 * 60;

// Seconds a job record is kept. Read when a job is recorded, not at load time,
// so the value follows the deployed setting.
export const transcribeJobTtlSeconds = (): number => {
  const days = Number(process.env.TRANSCRIBE_RETENTION_DAYS);
  return (
    (Number.isFinite(days) && days > 0
      ? days
      : DEFAULT_TRANSCRIBE_RETENTION_DAYS) * SECONDS_PER_DAY
  );
};

const transcribeJobPartitionKey = (userId: string) => `transcribeJob#${userId}`;
const transcribeJobSortKey = (jobName: string) => `transcribeJob#${jobName}`;

type TranscribeJobItem = {
  id: string;
  createdDate: string;
  jobName: string;
  fileName: string;
  status: string;
  languageCode?: string;
  speakerLabel: boolean;
  createdAt: number;
  // TTL attribute of the table, in epoch seconds
  ttl: number;
};

const toTranscribeJob = (item: TranscribeJobItem): TranscribeJob => ({
  jobName: item.jobName,
  fileName: item.fileName,
  status: item.status,
  languageCode: item.languageCode,
  speakerLabel: item.speakerLabel,
  createdAt: item.createdAt,
  expiresAt: item.ttl,
});

export const createTranscribeJob = async ({
  userId,
  jobName,
  fileName,
  status,
  languageCode,
  speakerLabel,
}: {
  userId: string;
  jobName: string;
  fileName: string;
  status: string;
  languageCode?: string;
  speakerLabel: boolean;
}): Promise<TranscribeJob> => {
  const createdAt = Date.now();
  const item: TranscribeJobItem = {
    id: transcribeJobPartitionKey(userId),
    createdDate: transcribeJobSortKey(jobName),
    jobName,
    fileName,
    status,
    // DocumentClient rejects `undefined`, so an absent language is left out
    ...(languageCode ? { languageCode } : {}),
    speakerLabel,
    createdAt,
    ttl: Math.floor(createdAt / 1000) + transcribeJobTtlSeconds(),
  };

  await dynamoDbDocument.send(
    new PutCommand({ TableName: TABLE_NAME, Item: item })
  );
  return toTranscribeJob(item);
};

export const listTranscribeJobs = async (
  userId: string
): Promise<TranscribeJob[]> => {
  const jobs: TranscribeJob[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;

  do {
    const res = await dynamoDbDocument.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: '#id = :id',
        ExpressionAttributeNames: { '#id': 'id' },
        ExpressionAttributeValues: { ':id': transcribeJobPartitionKey(userId) },
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    jobs.push(
      ...((res.Items ?? []) as TranscribeJobItem[]).map(toTranscribeJob)
    );
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);

  // DynamoDB expires items lazily, so a job past its time can still be listed
  const now = Math.floor(Date.now() / 1000);
  return jobs
    .filter((job) => job.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt);
};

export const findTranscribeJob = async (
  userId: string,
  jobName: string
): Promise<TranscribeJob | null> => {
  const res = await dynamoDbDocument.send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        id: transcribeJobPartitionKey(userId),
        createdDate: transcribeJobSortKey(jobName),
      },
    })
  );
  return res.Item ? toTranscribeJob(res.Item as TranscribeJobItem) : null;
};

// Updates the status of a job the user has a record for. A job started before
// this record existed has none, and is left alone rather than created here.
export const updateTranscribeJobStatus = async ({
  userId,
  jobName,
  status,
  languageCode,
}: {
  userId: string;
  jobName: string;
  status: string;
  languageCode?: string;
}): Promise<void> => {
  try {
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: {
          id: transcribeJobPartitionKey(userId),
          createdDate: transcribeJobSortKey(jobName),
        },
        UpdateExpression: languageCode
          ? 'SET #status = :status, languageCode = :languageCode'
          : 'SET #status = :status',
        ConditionExpression: 'attribute_exists(id)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':status': status,
          ...(languageCode ? { ':languageCode': languageCode } : {}),
        },
      })
    );
  } catch (error) {
    if ((error as { name?: string }).name === 'ConditionalCheckFailedException')
      return;
    throw error;
  }
};

export const deleteTranscribeJob = async (
  userId: string,
  jobName: string
): Promise<void> => {
  await dynamoDbDocument.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        id: transcribeJobPartitionKey(userId),
        createdDate: transcribeJobSortKey(jobName),
      },
    })
  );
};
