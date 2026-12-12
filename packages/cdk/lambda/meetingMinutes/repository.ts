import {
  MeetingMinutesCustomPrompt,
  TranscribeJob,
} from 'generative-ai-use-cases';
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
// nothing. Only metadata is stored. The transcript is a file in the file
// bucket under the user's prefix (packages/common/src/storage/README.md).
//
// A job is kept until the user deletes it. When `fileExpirationDays` is set,
// the file bucket deletes results after that many days, and a job past the
// same number of days is dropped from the list. The expiry is worked out from
// the current setting each time rather than stored with the job, so a changed
// setting applies to old jobs the same way the bucket's lifecycle rule does.

const SECONDS_PER_DAY = 24 * 60 * 60;

// `fileExpirationDays` of the deployment, or undefined when files are kept
export const fileExpirationDays = (): number | undefined => {
  const days = Number(process.env.FILE_EXPIRATION_DAYS);
  return Number.isInteger(days) && days > 0 ? days : undefined;
};

// Epoch seconds after which a job's result is deleted, or undefined when kept
const transcribeJobExpiresAt = (createdAt: number): number | undefined => {
  const days = fileExpirationDays();
  return days === undefined
    ? undefined
    : Math.floor(createdAt / 1000) + days * SECONDS_PER_DAY;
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
};

const toTranscribeJob = (item: TranscribeJobItem): TranscribeJob => {
  const expiresAt = transcribeJobExpiresAt(item.createdAt);
  return {
    jobName: item.jobName,
    fileName: item.fileName,
    status: item.status,
    languageCode: item.languageCode,
    speakerLabel: item.speakerLabel,
    createdAt: item.createdAt,
    ...(expiresAt === undefined ? {} : { expiresAt }),
  };
};

// True when the job's result has passed `fileExpirationDays`
export const isTranscribeJobExpired = (job: TranscribeJob): boolean =>
  job.expiresAt !== undefined && job.expiresAt <= Math.floor(Date.now() / 1000);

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

  // A job whose result the bucket has deleted leaves the list and the table
  const expired = jobs.filter(isTranscribeJobExpired);
  await Promise.all(
    expired.map((job) =>
      deleteTranscribeJob(userId, job.jobName).catch((error) =>
        console.warn('Failed to remove expired job %s:', job.jobName, error)
      )
    )
  );
  return jobs
    .filter((job) => !isTranscribeJobExpired(job))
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
