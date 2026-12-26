import {
  Chat,
  ChatFolder,
  ChatFolderWithChats,
  RecordedMessage,
  ToBeRecordedMessage,
  ShareId,
  UserIdAndChatId,
  SystemContext,
  UpdateFeedbackRequest,
  ListChatsResponse,
  TokenUsage,
  TokenUsageStats,
} from 'generative-ai-use-cases';
import * as crypto from 'crypto';
import { capMessageToItemLimit } from './utils/messageSize';

import {
  ConditionalCheckFailedException,
  DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  BatchGetCommandOutput,
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  QueryCommandInput,
  QueryCommandOutput,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';

const TABLE_NAME: string = process.env.TABLE_NAME!;
const STATS_TABLE_NAME: string = process.env.STATS_TABLE_NAME!;
const dynamoDb = new DynamoDBClient({});
const dynamoDbDocument = DynamoDBDocumentClient.from(dynamoDb);

export const createChat = async (_userId: string): Promise<Chat> => {
  const userId = `user#${_userId}`;
  const chatId = `chat#${crypto.randomUUID()}`;
  const item = {
    id: userId,
    createdDate: `${Date.now()}`,
    chatId,
    usecase: '',
    title: '',
    updatedDate: '',
  };

  await dynamoDbDocument.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: item,
    })
  );

  return item;
};

/**
 * Run a Query that relies on a FilterExpression and return the first matching item.
 *
 * DynamoDB reads up to 1 MB per Query page and applies FilterExpression *after* that
 * read, so a matching item can sit on a later page even though the key condition is
 * narrow. Without following LastEvaluatedKey the item is reported as not found.
 */
const queryFirstMatch = async <T>(
  input: Omit<QueryCommandInput, 'ExclusiveStartKey'>
): Promise<T | null> => {
  let exclusiveStartKey: QueryCommandInput['ExclusiveStartKey'] = undefined;

  do {
    const res: QueryCommandOutput = await dynamoDbDocument.send(
      new QueryCommand({ ...input, ExclusiveStartKey: exclusiveStartKey })
    );

    if (res.Items && res.Items.length > 0) {
      return res.Items[0] as T;
    }

    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);

  return null;
};

/** Run a Query and return every item, following LastEvaluatedKey. */
const queryAllItems = async <T>(
  input: Omit<QueryCommandInput, 'ExclusiveStartKey'>
): Promise<T[]> => {
  const items: T[] = [];
  let exclusiveStartKey: QueryCommandInput['ExclusiveStartKey'] = undefined;

  do {
    const res: QueryCommandOutput = await dynamoDbDocument.send(
      new QueryCommand({ ...input, ExclusiveStartKey: exclusiveStartKey })
    );
    items.push(...((res.Items ?? []) as T[]));
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);

  return items;
};

export const findChatById = async (
  _userId: string,
  _chatId: string
): Promise<Chat | null> => {
  const userId = `user#${_userId}`;
  const chatId = `chat#${_chatId}`;

  return await queryFirstMatch<Chat>({
    TableName: TABLE_NAME,
    KeyConditionExpression: '#id = :id',
    FilterExpression: '#chatId = :chatId',
    // Read newest first: recently used chats are found on the first page.
    ScanIndexForward: false,
    ExpressionAttributeNames: {
      '#id': 'id',
      '#chatId': 'chatId',
    },
    ExpressionAttributeValues: {
      ':id': userId,
      ':chatId': chatId,
    },
  });
};

export const findSystemContextById = async (
  _userId: string,
  _systemContextId: string
): Promise<SystemContext | null> => {
  const userId = `systemContext#${_userId}`;
  const systemContextId = `systemContext#${_systemContextId}`;

  return await queryFirstMatch<SystemContext>({
    TableName: TABLE_NAME,
    KeyConditionExpression: '#id = :id',
    FilterExpression: '#systemContextId = :systemContextId',
    // Read newest first: recently created items are found on the first page.
    ScanIndexForward: false,
    ExpressionAttributeNames: {
      '#id': 'id',
      '#systemContextId': 'systemContextId',
    },
    ExpressionAttributeValues: {
      ':id': userId,
      ':systemContextId': systemContextId,
    },
  });
};

export const listChats = async (
  _userId: string,
  _exclusiveStartKey?: string
): Promise<ListChatsResponse> => {
  const exclusiveStartKey = _exclusiveStartKey
    ? JSON.parse(Buffer.from(_exclusiveStartKey, 'base64').toString())
    : undefined;
  const userId = `user#${_userId}`;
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
      Limit: 100, // Return the list of chats in 100 items at a time
      ExclusiveStartKey: exclusiveStartKey,
    })
  );

  return {
    data: res.Items as Chat[],
    lastEvaluatedKey: res.LastEvaluatedKey
      ? Buffer.from(JSON.stringify(res.LastEvaluatedKey)).toString('base64')
      : undefined,
  };
};

export const listSystemContexts = async (
  _userId: string
): Promise<SystemContext[]> => {
  const userId = `systemContext#${_userId}`;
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
  return res.Items as SystemContext[];
};

export const createSystemContext = async (
  _userId: string,
  title: string,
  systemContext: string
): Promise<SystemContext> => {
  const userId = `systemContext#${_userId}`;
  const systemContextId = `systemContext#${crypto.randomUUID()}`;
  const item = {
    id: userId,
    createdDate: `${Date.now()}`,
    systemContextId: systemContextId,
    systemContext: systemContext,
    systemContextTitle: title,
  };

  await dynamoDbDocument.send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: item,
    })
  );

  return item;
};

export const listMessages = async (
  _chatId: string
): Promise<RecordedMessage[]> => {
  const chatId = `chat#${_chatId}`;
  const items: RecordedMessage[] = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  // A query page stops at 1 MB, so long chats take several pages.
  do {
    const res = await dynamoDbDocument.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        KeyConditionExpression: '#id = :id',
        ExpressionAttributeNames: {
          '#id': 'id',
        },
        ExpressionAttributeValues: {
          ':id': chatId,
        },
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    items.push(...((res.Items ?? []) as RecordedMessage[]));
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);

  return items;
};

// Update token usage
async function updateTokenUsage(message: RecordedMessage): Promise<void> {
  if (!message.metadata?.usage) {
    return;
  }

  await recordTokenUsage({
    userId: message.userId.replace('user#', ''),
    modelId: message.llmType || 'unknown',
    usecase: message.usecase || 'unknown',
    usage: message.metadata.usage,
    timestamp: parseInt(message.createdDate.split('#')[0]),
  });
}

// Add one model call to a user's daily usage statistics
export async function recordTokenUsage(params: {
  userId: string;
  modelId: string;
  usecase: string;
  usage: TokenUsage;
  // Epoch milliseconds of the call; its UTC date is the day it counts for
  timestamp: number;
}): Promise<void> {
  const { userId, modelId, usecase, usage } = params;
  const dateStr = new Date(params.timestamp).toISOString().slice(0, 10); // YYYY-MM-DD

  try {
    // Try to update with shallow nesting structure
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: STATS_TABLE_NAME,
        Key: {
          id: `stats#${dateStr}`,
          userId: userId,
        },
        UpdateExpression: `
          SET
            #date = :date,
            executions.#overall = if_not_exists(executions.#overall, :zero) + :one,
            executions.#modelKey = if_not_exists(executions.#modelKey, :zero) + :one,
            executions.#usecaseKey = if_not_exists(executions.#usecaseKey, :zero) + :one,
            inputTokens.#overall = if_not_exists(inputTokens.#overall, :zero) + :inputTokens,
            inputTokens.#modelKey = if_not_exists(inputTokens.#modelKey, :zero) + :inputTokens,
            inputTokens.#usecaseKey = if_not_exists(inputTokens.#usecaseKey, :zero) + :inputTokens,
            outputTokens.#overall = if_not_exists(outputTokens.#overall, :zero) + :outputTokens,
            outputTokens.#modelKey = if_not_exists(outputTokens.#modelKey, :zero) + :outputTokens,
            outputTokens.#usecaseKey = if_not_exists(outputTokens.#usecaseKey, :zero) + :outputTokens,
            cacheReadInputTokens.#overall = if_not_exists(cacheReadInputTokens.#overall, :zero) + :cacheReadInputTokens,
            cacheReadInputTokens.#modelKey = if_not_exists(cacheReadInputTokens.#modelKey, :zero) + :cacheReadInputTokens,
            cacheReadInputTokens.#usecaseKey = if_not_exists(cacheReadInputTokens.#usecaseKey, :zero) + :cacheReadInputTokens,
            cacheWriteInputTokens.#overall = if_not_exists(cacheWriteInputTokens.#overall, :zero) + :cacheWriteInputTokens,
            cacheWriteInputTokens.#modelKey = if_not_exists(cacheWriteInputTokens.#modelKey, :zero) + :cacheWriteInputTokens,
            cacheWriteInputTokens.#usecaseKey = if_not_exists(cacheWriteInputTokens.#usecaseKey, :zero) + :cacheWriteInputTokens
        `,
        ExpressionAttributeNames: {
          '#date': 'date',
          '#overall': 'overall',
          '#modelKey': `model#${modelId}`,
          '#usecaseKey': `usecase#${usecase}`,
        },
        ExpressionAttributeValues: {
          ':date': dateStr,
          ':zero': 0,
          ':one': 1,
          ':inputTokens': usage.inputTokens || 0,
          ':outputTokens': usage.outputTokens || 0,
          ':cacheReadInputTokens': usage.cacheReadInputTokens || 0,
          ':cacheWriteInputTokens': usage.cacheWriteInputTokens || 0,
        },
      })
    );
  } catch (updateError) {
    console.log(
      'Record does not exist, creating initial structure:',
      updateError
    );
    try {
      // Create record with complete object structure (without condition)
      await dynamoDbDocument.send(
        new UpdateCommand({
          TableName: STATS_TABLE_NAME,
          Key: {
            id: `stats#${dateStr}`,
            userId: userId,
          },
          UpdateExpression: `
              SET
                #date = :date,
                executions = :executionsObj,
                inputTokens = :inputTokensObj,
                outputTokens = :outputTokensObj,
                cacheReadInputTokens = :cacheReadInputTokensObj,
                cacheWriteInputTokens = :cacheWriteInputTokensObj
            `,
          ExpressionAttributeNames: {
            '#date': 'date',
          },
          ExpressionAttributeValues: {
            ':date': dateStr,
            ':executionsObj': {
              overall: 1,
              [`model#${modelId}`]: 1,
              [`usecase#${usecase}`]: 1,
            },
            ':inputTokensObj': {
              overall: usage.inputTokens || 0,
              [`model#${modelId}`]: usage.inputTokens || 0,
              [`usecase#${usecase}`]: usage.inputTokens || 0,
            },
            ':outputTokensObj': {
              overall: usage.outputTokens || 0,
              [`model#${modelId}`]: usage.outputTokens || 0,
              [`usecase#${usecase}`]: usage.outputTokens || 0,
            },
            ':cacheReadInputTokensObj': {
              overall: usage.cacheReadInputTokens || 0,
              [`model#${modelId}`]: usage.cacheReadInputTokens || 0,
              [`usecase#${usecase}`]: usage.cacheReadInputTokens || 0,
            },
            ':cacheWriteInputTokensObj': {
              overall: usage.cacheWriteInputTokens || 0,
              [`model#${modelId}`]: usage.cacheWriteInputTokens || 0,
              [`usecase#${usecase}`]: usage.cacheWriteInputTokens || 0,
            },
          },
        })
      );
    } catch (putError) {
      console.error('Error creating token usage:', putError);
    }
  }
}

export const batchCreateMessages = async (
  messages: ToBeRecordedMessage[],
  _userId: string,
  _chatId: string
): Promise<RecordedMessage[]> => {
  const userId = `user#${_userId}`;
  const chatId = `chat#${_chatId}`;
  const createdDate = Date.now();
  const feedback = 'none';

  // Oversized messages are shrunk to fit DynamoDB's item limit. The shrunken
  // copy is also what is returned, so the client shows what was stored.
  const items: RecordedMessage[] = messages.map(
    (m: ToBeRecordedMessage, i: number) => {
      return capMessageToItemLimit({
        id: chatId,
        createdDate: m.createdDate ?? `${createdDate + i}#0`,
        messageId: m.messageId,
        role: m.role,
        content: m.content,
        trace: m.trace,
        extraData: m.extraData,
        userId,
        feedback,
        usecase: m.usecase,
        llmType: m.llmType ?? '',
        metadata: m.metadata,
      });
    }
  );

  // Save messages
  await dynamoDbDocument.send(
    new BatchWriteCommand({
      RequestItems: {
        [TABLE_NAME]: items.map((m) => {
          return {
            PutRequest: {
              Item: m,
            },
          };
        }),
      },
    })
  );

  // Update token usage in parallel
  await Promise.all(items.map(updateTokenUsage));

  return items;
};

export const setChatTitle = async (
  id: string,
  createdDate: string,
  title: string,
  usecase?: string
) => {
  const updateExprParts = ['title = :title'];
  const exprValues: Record<string, string> = { ':title': title };

  if (usecase) {
    updateExprParts.push('usecase = :usecase');
    exprValues[':usecase'] = usecase;
  }

  const res = await dynamoDbDocument.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        id: id,
        createdDate: createdDate,
      },
      UpdateExpression: `set ${updateExprParts.join(', ')}`,
      ExpressionAttributeValues: exprValues,
      ReturnValues: 'ALL_NEW',
    })
  );
  return res.Attributes as Chat;
};

/**
 * The user's pinned chats are kept in one record of their own, so listing
 * them reads only the pins, not the whole history. `chats` maps each pinned
 * chat's `createdDate` to when it was pinned (epoch milliseconds). The record
 * is outside the user's chat partition, where it would be listed as a chat.
 */
const pinsKey = (_userId: string) => ({
  id: `pin#user#${_userId}`,
  createdDate: 'pins',
});

/** Add a chat to the user's pins; the record is created with the first pin. */
const addPin = async (_userId: string, createdDate: string): Promise<void> => {
  const pinnedAt = `${Date.now()}`;
  const addToMap = () =>
    dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: pinsKey(_userId),
        UpdateExpression: 'SET #chats.#createdDate = :pinnedAt',
        ConditionExpression: 'attribute_exists(#chats)',
        ExpressionAttributeNames: {
          '#chats': 'chats',
          '#createdDate': createdDate,
        },
        ExpressionAttributeValues: { ':pinnedAt': pinnedAt },
      })
    );
  try {
    await addToMap();
    return;
  } catch (e) {
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
  }
  try {
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: pinsKey(_userId),
        UpdateExpression: 'SET #chats = :chats',
        ConditionExpression: 'attribute_not_exists(#chats)',
        ExpressionAttributeNames: { '#chats': 'chats' },
        ExpressionAttributeValues: { ':chats': { [createdDate]: pinnedAt } },
      })
    );
  } catch (e) {
    // Another request created the record in the meantime
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
    await addToMap();
  }
};

/** Remove a chat from the user's pins; nothing happens if it is not pinned. */
const removePin = async (
  _userId: string,
  createdDate: string
): Promise<void> => {
  try {
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: pinsKey(_userId),
        UpdateExpression: 'REMOVE #chats.#createdDate',
        ConditionExpression: 'attribute_exists(#chats)',
        ExpressionAttributeNames: {
          '#chats': 'chats',
          '#createdDate': createdDate,
        },
      })
    );
  } catch (e) {
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
  }
};

/** Pin a chat to the top of the history, or unpin it. */
export const setChatPinned = async (
  _userId: string,
  createdDate: string,
  pinned: boolean
): Promise<void> => {
  if (pinned) {
    await addPin(_userId, createdDate);
  } else {
    await removePin(_userId, createdDate);
  }
};

/** All the user's pinned chats, the most recently pinned first. */
export const listPinnedChats = async (_userId: string): Promise<Chat[]> => {
  const res = await dynamoDbDocument.send(
    // Read right after a pin or unpin, so the change must be in it
    new GetCommand({
      TableName: TABLE_NAME,
      Key: pinsKey(_userId),
      ConsistentRead: true,
    })
  );
  const pins: Record<string, string> = res.Item?.chats ?? {};
  const createdDates = Object.keys(pins).sort(
    (a, b) => Number(pins[b]) - Number(pins[a])
  );

  const found = await getChatsByCreatedDate(_userId, createdDates);

  // A pin whose chat is gone is left out
  return createdDates.flatMap((createdDate) => {
    const chat = found.get(createdDate);
    return chat ? [{ ...chat, pinned: true }] : [];
  });
};

/** The user's chats with the given `createdDate`s; missing ones are left out. */
const getChatsByCreatedDate = async (
  _userId: string,
  createdDates: string[]
): Promise<Map<string, Chat>> => {
  const found = new Map<string, Chat>();
  // BatchGetItem reads up to 100 items per request
  const chunkSize = 100;
  for (let i = 0; i < createdDates.length; i += chunkSize) {
    let keys: Record<string, unknown>[] | undefined = createdDates
      .slice(i, i + chunkSize)
      .map((createdDate) => ({ id: `user#${_userId}`, createdDate }));
    while (keys && keys.length > 0) {
      const batch: BatchGetCommandOutput = await dynamoDbDocument.send(
        new BatchGetCommand({
          RequestItems: {
            [TABLE_NAME]: { Keys: keys, ConsistentRead: true },
          },
        })
      );
      for (const item of batch.Responses?.[TABLE_NAME] ?? []) {
        found.set(item.createdDate, item as Chat);
      }
      keys = batch.UnprocessedKeys?.[TABLE_NAME]?.Keys;
    }
  }
  return found;
};

/**
 * The user's folders are kept in one record of their own, like the pins.
 * `folders` maps each folder's id to its name and when it was made, and
 * `chats` maps the `createdDate` of each chat in a folder to the folder's id,
 * so a chat is in one folder at most. Moving a chat changes only this record.
 */
const foldersKey = (_userId: string) => ({
  id: `folder#user#${_userId}`,
  createdDate: 'folders',
});

type FoldersRecord = {
  folders: Record<string, { name: string; createdAt: string }>;
  chats: Record<string, string>;
};

const getFoldersRecord = async (_userId: string): Promise<FoldersRecord> => {
  const res = await dynamoDbDocument.send(
    // Read right after a change, so the change must be in it
    new GetCommand({
      TableName: TABLE_NAME,
      Key: foldersKey(_userId),
      ConsistentRead: true,
    })
  );
  return {
    folders: res.Item?.folders ?? {},
    chats: res.Item?.chats ?? {},
  };
};

/** A name for a folder: trimmed, not empty and at most 100 characters. */
export const normalizeFolderName = (name: unknown): string | null => {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  return trimmed.length > 0 && trimmed.length <= 100 ? trimmed : null;
};

/** Make a folder; the record is created with the first folder. */
export const createChatFolder = async (
  _userId: string,
  name: string
): Promise<ChatFolder> => {
  const folder: ChatFolder = {
    folderId: crypto.randomUUID(),
    name,
    createdAt: `${Date.now()}`,
  };
  const value = { name: folder.name, createdAt: folder.createdAt };
  const addToMap = () =>
    dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: foldersKey(_userId),
        UpdateExpression: 'SET #folders.#folderId = :folder',
        ConditionExpression: 'attribute_exists(#folders)',
        ExpressionAttributeNames: {
          '#folders': 'folders',
          '#folderId': folder.folderId,
        },
        ExpressionAttributeValues: { ':folder': value },
      })
    );
  try {
    await addToMap();
    return folder;
  } catch (e) {
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
  }
  try {
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: foldersKey(_userId),
        UpdateExpression: 'SET #folders = :folders, #chats = :chats',
        ConditionExpression: 'attribute_not_exists(#folders)',
        ExpressionAttributeNames: { '#folders': 'folders', '#chats': 'chats' },
        ExpressionAttributeValues: {
          ':folders': { [folder.folderId]: value },
          ':chats': {},
        },
      })
    );
  } catch (e) {
    // Another request created the record in the meantime
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
    await addToMap();
  }
  return folder;
};

/** Rename a folder; null if the user has no such folder. */
export const renameChatFolder = async (
  _userId: string,
  folderId: string,
  name: string
): Promise<ChatFolder | null> => {
  try {
    const res = await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: foldersKey(_userId),
        UpdateExpression: 'SET #folders.#folderId.#name = :name',
        ConditionExpression: 'attribute_exists(#folders.#folderId)',
        ExpressionAttributeNames: {
          '#folders': 'folders',
          '#folderId': folderId,
          '#name': 'name',
        },
        ExpressionAttributeValues: { ':name': name },
        ReturnValues: 'ALL_NEW',
      })
    );
    const folder = res.Attributes?.folders?.[folderId];
    return { folderId, name, createdAt: folder?.createdAt ?? '' };
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) return null;
    throw e;
  }
};

/**
 * Delete a folder, but not its chats: they go back to the history by date.
 * Returns false if the user has no such folder.
 */
export const deleteChatFolder = async (
  _userId: string,
  folderId: string
): Promise<boolean> => {
  const record = await getFoldersRecord(_userId);
  if (!record.folders[folderId]) return false;
  try {
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: foldersKey(_userId),
        UpdateExpression: 'REMOVE #folders.#folderId',
        ConditionExpression: 'attribute_exists(#folders.#folderId)',
        ExpressionAttributeNames: {
          '#folders': 'folders',
          '#folderId': folderId,
        },
      })
    );
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) return false;
    throw e;
  }
  // Take the folder's chats out of the record. A chat whose folder is gone is
  // not listed in any folder, so a chat missed here is still shown by date.
  const createdDates = Object.keys(record.chats).filter(
    (createdDate) => record.chats[createdDate] === folderId
  );
  const chunkSize = 50;
  for (let i = 0; i < createdDates.length; i += chunkSize) {
    const chunk = createdDates.slice(i, i + chunkSize);
    const names: Record<string, string> = { '#chats': 'chats' };
    const values: Record<string, string> = { ':folderId': folderId };
    const removes = chunk.map((createdDate, j) => {
      names[`#c${j}`] = createdDate;
      return `#chats.#c${j}`;
    });
    // Leave the chats alone if one of them was moved in the meantime;
    // pointing to a deleted folder, it is ignored all the same
    try {
      await dynamoDbDocument.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: foldersKey(_userId),
          UpdateExpression: `REMOVE ${removes.join(', ')}`,
          ConditionExpression: chunk
            .map((_, j) => `#chats.#c${j} = :folderId`)
            .join(' AND '),
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
        })
      );
    } catch (e) {
      if (!(e instanceof ConditionalCheckFailedException)) throw e;
    }
  }
  return true;
};

/**
 * Put a chat in one of the user's folders, or take it out of its folder with
 * `null`. Returns false if the folder does not exist.
 */
export const setChatFolder = async (
  _userId: string,
  createdDate: string,
  folderId: string | null
): Promise<boolean> => {
  try {
    if (folderId === null) {
      await dynamoDbDocument.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: foldersKey(_userId),
          UpdateExpression: 'REMOVE #chats.#createdDate',
          ConditionExpression: 'attribute_exists(#chats)',
          ExpressionAttributeNames: {
            '#chats': 'chats',
            '#createdDate': createdDate,
          },
        })
      );
      return true;
    }
    await dynamoDbDocument.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: foldersKey(_userId),
        UpdateExpression: 'SET #chats.#createdDate = :folderId',
        ConditionExpression: 'attribute_exists(#folders.#folderId)',
        ExpressionAttributeNames: {
          '#chats': 'chats',
          '#createdDate': createdDate,
          '#folders': 'folders',
          '#folderId': folderId,
        },
        ExpressionAttributeValues: { ':folderId': folderId },
      })
    );
    return true;
  } catch (e) {
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
    // Taking a chat out when the user has no folders yet changes nothing
    return folderId === null;
  }
};

/** All the user's folders, oldest first, each with its chats. */
export const listChatFolders = async (
  _userId: string
): Promise<ChatFolderWithChats[]> => {
  const record = await getFoldersRecord(_userId);
  const folders = Object.entries(record.folders)
    .map(([folderId, f]) => ({
      folderId,
      name: f.name,
      createdAt: f.createdAt,
    }))
    .sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
  // A chat whose folder is gone is not in any folder
  const createdDates = Object.keys(record.chats).filter(
    (createdDate) => record.folders[record.chats[createdDate]]
  );
  const found = await getChatsByCreatedDate(_userId, createdDates);
  return folders.map((folder) => ({
    ...folder,
    // A chat that is gone is left out
    chats: createdDates.flatMap((createdDate) => {
      const chat = found.get(createdDate);
      return chat && record.chats[createdDate] === folder.folderId
        ? [chat]
        : [];
    }),
  }));
};

/**
 * Record when a chat last received messages, so the history can be ordered by
 * last activity. Stored as epoch milliseconds, like `createdDate`.
 */
export const setChatUpdatedDate = async (
  id: string,
  createdDate: string
): Promise<void> => {
  await dynamoDbDocument.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        id: id,
        createdDate: createdDate,
      },
      UpdateExpression: 'set updatedDate = :updatedDate',
      // Never create a stray item if the chat was deleted in the meantime.
      ConditionExpression: 'attribute_exists(id)',
      ExpressionAttributeValues: { ':updatedDate': `${Date.now()}` },
    })
  );
};

export const updateFeedback = async (
  _chatId: string,
  feedbackData: UpdateFeedbackRequest
): Promise<RecordedMessage> => {
  const chatId = `chat#${_chatId}`;
  const { createdDate, feedback, reasons, detailedFeedback } = feedbackData;
  let updateExpression = 'set feedback = :feedback';
  const expressionAttributeValues: {
    ':feedback': string;
    ':reasons'?: string[];
    ':detailedFeedback'?: string;
  } = {
    ':feedback': feedback,
  };

  if (reasons && reasons.length > 0) {
    updateExpression += ', reasons = :reasons';
    expressionAttributeValues[':reasons'] = reasons;
  }

  if (detailedFeedback) {
    updateExpression += ', detailedFeedback = :detailedFeedback';
    expressionAttributeValues[':detailedFeedback'] = detailedFeedback;
  }

  const res = await dynamoDbDocument.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        id: chatId,
        createdDate,
      },
      UpdateExpression: updateExpression,
      ExpressionAttributeValues: expressionAttributeValues,
      ReturnValues: 'ALL_NEW',
    })
  );

  return res.Attributes as RecordedMessage;
};

export const deleteChat = async (
  _userId: string,
  _chatId: string
): Promise<void> => {
  // Delete Chat
  const chatItem = await findChatById(_userId, _chatId);
  await dynamoDbDocument.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        id: chatItem?.id,
        createdDate: chatItem?.createdDate,
      },
    })
  );
  if (chatItem) {
    await removePin(_userId, chatItem.createdDate);
    await setChatFolder(_userId, chatItem.createdDate, null);
  }

  // Delete Messages
  const messageItems = await listMessages(_chatId);

  // Split into chunks of 25 (DynamoDB BatchWrite limit)
  const chunkSize = 25;
  for (let i = 0; i < messageItems.length; i += chunkSize) {
    const chunk = messageItems.slice(i, i + chunkSize);
    await dynamoDbDocument.send(
      new BatchWriteCommand({
        RequestItems: {
          [TABLE_NAME]: chunk.map((m) => {
            return {
              DeleteRequest: {
                Key: {
                  id: m.id,
                  createdDate: m.createdDate,
                },
              },
            };
          }),
        },
      })
    );
  }
};

export const updateSystemContextTitle = async (
  _userId: string,
  _systemContextId: string,
  title: string
): Promise<SystemContext> => {
  const systemContext = await findSystemContextById(_userId, _systemContextId);
  const res = await dynamoDbDocument.send(
    new UpdateCommand({
      TableName: TABLE_NAME,
      Key: {
        id: systemContext?.id,
        createdDate: systemContext?.createdDate,
      },
      UpdateExpression: 'set systemContextTitle = :systemContextTitle',
      ExpressionAttributeValues: {
        ':systemContextTitle': title,
      },
      ReturnValues: 'ALL_NEW',
    })
  );

  return res.Attributes as SystemContext;
};

export const deleteSystemContext = async (
  _userId: string,
  _systemContextId: string
): Promise<void> => {
  // Delete System Context
  const systemContext = await findSystemContextById(_userId, _systemContextId);
  await dynamoDbDocument.send(
    new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        id: systemContext?.id,
        createdDate: systemContext?.createdDate,
      },
    })
  );
};

export const createShareId = async (
  _userId: string,
  _chatId: string,
  // The owner's Cognito sub: files are read through the link by it.
  ownerSub: string
): Promise<{
  shareId: ShareId;
  userIdAndChatId: UserIdAndChatId;
}> => {
  const userId = `user#${_userId}`;
  const chatId = `chat#${_chatId}`;

  // A chat has at most one link: sharing it again returns the existing one,
  // so revoking the link the user sees revokes access to the chat.
  const existing = await findShareId(_userId, _chatId);
  if (existing) {
    const existingTarget = await findUserIdAndChatId(
      existing.shareId.split('#').slice(1).join('#')
    );
    if (existingTarget) {
      // A link created before ownerSub was recorded gets it now, from the
      // owner's own request, so its files open through the link again.
      if (existingTarget.ownerSub !== ownerSub) {
        await dynamoDbDocument.send(
          new UpdateCommand({
            TableName: TABLE_NAME,
            Key: {
              id: existingTarget.id,
              createdDate: existingTarget.createdDate,
            },
            UpdateExpression: 'set #ownerSub = :ownerSub',
            ExpressionAttributeNames: { '#ownerSub': 'ownerSub' },
            ExpressionAttributeValues: { ':ownerSub': ownerSub },
          })
        );
      }
      return {
        shareId: existing,
        userIdAndChatId: { ...existingTarget, ownerSub },
      };
    }
  }

  const createdDate = `${Date.now()}`;
  const shareId = `share#${crypto.randomUUID()}`;

  const itemShareId = {
    id: `${userId}_${chatId}`,
    createdDate,
    shareId,
  };

  const itemUserIdAndChatId = {
    id: shareId,
    createdDate,
    userId,
    chatId,
    ownerSub,
  };

  await dynamoDbDocument.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: TABLE_NAME,
            Item: itemShareId,
          },
        },
        {
          Put: {
            TableName: TABLE_NAME,
            Item: itemUserIdAndChatId,
          },
        },
      ],
    })
  );

  return {
    shareId: itemShareId,
    userIdAndChatId: itemUserIdAndChatId,
  };
};

export const findUserIdAndChatId = async (
  _shareId: string
): Promise<UserIdAndChatId | null> => {
  const shareId = `share#${_shareId}`;
  const res = await dynamoDbDocument.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: '#id = :id',
      ExpressionAttributeNames: {
        '#id': 'id',
      },
      ExpressionAttributeValues: {
        ':id': shareId,
      },
    })
  );

  if (!res.Items || res.Items.length === 0) {
    return null;
  } else {
    return res.Items[0] as UserIdAndChatId;
  }
};

export const findShareId = async (
  _userId: string,
  _chatId: string
): Promise<ShareId | null> => {
  const userId = `user#${_userId}`;
  const chatId = `chat#${_chatId}`;
  const res = await dynamoDbDocument.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: '#id = :id',
      ExpressionAttributeNames: {
        '#id': 'id',
      },
      ExpressionAttributeValues: {
        ':id': `${userId}_${chatId}`,
      },
    })
  );

  if (!res.Items || res.Items.length === 0) {
    return null;
  } else {
    return res.Items[0] as ShareId;
  }
};

/**
 * Revokes every link of the chat the share belongs to, not only `_shareId`.
 * Older versions created a new link each time a chat was shared, and only
 * one of them is shown to the user, so the others must go with it.
 */
export const deleteShareId = async (_shareId: string): Promise<void> => {
  const userIdAndChatId = await findUserIdAndChatId(_shareId);
  if (!userIdAndChatId) return;

  const pointers = await queryAllItems<ShareId>({
    TableName: TABLE_NAME,
    KeyConditionExpression: '#id = :id',
    ExpressionAttributeNames: { '#id': 'id' },
    ExpressionAttributeValues: {
      ':id': `${userIdAndChatId.userId}_${userIdAndChatId.chatId}`,
    },
  });

  const keys = new Map<string, { id: string; createdDate: string }>();
  const addKey = (id: string, createdDate: string) =>
    keys.set(`${id}\u0000${createdDate}`, { id, createdDate });

  addKey(userIdAndChatId.id, userIdAndChatId.createdDate);
  for (const pointer of pointers) {
    addKey(pointer.id, pointer.createdDate);
    // A pointer without a share id has nothing more to revoke
    if (!pointer.shareId?.startsWith('share#')) continue;
    const target = await findUserIdAndChatId(
      pointer.shareId.slice('share#'.length)
    );
    if (target) addKey(target.id, target.createdDate);
  }

  // TransactWriteItems takes at most 100 items.
  const allKeys = [...keys.values()];
  for (let i = 0; i < allKeys.length; i += 100) {
    await dynamoDbDocument.send(
      new TransactWriteCommand({
        TransactItems: allKeys.slice(i, i + 100).map((Key) => ({
          Delete: { TableName: TABLE_NAME, Key },
        })),
      })
    );
  }
};

export const aggregateTokenUsage = async (
  startDate: string,
  endDate: string,
  userIds?: string[]
): Promise<TokenUsageStats[]> => {
  const userId = userIds?.[0];
  if (!userId) {
    throw new Error('userId is required');
  }

  try {
    // Initialize all dates in the date range
    const start = new Date(startDate);
    const end = new Date(endDate);
    const statsMap = new Map<string, TokenUsageStats>();

    // Create keys for BatchGetItem
    const keys = [];
    const currentDate = new Date(start);
    while (currentDate <= end) {
      const dateStr = currentDate.toISOString().slice(0, 10);
      statsMap.set(dateStr, {
        date: dateStr,
        userId,
        executions: { overall: 0 },
        inputTokens: { overall: 0 },
        outputTokens: { overall: 0 },
        cacheReadInputTokens: { overall: 0 },
        cacheWriteInputTokens: { overall: 0 },
      });

      keys.push({
        id: `stats#${dateStr}`,
        userId: userId,
      });

      currentDate.setDate(currentDate.getDate() + 1);
    }

    // BatchGetItem supports up to 100 items per request
    // Split keys into chunks if necessary
    const chunkSize = 100;
    const keyChunks = [];
    for (let i = 0; i < keys.length; i += chunkSize) {
      keyChunks.push(keys.slice(i, i + chunkSize));
    }

    // Execute BatchGetItem for each chunk
    const batchPromises = keyChunks.map((chunk) =>
      dynamoDbDocument.send(
        new BatchGetCommand({
          RequestItems: {
            [STATS_TABLE_NAME]: {
              Keys: chunk,
            },
          },
        })
      )
    );

    const batchResults = await Promise.all(batchPromises);

    // Update the map with the retrieved data
    batchResults.forEach((result) => {
      result.Responses?.[STATS_TABLE_NAME]?.forEach((item) => {
        const stats = item as TokenUsageStats;
        if (stats.date) {
          statsMap.set(stats.date, stats);
        }
      });
    });

    // Convert to array and sort
    return Array.from(statsMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
  } catch (error) {
    console.error('Error aggregating token usage:', error);
    throw error;
  }
};

/** Every user's token usage record for one day (YYYY-MM-DD). */
export const listTokenUsageForDate = async (
  date: string
): Promise<TokenUsageStats[]> => {
  const items: TokenUsageStats[] = [];
  let exclusiveStartKey: QueryCommandInput['ExclusiveStartKey'] = undefined;
  // A query page stops at 1 MB; a busy day can take several pages.
  do {
    const res: QueryCommandOutput = await dynamoDbDocument.send(
      new QueryCommand({
        TableName: STATS_TABLE_NAME,
        KeyConditionExpression: '#id = :id',
        ExpressionAttributeNames: { '#id': 'id' },
        ExpressionAttributeValues: { ':id': `stats#${date}` },
        ExclusiveStartKey: exclusiveStartKey,
      })
    );
    items.push(...((res.Items ?? []) as TokenUsageStats[]));
    exclusiveStartKey = res.LastEvaluatedKey;
  } while (exclusiveStartKey);
  return items;
};
