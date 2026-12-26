import {
  Model,
  RecordedMessage,
  ToBeRecordedMessage,
  UnrecordedMessage,
  Metadata,
} from './message';
import { Chat, ChatFolder, ChatFolderWithChats } from './chat';
import { SystemContext } from './systemContext';
import {
  QueryCommandOutput,
  RetrieveCommandOutput,
} from '@aws-sdk/client-kendra';
import { StopReason } from '@aws-sdk/client-bedrock-runtime';
import {
  FlowInputContent,
  RetrieveCommandOutput as RetrieveCommandOutputKnowledgeBase,
} from '@aws-sdk/client-bedrock-agent-runtime';
import { GenerateImageParams } from './image';
import { GenerateVideoParams, VideoJob } from './video';
import { ShareId, UserIdAndChatId } from './share';
import { MeetingMinutesCustomPrompt } from './meetingMinutesCustomPrompt';

export type StreamingErrorCode =
  | 'THROTTLING'
  | 'ACCESS_DENIED'
  // A resource the agent or knowledge base calls failed (DependencyFailedException),
  // e.g. an action group's Lambda function
  | 'DEPENDENCY_FAILED'
  // Request rejected by Bedrock as invalid (ValidationException), by cause
  | 'INVALID_FILE_NAME'
  | 'DUPLICATE_FILE_NAME'
  | 'TOO_MANY_DOCUMENTS'
  | 'DOCUMENT_TOO_LARGE'
  | 'IMAGE_TOO_LARGE'
  | 'IMAGE_DIMENSIONS_TOO_LARGE'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'CONTEXT_TOO_LONG'
  | 'EMPTY_MESSAGE'
  // Attachments read from S3 before calling the model
  | 'ATTACHMENT_NOT_FOUND'
  | 'ATTACHMENTS_TOO_LARGE'
  | 'UNKNOWN_ERROR';

export type StreamingChunk = {
  text: string;
  trace?: string;
  metadata?: Metadata;
  stopReason?: StopReason | 'error';
  sessionId?: string;
  errorCode?: StreamingErrorCode;
};

export type Pagination<T> = {
  data: T[];
  lastEvaluatedKey?: string;
};

export type CreateChatResponse = {
  chat: Chat;
};

export type CreateMessagesRequest = {
  messages: ToBeRecordedMessage[];
};

export type CreateMessagesResponse = {
  messages: RecordedMessage[];
};

export type ListChatsResponse = Pagination<Chat>;

export type FindChatByIdResponse = {
  chat: Chat;
};

export type ListMessagesResponse = {
  messages: RecordedMessage[];
};

export type CreateSystemContextRequest = {
  systemContext: SystemContext;
};

export type UpdateSystemContextTitleRequest = {
  title: string;
};

export type UpdateSystemContextTitleResponse = {
  systemContext: SystemContext;
};

export type UpdateFeedbackRequest = {
  createdDate: string;
  feedback: string;
  reasons?: string[];
  detailedFeedback?: string;
};

export type UpdateFeedbackResponse = {
  message: RecordedMessage;
};

export type UpdateTitleRequest = {
  title: string;
  usecase?: string;
};

export type UpdateTitleResponse = {
  chat: Chat;
};

export type UpdateChatPinRequest = {
  pinned: boolean;
};

export type UpdateChatPinResponse = {
  chat: Chat;
};

/** All the user's pinned chats, wherever they are in the paged history. */
export type ListPinnedChatsResponse = Chat[];

/** All the user's folders, oldest first, each with all of its chats. */
export type ListChatFoldersResponse = ChatFolderWithChats[];

export type CreateChatFolderRequest = {
  name: string;
};

export type CreateChatFolderResponse = {
  folder: ChatFolder;
};

export type UpdateChatFolderRequest = {
  name: string;
};

export type UpdateChatFolderResponse = {
  folder: ChatFolder;
};

/** Put a chat in a folder, or take it out of its folder with `null`. */
export type UpdateChatFolderOfChatRequest = {
  folderId: string | null;
};

export type PredictRequest = {
  model?: Model;
  idToken?: string;
  messages: UnrecordedMessage[];
  id: string;
};

export type PredictResponse = string;

export type FlowRequest = {
  flowIdentifier: string;
  flowAliasIdentifier: string;
  document: FlowInputContent.DocumentMember['document'];
};

export type OptimizePromptRequest = {
  prompt: string;
  targetModelId: string;
};

export type PredictTitleRequest = {
  model: Model;
  chat: Chat;
  prompt: string;
  id: string;
};

export type PredictTitleResponse = string;

export type QueryKendraRequest = {
  query: string;
};

export type QueryKendraResponse = QueryCommandOutput;

export type RetrieveKendraRequest = {
  query: string;
};

export type RetrieveKendraResponse = RetrieveCommandOutput;

export type RetrieveKnowledgeBaseRequest = {
  query: string;
  // Narrows the search, on top of the caller's access filters (#1416):
  // {"category": "AWS"} or {"year": {"greaterThan": 2020}}
  filter?: Record<string, unknown>;
};

export type RetrieveKnowledgeBaseResponse = RetrieveCommandOutputKnowledgeBase;

export type BucketInfo = {
  bucketName: string;
  region: string;
};

/**
 * `GET /file/url`: a file or cited document shown to the caller.
 * `shareId` names the shared chat that shows it.
 */
export type GetFileDownloadSignedUrlRequest = {
  uri: string;
  shareId?: string;
};

export type GetFileDownloadSignedUrlResponse = string;

export type GenerateImageRequest = {
  model?: Model;
  params: GenerateImageParams;
};
export type GenerateImageResponse = string;

export type GenerateVideoRequest = {
  model?: Model;
  params: GenerateVideoParams;
};

export type GenerateVideoResponse = VideoJob;

export type ListVideoJobsResponse = Pagination<VideoJob>;

export type DeleteFileRequest = {
  key: string;
};
export type DeleteFileResponse = null;

export type StartTranscriptionRequest = {
  audioUrl: string;
  speakerLabel: boolean;
  maxSpeakers: number;
  languageCode?: string;
  // Candidates for automatic language identification (used when languageCode
  // is not set); the user's setting
  languageOptions?: string[];
  // Name shown in the job list
  fileName?: string;
};

export type StartTranscriptionResponse = {
  jobName: string;
};

// A transcription job as listed to its owner. It holds no transcript text.
export type TranscribeJob = {
  jobName: string;
  fileName: string;
  // Transcribe job status: QUEUED, IN_PROGRESS, COMPLETED or FAILED
  status: string;
  languageCode?: string;
  speakerLabel: boolean;
  // Epoch milliseconds
  createdAt: number;
  // Epoch seconds after which the job and its result are deleted. Absent when
  // `fileExpirationDays` is not set and the job is kept until the user
  // deletes it.
  expiresAt?: number;
};

export type ListTranscribeJobsResponse = {
  jobs: TranscribeJob[];
};

// Voice input in the chat: a short recording transcribed in one request
export type TranscribeAudioRequest = {
  // The recording, base64 encoded (WebM, Ogg, WAV, MP3, ...)
  audio: string;
  // The user's candidate languages for automatic identification (ja-JP,
  // en-US, ...), the same setting as the other speech recognition screens
  languageOptions?: string[];
  // Language of the speech (ja, en, ko, zh-CN, ...), used when fewer than two
  // of the candidates can be identified. Japanese when not set either
  language?: string;
};

export type TranscribeAudioResponse = {
  text: string;
};

export type Transcript = {
  speakerLabel?: string;
  transcript: string;
};

export type GetTranscriptionResponse = {
  status: string;
  languageCode: string;
  transcripts?: Transcript[];
};

export type UploadAudioRequest = {
  file: File;
};

export type WebTextRequest = {
  url: string;
};

export type WebTextResponse = {
  text: string;
};

export type CreateShareIdResponse = {
  shareId: ShareId;
  userIdAndChatId: UserIdAndChatId;
};

export type FindShareIdResponse = ShareId;

export type GetSharedChatResponse = {
  chat: Chat;
  messages: RecordedMessage[];
};

export type GetFileUploadSignedUrlRequest = {
  filename?: string;
  mediaFormat: string;
};

export type GetFileUploadSignedUrlResponse = string;

export type UploadFileRequest = {
  file: File;
};

export type CreateMeetingMinutesCustomPromptRequest = {
  meetingMinutesCustomPromptTitle: string;
  meetingMinutesCustomPromptBody: string;
};

export type UpdateMeetingMinutesCustomPromptRequest = {
  meetingMinutesCustomPromptTitle: string;
  meetingMinutesCustomPromptBody: string;
};

export type UpdateMeetingMinutesCustomPromptResponse = {
  meetingMinutesCustomPrompt: MeetingMinutesCustomPrompt;
};
