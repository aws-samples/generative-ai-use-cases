import { SupportedMimeType } from '@generative-ai-use-cases/common';
import { PrimaryKey } from './base';
import { AdditionalModelRequestFields } from './text';

export type Role = 'system' | 'user' | 'assistant';

export type Model = {
  type: 'bedrock' | 'bedrockAgent' | 'bedrockKb' | 'sagemaker';
  modelId: string;
  modelParameters?: AdditionalModelRequestFields;
  sessionId?: string;
  region?: string;
};

export type AgentInfo = {
  displayName: string;
  description: string;
};

export type Agent = AgentInfo & {
  agentId: string;
  aliasId: string;
};

export type AgentMap = Record<string, { agentId: string; aliasId: string }>;

export type Flow = {
  flowId: string;
  aliasId: string;
  flowName: string;
  description: string;
};

export type MessageAttributes = {
  messageId: string;
  usecase: string;
  userId: string;
  feedback: string;
};

export type UnrecordedMessage = {
  role: Role;
  // Text
  content: string;
  // Additional data (image, etc.)
  trace?: string;
  extraData?: ExtraData[];
  llmType?: string;
  metadata?: Metadata;
  // On an answer: the conversation was too long for the model, so the first
  // messages were sent as a summary from this answer on
  compaction?: Compaction;
};

// The first `count` messages of the conversation (system prompt not
// counted), sent to the model as `summary` instead
export type Compaction = {
  summary: string;
  count: number;
};

export type ExtraData = {
  type: 'image' | 'video' | 'file' | 'json';
  name: string;
  source: {
    type: 's3' | 'base64' | 'json';
    mediaType: string; // mime type (i.e. image/png, text/plain, application/pdf, application/json)
    data: string; // s3 location for s3, data for base64, json for json
  };
};

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadInputTokens?: number;
  cacheWriteInputTokens?: number;
};

export type Metadata = {
  // Summed over every request that wrote the message (it grows when the
  // output is continued or retried)
  usage: TokenUsage;
  // The newest of those requests alone. Messages saved before it existed
  // have only `usage`.
  latestUsage?: TokenUsage;
};

export type UploadedFileType = {
  id: string;
  file: File;
  name: string;
  type: 'image' | 'video' | 'file';
  mimeType: SupportedMimeType;
  base64EncodedData?: string;
  s3Url?: string;
  uploading: boolean;
  deleting?: boolean;
  errorMessages: string[];
};

export type FileLimit = {
  accept: {
    doc: string[];
    image: string[];
    video: string[];
  };
  maxFileCount: number;
  // Documents attached earlier in the same conversation. They are sent again
  // with every message, so they count toward maxFileCount (#1685).
  previousFileCount?: number;
  // PDFs do not count toward maxFileCount, for models whose FeatureFlags set
  // pdfUncounted (#1921). Set by fileLimitForModel from the model, not by
  // the screens.
  pdfUncounted?: boolean;
  maxFileSizeMB: number;
  // PDFs only. Bedrock accepts larger PDFs than other documents, which stay
  // at maxFileSizeMB (#1334). Falls back to maxFileSizeMB when not set.
  maxPdfFileSizeMB?: number;
  maxImageFileCount: number;
  maxImageFileSizeMB: number;
  maxVideoFileCount: number;
  maxVideoFileSizeMB: number;
  strictImageDimensions?: { width: number; height: number }[];
};

export type RecordedMessage = PrimaryKey &
  MessageAttributes &
  UnrecordedMessage;

export type ToBeRecordedMessage = UnrecordedMessage & {
  createdDate?: string;
  messageId: string;
  usecase: string;
};

export type ShownMessage = Partial<PrimaryKey> &
  Partial<MessageAttributes> &
  UnrecordedMessage & {
    traceInlineMessage?: string;
  };

export type DocumentComment = {
  excerpt: string;
  replace?: string;
  comment?: string;
};
